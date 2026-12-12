import "server-only";
import type { PoolClient } from "pg";
import { q, tx } from "./db";
import { HttpError } from "./auth";
import { getRules } from "./market";
import { commission } from "./shared/rules";
import { loadLedger, validateLedger } from "./trading";

/** Tables the superuser can browse, edit, back up and restore, in a safe restore order (parents first). */
export const DB_TABLES = [
  "users",
  "settings",
  "companies",
  "corporate_actions",
  "daily_prices",
  "index_daily",
  "orders",
  "ledger",
  "watchlist",
  "notes",
  "forecasts",
  "device_tokens",
  "live_quotes",
  "live_meta",
  "intraday_ticks",
  "audit_log",
  "sync_log",
] as const;
export type DbTable = (typeof DB_TABLES)[number];

/** Columns never shown or edited in the table browser (still included in full backups). */
const HIDDEN: Record<string, string[]> = { users: ["password_hash"], device_tokens: ["token_hash"] };

export interface Column {
  name: string;
  type: string; // Postgres udt name: int4, text, float8, date, jsonb, _text, bool, timestamptz…
  nullable: boolean;
  default: string | null;
}

let metaCache: { at: number; data: Record<string, { columns: Column[]; pk: string[] }> } | null = null;

export async function tableMeta() {
  if (metaCache && Date.now() - metaCache.at < 60_000) return metaCache.data;
  const cols = await q<{ table_name: string; column_name: string; udt_name: string; is_nullable: string; column_default: string | null }>(
    `SELECT table_name, column_name, udt_name, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = ANY($1) ORDER BY table_name, ordinal_position`,
    [DB_TABLES as unknown as string[]]
  );
  const pks = await q<{ table_name: string; column_name: string }>(
    `SELECT tc.table_name, kcu.column_name FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
     WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = current_schema() AND tc.table_name = ANY($1) ORDER BY kcu.ordinal_position`,
    [DB_TABLES as unknown as string[]]
  );
  const data: Record<string, { columns: Column[]; pk: string[] }> = {};
  for (const t of DB_TABLES) data[t] = { columns: [], pk: [] };
  for (const c of cols) data[c.table_name].columns.push({ name: c.column_name, type: c.udt_name, nullable: c.is_nullable === "YES", default: c.column_default });
  for (const k of pks) data[k.table_name].pk.push(k.column_name);
  metaCache = { at: Date.now(), data };
  return data;
}

export function checkTable(t: string): DbTable {
  if (!(DB_TABLES as readonly string[]).includes(t)) throw new HttpError(400, `Unknown table "${t}".`);
  return t as DbTable;
}

const qi = (s: string) => `"${s.replace(/"/g, '""')}"`;

function cast(col: Column) {
  return col.type.startsWith("_") ? `${col.type.slice(1)}[]` : col.type;
}

/** Turn a value from the browser into what Postgres expects for that column. */
function toDb(col: Column, v: unknown) {
  if (v === "" || v === undefined) return col.nullable ? null : v;
  if (v === null) return null;
  if (col.type === "jsonb" || col.type === "json") return typeof v === "string" ? v : JSON.stringify(v);
  if (col.type.startsWith("_")) {
    if (Array.isArray(v)) return v;
    const sv = String(v).trim();
    if (sv.startsWith("[")) return JSON.parse(sv);
    return sv.replace(/^\{|\}$/g, "").split(",").map((x) => x.trim()).filter(Boolean);
  }
  if (col.type === "bool") return v === true || v === "true" || v === "1" || v === 1;
  return v;
}

export async function listRows(table: DbTable, opts: { offset: number; limit: number; search?: string; col?: string; val?: string; order?: string; desc?: boolean }) {
  const meta = (await tableMeta())[table];
  const hidden = HIDDEN[table] || [];
  const cols = meta.columns.filter((c) => !hidden.includes(c.name));
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.col && opts.val !== undefined && opts.val !== "") {
    const c = meta.columns.find((x) => x.name === opts.col);
    if (!c) throw new HttpError(400, `No column "${opts.col}".`);
    params.push(opts.val);
    where.push(`${qi(c.name)}::text = $${params.length}`);
  }
  if (opts.search) {
    const textCols = cols.filter((c) => ["text", "varchar", "date", "int4", "int8", "jsonb"].includes(c.type)).map((c) => `${qi(c.name)}::text`);
    if (textCols.length) {
      params.push(`%${opts.search}%`);
      where.push(`(${textCols.map((c) => `${c} ILIKE $${params.length}`).join(" OR ")})`);
    }
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const orderCol = meta.columns.find((c) => c.name === opts.order)?.name || meta.pk[0] || cols[0].name;
  const total = (await q<{ n: number }>(`SELECT count(*)::int AS n FROM ${qi(table)} ${w}`, params))[0].n;
  params.push(Math.min(500, opts.limit), opts.offset);
  const rows = await q(
    `SELECT ${cols.map((c) => qi(c.name)).join(", ")} FROM ${qi(table)} ${w} ORDER BY ${qi(orderCol)} ${opts.desc ? "DESC" : "ASC"} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { table, columns: cols, pk: meta.pk, total, rows };
}

/** Recompute the amounts of a ledger row from its kind, quantity, price and fees. */
function recomputeLedger(row: Record<string, any>) {
  const qty = Number(row.quantity) || 0,
    price = Number(row.price) || 0,
    fees = Number(row.fees) || 0;
  switch (row.kind) {
    case "buy":
      row.gross = Math.round(qty * price * 100) / 100;
      row.cash = -Math.round((row.gross + fees) * 100) / 100;
      break;
    case "sell":
      row.gross = Math.round(qty * price * 100) / 100;
      row.cash = Math.round((row.gross - fees) * 100) / 100;
      break;
    case "dividend":
      row.gross = Math.round(qty * price * 100) / 100;
      row.cash = Math.round((row.gross - fees) * 100) / 100;
      break;
    case "bonus":
      row.gross = 0;
      row.cash = 0;
      break;
    case "deposit":
      row.cash = Math.abs(Number(row.gross ?? row.cash) || 0);
      row.gross = row.cash;
      break;
    case "withdraw":
      row.gross = Math.abs(Number(row.gross ?? row.cash) || 0);
      row.cash = -row.gross;
      break;
  }
  return row;
}

async function checkLedgerOf(c: PoolClient, userId: number, force: boolean) {
  const rules = await getRules();
  const entries = await loadLedger(userId, c);
  const r = await validateLedger(entries, rules, userId);
  if (!r.ok && !force) throw new HttpError(409, `This change breaks the account's ledger: ${r.errors[0]} Choose “Save anyway” to keep it.`);
  return r.errors;
}

export async function saveRow(table: DbTable, key: Record<string, unknown> | null, values: Record<string, unknown>, opts: { recompute?: boolean; force?: boolean }) {
  const meta = (await tableMeta())[table];
  const hidden = HIDDEN[table] || [];
  const byName = new Map(meta.columns.map((c) => [c.name, c]));
  return tx(async (c) => {
    let row: Record<string, unknown> = { ...values };
    if (table === "ledger" && opts.recompute) {
      const current = key ? (await c.query(`SELECT * FROM ledger WHERE id = $1`, [key.id])).rows[0] : {};
      const merged: Record<string, any> = { ...current, ...values };
      // Quantity or price changed on a trade and fees were not typed in: charge the course commission again.
      if ((merged.kind === "buy" || merged.kind === "sell") && !("fees" in values) && ("quantity" in values || "price" in values || !key)) {
        merged.fees = commission(await getRules(), (Number(merged.quantity) || 0) * (Number(merged.price) || 0));
        values = { ...values, fees: merged.fees };
      }
      row = { ...row, ...recomputeLedger(merged) };
      if (key) {
        delete row.id;
        delete row.user_id;
        delete row.created_at;
      }
      for (const k of Object.keys(row)) if (!(k in values) && !["gross", "cash"].includes(k)) delete row[k];
    }
    const names = Object.keys(row).filter((n) => byName.has(n) && !hidden.includes(n));
    if (!names.length) throw new HttpError(400, "Nothing to save.");
    const params = names.map((n) => toDb(byName.get(n)!, row[n]));
    let res;
    if (key) {
      const kn = meta.pk.length ? meta.pk : Object.keys(key);
      const sets = names.map((n, i) => `${qi(n)} = $${i + 1}::${cast(byName.get(n)!)}`).join(", ");
      const conds = kn.map((k, i) => `${qi(k)}::text = $${names.length + i + 1}`).join(" AND ");
      res = await c.query(`UPDATE ${qi(table)} SET ${sets} WHERE ${conds} RETURNING *`, [...params, ...kn.map((k) => String(key[k]))]);
      if (!res.rowCount) throw new HttpError(404, "That row no longer exists.");
    } else {
      res = await c.query(
        `INSERT INTO ${qi(table)} (${names.map(qi).join(", ")}) VALUES (${names.map((n, i) => `$${i + 1}::${cast(byName.get(n)!)}`).join(", ")}) RETURNING *`,
        params
      );
    }
    const saved = res.rows[0];
    const warnings = table === "ledger" ? await checkLedgerOf(c, Number(saved.user_id), !!opts.force) : [];
    for (const h of hidden) delete saved[h];
    return { row: saved, warnings };
  });
}

export async function deleteRow(table: DbTable, key: Record<string, unknown>, force = false) {
  const meta = (await tableMeta())[table];
  const kn = meta.pk;
  if (!kn.length) throw new HttpError(400, "This table has no key, rows cannot be deleted one by one.");
  return tx(async (c) => {
    const res = await c.query(`DELETE FROM ${qi(table)} WHERE ${kn.map((k, i) => `${qi(k)}::text = $${i + 1}`).join(" AND ")} RETURNING *`, kn.map((k) => String(key[k])));
    if (!res.rowCount) throw new HttpError(404, "That row no longer exists.");
    const warnings = table === "ledger" ? await checkLedgerOf(c, Number(res.rows[0].user_id), force) : [];
    return { deleted: res.rowCount, warnings };
  });
}

/** Raw rows for a full backup, a page at a time (responses must stay small on Vercel). */
export async function exportRows(table: DbTable, offset: number, limit: number) {
  const meta = (await tableMeta())[table];
  const order = meta.pk.length ? meta.pk.map(qi).join(", ") : "1";
  const rows = await q(`SELECT * FROM ${qi(table)} ORDER BY ${order} LIMIT $1 OFFSET $2`, [Math.min(10000, limit), offset]);
  const total = (await q<{ n: number }>(`SELECT count(*)::int AS n FROM ${qi(table)}`))[0].n;
  return { table, columns: meta.columns, pk: meta.pk, total, rows };
}

/** Upsert rows from a backup file. Keys are kept so references between tables stay intact. */
export async function importRows(table: DbTable, rows: Record<string, unknown>[], replace: boolean) {
  const meta = (await tableMeta())[table];
  const byName = new Map(meta.columns.map((c) => [c.name, c]));
  return tx(async (c) => {
    if (replace) await c.query(`DELETE FROM ${qi(table)}`);
    let n = 0;
    for (const r of rows) {
      const names = Object.keys(r).filter((k) => byName.has(k));
      if (!names.length) continue;
      const params = names.map((k) => toDb(byName.get(k)!, r[k]));
      const conflict = meta.pk.length
        ? `ON CONFLICT (${meta.pk.map(qi).join(", ")}) DO ${names.filter((k) => !meta.pk.includes(k)).length ? `UPDATE SET ${names.filter((k) => !meta.pk.includes(k)).map((k) => `${qi(k)} = EXCLUDED.${qi(k)}`).join(", ")}` : "NOTHING"}`
        : "";
      await c.query(`INSERT INTO ${qi(table)} (${names.map(qi).join(", ")}) VALUES (${names.map((k, i) => `$${i + 1}::${cast(byName.get(k)!)}`).join(", ")}) ${conflict}`, params);
      n++;
    }
    // Keep SERIAL counters ahead of restored ids.
    if (meta.columns.some((x) => x.name === "id" && x.default?.startsWith("nextval"))) {
      await c.query(`SELECT setval(pg_get_serial_sequence($1, 'id'), GREATEST(1, (SELECT COALESCE(max(id), 1) FROM ${qi(table)})))`, [table]);
    }
    return { table, imported: n };
  });
}
