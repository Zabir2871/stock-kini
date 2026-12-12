import "server-only";
import { z } from "zod";
import { q, q1, tx, audit } from "./db";
import { HttpError } from "./auth";
import { getRules } from "./market";
import { validateLedger } from "./trading";
import type { LedgerEntry } from "./shared/ledger";

export const BACKUP_FORMAT = "stock-kini-backup";

export async function exportUser(userId: number) {
  const user = await q1("SELECT id, username, display_name, student_id, course, created_at FROM users WHERE id = $1", [userId]);
  if (!user) throw new HttpError(404, "User not found.");
  const [ledger, orders, notes, forecasts, watchlist] = await Promise.all([
    q("SELECT id, kind, symbol, quantity, price, gross, fees, cash, trade_date::text AS trade_date, created_at, order_id, rationale, tags, context, note FROM ledger WHERE user_id = $1 ORDER BY trade_date, id", [userId]),
    q("SELECT id, symbol, side, order_type, quantity, limit_price, status, trade_date::text AS trade_date, placed_at, closed_at, fill_price, ledger_id, rationale, tags, context, status_note FROM orders WHERE user_id = $1 ORDER BY id", [userId]),
    q("SELECT symbol, title, body, created_at, updated_at FROM notes WHERE user_id = $1 ORDER BY id", [userId]),
    q("SELECT symbol, model, params, base_date::text AS base_date, horizon, points, backtest, note, created_at FROM forecasts WHERE user_id = $1 ORDER BY id", [userId]),
    q("SELECT symbol, added_at FROM watchlist WHERE user_id = $1", [userId]),
  ]);
  return { format: BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(), user, ledger, orders, notes, forecasts, watchlist };
}

const LedgerRow = z.object({
  id: z.number().optional(),
  kind: z.enum(["deposit", "withdraw", "buy", "sell", "dividend", "bonus", "fee"]),
  symbol: z.string().nullable().optional(),
  quantity: z.number().nullable().optional(),
  price: z.number().nullable().optional(),
  gross: z.number().nullable().optional(),
  fees: z.number().default(0),
  cash: z.number(),
  trade_date: z.string().regex(/^\d{4}-\d{2}-\d{2}/),
  created_at: z.string().optional().nullable(),
  order_id: z.number().nullable().optional(),
  rationale: z.string().nullable().optional(),
  tags: z.array(z.string()).optional().nullable(),
  context: z.any().optional(),
  note: z.string().nullable().optional(),
});

const Backup = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number(),
  ledger: z.array(LedgerRow),
  orders: z.array(z.any()).optional().default([]),
  notes: z.array(z.object({ symbol: z.string().nullable().optional(), title: z.string(), body: z.string().optional().default(""), created_at: z.string().optional() })).optional().default([]),
  forecasts: z.array(z.any()).optional().default([]),
  watchlist: z.array(z.object({ symbol: z.string() })).optional().default([]),
});

/** Restore a backup. "replace" wipes the account's records first; "merge" adds entries that are not already there. */
export async function importUser(userId: number, actorId: number, raw: unknown, mode: "replace" | "merge") {
  const data = Backup.parse(raw);
  const rules = await getRules();
  return tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock($1)", [userId]);
    if (mode === "replace") {
      for (const t of ["ledger", "orders", "notes", "forecasts", "watchlist"]) await c.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]);
    }
    const existing = mode === "merge"
      ? (await c.query("SELECT kind, symbol, quantity, price, cash, trade_date::text AS d FROM ledger WHERE user_id = $1", [userId])).rows
      : [];
    const key = (e: any) => [e.kind, e.symbol || "", e.quantity || 0, Number(e.price || 0).toFixed(2), Number(e.cash).toFixed(2), String(e.trade_date ?? e.d).slice(0, 10)].join("|");
    const seen = new Set(existing.map(key));
    const orderMap = new Map<number, number>();
    let added = 0;
    for (const o of data.orders as any[]) {
      if (!o?.symbol || !o?.side) continue;
      const r = await c.query(
        `INSERT INTO orders (user_id, symbol, side, order_type, quantity, limit_price, status, trade_date, placed_at, closed_at, fill_price, rationale, tags, context, status_note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz, now()),$10,$11,$12,$13,$14,$15) RETURNING id`,
        [userId, o.symbol, o.side, o.order_type || "market", o.quantity || 0, o.limit_price ?? null, o.status === "open" ? "cancelled" : o.status || "filled", String(o.trade_date).slice(0, 10), o.placed_at ?? null, o.closed_at ?? null, o.fill_price ?? null, o.rationale ?? null, o.tags || [], JSON.stringify(o.context ?? null), o.status === "open" ? "Open order cancelled during import" : o.status_note ?? null]
      );
      if (o.id) orderMap.set(o.id, r.rows[0].id);
    }
    for (const e of data.ledger) {
      if (seen.has(key(e))) continue;
      seen.add(key(e));
      const r = await c.query(
        `INSERT INTO ledger (user_id, kind, symbol, quantity, price, gross, fees, cash, trade_date, created_at, order_id, rationale, tags, context, note, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10::timestamptz, now()),$11,$12,$13,$14,$15,$16) RETURNING id`,
        [userId, e.kind, e.symbol ?? null, e.quantity ?? null, e.price ?? null, e.gross ?? null, e.fees || 0, e.cash, e.trade_date.slice(0, 10), e.created_at ?? null, e.order_id ? orderMap.get(e.order_id) ?? null : null, e.rationale ?? null, e.tags || [], JSON.stringify(e.context ?? null), e.note ?? null, actorId]
      );
      if (e.order_id && orderMap.get(e.order_id)) await c.query("UPDATE orders SET ledger_id = $1 WHERE id = $2", [r.rows[0].id, orderMap.get(e.order_id)]);
      added++;
    }
    for (const n of data.notes) await c.query("INSERT INTO notes (user_id, symbol, title, body, created_at) VALUES ($1,$2,$3,$4,COALESCE($5::timestamptz, now()))", [userId, n.symbol ?? null, n.title, n.body, n.created_at ?? null]);
    for (const f of data.forecasts as any[]) {
      if (!f?.symbol || !f?.points) continue;
      await c.query(
        "INSERT INTO forecasts (user_id, symbol, model, params, base_date, horizon, points, backtest, note, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10::timestamptz, now()))",
        [userId, f.symbol, f.model, JSON.stringify(f.params ?? null), f.base_date, f.horizon, JSON.stringify(f.points), JSON.stringify(f.backtest ?? null), f.note ?? null, f.created_at ?? null]
      );
    }
    for (const w of data.watchlist) await c.query("INSERT INTO watchlist (user_id, symbol) VALUES ($1,$2) ON CONFLICT DO NOTHING", [userId, w.symbol]);

    const all: LedgerEntry[] = (await c.query("SELECT id, kind, symbol, quantity, price, gross, fees, cash, trade_date::text AS trade_date FROM ledger WHERE user_id = $1", [userId])).rows;
    const check = await validateLedger(all, rules, userId);
    if (!check.ok) throw new HttpError(400, `The backup does not add up, so nothing was imported. First problem: ${check.errors[0]}`);
    await audit(actorId, "backup.import", userId, { mode, ledger: added });
    return { added, total: all.length };
  });
}
