"use client";
import { useEffect, useMemo, useState } from "react";
import { useApi, api, toast, downloadBlob } from "@/lib/client";
import { mutate as globalMutate } from "swr";
import { Icon } from "./Icon";
import { Modal, Empty, Seg } from "./ui";
import { SectionTitle, T, Tip } from "./Tip";
import { CompanyLogo } from "./CompanyLogo";
import { n0, n2, dateTime } from "@/lib/shared/format";
import { DSE_INDUSTRIES } from "@/lib/shared/sectors";

interface Column {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
}
interface TableInfo {
  name: string;
  rows: number;
  size: string;
  pk: string[];
  columns: Column[];
}

const TABLE_HELP: Record<string, string> = {
  users: "Accounts. Passwords are hidden here; change them from the Users tab.",
  settings: "Trading rules and internal settings, stored as JSON.",
  companies: "Every security with its profile, industry, category and logo.",
  corporate_actions: "Dividends and bonus issues by record date.",
  daily_prices: "Day-end prices of every security, one row per company per session.",
  index_daily: "Daily DSEX, DSES, DS30 values and market totals.",
  orders: "Every order placed: filled, open, cancelled, expired or rejected.",
  ledger: "Every money or share movement. Balances and holdings are calculated from this table.",
  watchlist: "Companies each user follows.",
  notes: "Research notes.",
  forecasts: "Saved forecasts.",
  device_tokens: "One-tap logins remembered on devices.",
  live_quotes: "The latest live board from DSE.",
  live_meta: "Live market status and refresh times.",
  intraday_ticks: "Minute-by-minute prices kept for a few days.",
  audit_log: "Who changed what.",
  sync_log: "Results of every data load from DSE.",
};

const display = (v: unknown) => {
  if (v == null) return <span className="text-faint">null</span>;
  if (typeof v === "object") return <span className="text-muted">{JSON.stringify(v).slice(0, 80)}</span>;
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
};

/* ======================= Database browser & editor ======================= */

export function DatabaseTab() {
  const { data: tables, mutate: mutTables } = useApi<{ tables: TableInfo[] }>("/api/admin/db/tables");
  const { data: users } = useApi<{ users: { id: number; username: string; display_name: string }[] }>("/api/admin/users");
  const [table, setTable] = useState("ledger");
  const [search, setSearch] = useState("");
  const [userId, setUserId] = useState("");
  const [offset, setOffset] = useState(0);
  const [order, setOrder] = useState<{ col: string; desc: boolean }>({ col: "", desc: true });
  const [edit, setEdit] = useState<{ row: Record<string, unknown> | null } | null>(null);
  const info = tables?.tables.find((t) => t.name === table);
  const hasUser = info?.columns.some((c) => c.name === "user_id");
  const qs = new URLSearchParams({ table, offset: String(offset), limit: "50", q: search, ...(hasUser && userId ? { col: "user_id", val: userId } : {}), ...(order.col ? { order: order.col, desc: order.desc ? "1" : "0" } : { desc: "1" }) });
  const { data, mutate, isLoading } = useApi<{ columns: Column[]; pk: string[]; total: number; rows: Record<string, unknown>[] }>(`/api/admin/db/rows?${qs}`);
  useEffect(() => setOffset(0), [table, search, userId]);

  const refresh = () => {
    mutate();
    mutTables();
    globalMutate((k) => typeof k === "string" && /\/api\/(portfolio|ledger|positions|market)/.test(k));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="panel h-fit">
        <div className="panel-head"><SectionTitle>Tables</SectionTitle></div>
        <div className="p-3 lg:hidden">
          <select className="select" value={table} onChange={(e) => setTable(e.target.value)} aria-label="Table">
            {(tables?.tables || []).map((t) => <option key={t.name} value={t.name}>{t.name} ({n0(t.rows)} rows)</option>)}
          </select>
        </div>
        <ul className="scroll-thin hidden max-h-[60vh] overflow-auto py-1 lg:block">
          {(tables?.tables || []).map((t) => (
            <li key={t.name}>
              <button onClick={() => setTable(t.name)} className={`flex w-full items-baseline justify-between gap-2 px-4 py-1.5 text-left text-sm ${table === t.name ? "bg-accent-soft font-bold text-accent-ink" : "hover:bg-surface-2"}`} title={TABLE_HELP[t.name]}>
                <span className="fig">{t.name}</span>
                <span className="fig text-xs text-muted">{n0(t.rows)}</span>
              </button>
            </li>
          ))}
        </ul>
        <BackupPanel tables={tables?.tables || []} onDone={refresh} />
      </aside>

      <section className="panel min-w-0">
        <div className="panel-head flex-wrap">
          <div className="min-w-0">
            <SectionTitle><span className="fig">{table}</span></SectionTitle>
            <p className="hint">{TABLE_HELP[table]} {info ? `${n0(info.rows)} rows · ${info.size}` : ""}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasUser && (
              <select className="select w-auto" value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Filter by user">
                <option value="">All users</option>
                {(users?.users || []).map((u) => <option key={u.id} value={u.id}>{u.display_name} (@{u.username})</option>)}
              </select>
            )}
            <input className="input w-48" placeholder="Search this table" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
            <button className="btn btn-sm" onClick={() => setEdit({ row: null })}><Icon name="buy" size={14} />Add row</button>
            <button className="btn btn-sm" onClick={() => exportCsv(table)}><Icon name="download" size={14} />CSV</button>
          </div>
        </div>
        {table === "ledger" && (
          <p className="border-b border-line bg-accent-soft px-4 py-2 text-sm text-accent-ink">
            Editing a transaction recalculates its cash from quantity × price and fees, then re-checks the whole account (no negative cash, no selling unsettled or unowned shares). Pick a user above to see one account.
          </p>
        )}
        {isLoading ? (
          <p className="p-4 text-muted">Loading…</p>
        ) : !data?.rows.length ? (
          <Empty icon="database" title="No rows" />
        ) : (
          <div className="scroll-thin max-h-[62vh] overflow-auto">
            <table className="tbl">
              <thead>
                <tr>
                  {data.columns.map((c) => (
                    <th key={c.name} className="l">
                      <button onClick={() => setOrder({ col: c.name, desc: order.col === c.name ? !order.desc : false })} title={`${c.type}${c.nullable ? "" : ", required"}`}>
                        {c.name}
                        {order.col === c.name && <Icon name={order.desc ? "down" : "up"} size={11} />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i} className="cursor-pointer" onClick={() => setEdit({ row: r })}>
                    {data.columns.map((c) => <td key={c.name} className="l fig text-xs">{display(r[c.name])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2 text-sm">
          <span className="fig text-muted">{data ? `${n0(offset + 1)}–${n0(Math.min(offset + 50, data.total))} of ${n0(data.total)}` : ""}</span>
          <div className="flex gap-1">
            <button className="btn btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}><Icon name="back" size={14} />Previous</button>
            <button className="btn btn-sm" disabled={!data || offset + 50 >= data.total} onClick={() => setOffset(offset + 50)}>Next<Icon name="forward" size={14} /></button>
          </div>
        </div>
      </section>

      {edit && data && (
        <RowEditor table={table} columns={data.columns} pk={data.pk} row={edit.row} defaults={hasUser && userId ? { user_id: Number(userId) } : {}} onClose={() => setEdit(null)} onSaved={refresh} />
      )}
    </div>
  );
}

function RowEditor({ table, columns, pk, row, defaults, onClose, onSaved }: { table: string; columns: Column[]; pk: string[]; row: Record<string, unknown> | null; defaults: Record<string, unknown>; onClose: () => void; onSaved: () => void }) {
  const isNew = !row;
  const initial = useMemo(() => {
    const o: Record<string, string> = {};
    for (const c of columns) {
      const v = row ? row[c.name] : defaults[c.name];
      o[c.name] = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    return o;
  }, [columns, row, defaults]);
  const [vals, setVals] = useState(initial);
  const [recompute, setRecompute] = useState(true);
  const [conflict, setConflict] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (conflict) document.getElementById("row-conflict")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [conflict]);
  const changed = Object.keys(vals).filter((k) => vals[k] !== initial[k]);
  const editable = (c: Column) => isNew ? !(c.default?.startsWith("nextval") && !vals[c.name]) : !pk.includes(c.name);

  async function save(force = false) {
    setBusy(true);
    setConflict(null);
    try {
      const values: Record<string, unknown> = {};
      for (const k of isNew ? Object.keys(vals).filter((k) => vals[k] !== "") : changed) values[k] = vals[k] === "" ? null : vals[k];
      const key = row ? Object.fromEntries(pk.map((k) => [k, row[k]])) : null;
      const r = await api<{ warnings: string[] }>("/api/admin/db/rows", { method: isNew ? "POST" : "PATCH", body: { table, key, values, recompute: table === "ledger" && recompute, force } });
      toast(r.warnings?.length ? `Saved with a warning: ${r.warnings[0]}` : "Saved.", r.warnings?.length ? "info" : "ok");
      onSaved();
      onClose();
    } catch (e) {
      const m = (e as Error).message;
      if ((e as any).status === 409) setConflict(m);
      else toast(m, "error");
    } finally {
      setBusy(false);
    }
  }
  async function del(force = false) {
    if (!row || (!force && !confirm("Delete this row? This cannot be undone."))) return;
    setBusy(true);
    try {
      await api("/api/admin/db/rows", { method: "DELETE", body: { table, key: Object.fromEntries(pk.map((k) => [k, row[k]])), force } });
      toast("Deleted.");
      onSaved();
      onClose();
    } catch (e) {
      if ((e as any).status === 409) setConflict((e as Error).message);
      else toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={isNew ? `New row in ${table}` : `Edit ${table} ${pk.map((k) => row?.[k]).join(" / ")}`} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        {columns.map((c) => {
          const v = vals[c.name];
          const set = (x: string) => setVals({ ...vals, [c.name]: x });
          const dis = !editable(c);
          const long = c.type === "jsonb" || (c.type === "text" && (v.length > 60 || /rationale|note|body|message|details/.test(c.name)));
          return (
            <div key={c.name} className={long ? "sm:col-span-2" : ""}>
              <label className="label flex justify-between" htmlFor={`f-${c.name}`}>
                <span className="fig">{c.name}</span>
                <span className="font-normal">{c.type.replace(/^_/, "")}{c.type.startsWith("_") ? "[]" : ""}{!c.nullable && !c.default ? " · required" : ""}</span>
              </label>
              {c.type === "bool" ? (
                <select id={`f-${c.name}`} className="select" value={v} disabled={dis} onChange={(e) => set(e.target.value)}>
                  <option value="">null</option>
                  <option value="true">true</option>
                  <option value="false">false</option>
                </select>
              ) : long ? (
                <textarea id={`f-${c.name}`} className="textarea fig text-xs" rows={c.type === "jsonb" ? 5 : 3} value={v} disabled={dis} onChange={(e) => set(e.target.value)} />
              ) : (
                <input id={`f-${c.name}`} className="input fig" type={c.type === "date" ? "date" : "text"} inputMode={/int|float|numeric/.test(c.type) ? "decimal" : undefined} value={v} disabled={dis} onChange={(e) => set(e.target.value)} placeholder={c.default ? `default: ${c.default.slice(0, 30)}` : ""} />
              )}
            </div>
          );
        })}
      </div>
      {table === "ledger" && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[var(--accent)]" checked={recompute} onChange={(e) => setRecompute(e.target.checked)} />
          Recalculate gross and cash from kind, quantity, price and fees
        </label>
      )}
      {conflict && (
        <div id="row-conflict" role="alert" className="mt-3 rounded-md bg-down-soft p-3 text-sm text-down">
          <p>{conflict}</p>
          <div className="mt-2 flex gap-2">
            <button className="btn btn-sm" onClick={() => (isNew || changed.length ? save(true) : del(true))}>Save anyway</button>
            <button className="btn btn-sm" onClick={() => setConflict(null)}>Go back</button>
          </div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={busy || (!isNew && !changed.length)} onClick={() => save()}>{isNew ? "Add row" : `Save ${changed.length || ""} change${changed.length === 1 ? "" : "s"}`}</button>
        {!isNew && <button className="btn text-down" disabled={busy} onClick={() => del()}><Icon name="trash" size={15} />Delete row</button>}
      </div>
    </Modal>
  );
}

async function pageAll(table: string, onPage?: (n: number, total: number) => void) {
  const rows: Record<string, unknown>[] = [];
  let offset = 0,
    total = 1;
  while (offset < total) {
    const r = await api<{ rows: Record<string, unknown>[]; total: number }>(`/api/admin/db/export?table=${table}&offset=${offset}&limit=5000`);
    total = r.total;
    rows.push(...r.rows);
    offset += 5000;
    onPage?.(rows.length, total);
    if (!r.rows.length) break;
  }
  return rows;
}

async function exportCsv(table: string) {
  try {
    const rows = await pageAll(table);
    if (!rows.length) return toast("The table is empty.", "info");
    const cols = Object.keys(rows[0]).filter((c) => !/password_hash|token_hash/.test(c));
    const esc = (v: unknown) => {
      const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    downloadBlob(new Blob(["﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n")], { type: "text/csv" }), `stock-kini-${table}-${new Date().toISOString().slice(0, 10)}.csv`);
  } catch (e) {
    toast((e as Error).message, "error");
  }
}

function BackupPanel({ tables, onDone }: { tables: TableInfo[]; onDone: () => void }) {
  const [market, setMarket] = useState(true);
  const [prog, setProg] = useState<string | null>(null);
  const [file, setFile] = useState<{ name: string; data: any } | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const MARKET = ["daily_prices", "index_daily", "intraday_ticks", "live_quotes", "live_meta"];

  async function backup() {
    try {
      const out: Record<string, unknown[]> = {};
      for (const t of tables) {
        if (!market && MARKET.includes(t.name)) continue;
        out[t.name] = await pageAll(t.name, (n, total) => setProg(`${t.name}: ${n0(n)} of ${n0(total)}`));
      }
      const blob = new Blob([JSON.stringify({ format: "stock-kini-database", version: 1, exportedAt: new Date().toISOString(), includesMarketData: market, tables: out })], { type: "application/json" });
      downloadBlob(blob, `stock-kini-database-${new Date().toISOString().slice(0, 10)}.json`);
      setProg(`Backup downloaded (${(blob.size / 1e6).toFixed(1)} MB).`);
    } catch (e) {
      setProg(null);
      toast((e as Error).message, "error");
    }
  }
  async function pick(f?: File) {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.format !== "stock-kini-database") throw new Error("Not a Stock Kini database backup. (Single-account backups are imported from Account → Backups.)");
      setFile({ name: f.name, data });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function restore() {
    if (!file) return;
    if (prompt(`Type RESTORE to ${mode === "replace" ? "replace the tables in" : "merge"} this backup into the database.`) !== "RESTORE") return;
    try {
      for (const t of tables.map((x) => x.name)) {
        const rows: unknown[] = file.data.tables?.[t];
        if (!rows) continue;
        for (let i = 0; i < Math.max(1, rows.length); i += 2000) {
          await api("/api/admin/db/import", { body: { table: t, rows: rows.slice(i, i + 2000), replace: mode === "replace" && i === 0 } });
          setProg(`${t}: ${n0(Math.min(rows.length, i + 2000))} of ${n0(rows.length)}`);
        }
      }
      setProg("Restore finished.");
      setFile(null);
      onDone();
    } catch (e) {
      toast(`Restore stopped: ${(e as Error).message}`, "error");
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line p-4 text-sm">
      <p className="font-bold">Whole-database backup</p>
      <label className="flex items-center gap-2"><input type="checkbox" className="accent-[var(--accent)]" checked={market} onChange={(e) => setMarket(e.target.checked)} />Include price history</label>
      <button className="btn btn-sm" onClick={backup}><Icon name="download" size={14} />Download backup (JSON)</button>
      <label className="btn btn-sm cursor-pointer"><Icon name="upload" size={14} />Restore from backup<input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} /></label>
      {file && (
        <div className="flex flex-col gap-2 rounded-md bg-surface-2 p-2">
          <span className="truncate text-xs">{file.name}: {Object.keys(file.data.tables || {}).length} tables, {dateTime(file.data.exportedAt)}</span>
          <Seg<"merge" | "replace"> label="Restore mode" value={mode} onChange={setMode} options={[{ v: "merge", label: "Merge" }, { v: "replace", label: "Replace" }]} />
          <button className="btn btn-sm btn-primary" onClick={restore}>Restore</button>
        </div>
      )}
      {prog && <p className="fig text-xs text-muted">{prog}</p>}
      <p className="hint">The backup contains password hashes, so keep the file private.</p>
    </div>
  );
}

/* ======================= Companies & data imports ======================= */

export function CompaniesTab() {
  const { data, mutate } = useApi<{ companies: any[] }>("/api/admin/companies");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<any | null>(null);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.companies || []).filter((c) => {
      if (t && !c.symbol.toLowerCase().includes(t) && !(c.name || "").toLowerCase().includes(t) && !(c.industry || "").toLowerCase().includes(t)) return false;
      if (filter === "noind") return !c.industry;
      if (filter === "noprofile") return !c.details_updated_at;
      if (filter === "manual") return c.industry_source === "manual";
      if (filter === "unlisted") return c.listed === false;
      if (filter === "nologo") return !c.logo_url && !c.has_logo_override && !c.website;
      return true;
    });
  }, [data, q, filter]);
  useEffect(() => setPage(0), [q, filter]);
  const counts = useMemo(() => {
    const cs = data?.companies || [];
    return { all: cs.length, noind: cs.filter((c) => !c.industry).length, noprofile: cs.filter((c) => !c.details_updated_at).length, manual: cs.filter((c) => c.industry_source === "manual").length, unlisted: cs.filter((c) => c.listed === false).length, nologo: cs.filter((c) => !c.logo_url && !c.has_logo_override && !c.website).length };
  }, [data]);
  const shown = list.slice(page * 50, page * 50 + 50);

  function downloadCsv() {
    const cols = ["symbol", "name", "industry", "category", "instrument_type", "board", "face_value", "total_shares", "eps", "nav", "pe", "dividend_yield", "website", "logo_url", "listed"];
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    downloadBlob(new Blob(["﻿" + [cols.join(","), ...(data?.companies || []).map((c) => cols.map((k) => esc(k === "logo_url" ? c.logo_override || c.logo_url : c[k])).join(","))].join("\n")], { type: "text/csv" }), `stock-kini-companies-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  return (
    <div className="flex flex-col gap-4">
      <ImportPanel onDone={() => mutate()} onDownloadCompanies={downloadCsv} />
      <section className="panel">
        <div className="panel-head flex-wrap">
          <div>
            <SectionTitle>All companies ({n0(counts.all)})</SectionTitle>
            <p className="hint">Every security in the database, traded today or not. Industries you set here are locked: DSE syncs never overwrite them.</p>
          </div>
          <input className="input w-56" placeholder="Search code, name or industry" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search companies" />
        </div>
        <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2">
          {[["all", "All"], ["noind", "No industry"], ["noprofile", "No profile"], ["nologo", "No logo source"], ["manual", "Set by superuser"], ["unlisted", "Not on DSE's list"]].map(([k, l]) => (
            <button key={k} className={`chip cursor-pointer ${filter === k ? "chip-accent" : ""}`} onClick={() => setFilter(k)}>{l} ({n0((counts as any)[k])})</button>
          ))}
        </div>
        {!shown.length ? (
          <Empty title="No companies match" />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th><T>Company</T></th><th className="l"><T>Industry</T></th><th><T>Cat.</T></th><th className="l"><T>Type</T></th><th className="l hidden md:table-cell"><T>Board</T></th><th className="hidden md:table-cell"><T>P/E</T></th><th className="l hidden lg:table-cell"><T>Profile</T></th></tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.symbol} className="cursor-pointer" onClick={() => setEdit(c)}>
                    <td className="l">
                      <span className="flex items-center gap-2">
                        <CompanyLogo symbol={c.symbol} logo={c.logo_override && c.logo_override !== "(uploaded)" ? c.logo_override : c.logo_url} website={c.website} size={26} />
                        <span><span className="fig font-bold">{c.symbol}</span><span className="block max-w-[16rem] truncate text-xs text-muted">{c.name || "—"}</span></span>
                      </span>
                    </td>
                    <td className="l">
                      {c.industry || <span className="text-down">missing</span>}
                      {c.industry_source && <span className="block text-xs text-muted">{c.industry_source === "dse-list" ? "from DSE list" : c.industry_source === "manual" ? "set by superuser" : "from profile"}</span>}
                    </td>
                    <td>{c.category || "—"}</td>
                    <td className="l">{c.instrument_type === "mutual_fund" ? "Mutual fund" : c.instrument_type === "bond" ? "Bond" : "Share"}</td>
                    <td className="l hidden md:table-cell">{c.board || "—"}</td>
                    <td className="fig hidden md:table-cell">{c.pe ? n2(c.pe) : "—"}</td>
                    <td className="l hidden text-xs lg:table-cell">{c.details_updated_at ? <span className="up">loaded</span> : c.details_error ? <span className="down" title={c.details_error}>failed</span> : <span className="text-muted">not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
          <span className="fig text-muted">{list.length ? `${page * 50 + 1}–${Math.min(list.length, page * 50 + 50)} of ${n0(list.length)}` : ""}</span>
          <div className="flex gap-1">
            <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn btn-sm" disabled={(page + 1) * 50 >= list.length} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </section>
      {edit && <CompanyEditor c={edit} onClose={() => setEdit(null)} onSaved={() => { mutate(); globalMutate((k) => typeof k === "string" && k.startsWith("/api/market")); }} />}
    </div>
  );
}

function CompanyEditor({ c, onClose, onSaved }: { c: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: c.name || "",
    industry: c.industry || "",
    category: c.category || "",
    instrumentType: c.instrument_type || "equity",
    board: c.board || "",
    website: c.website || "",
    logoOverride: c.logo_override === "(uploaded)" ? "(uploaded)" : c.logo_override || "",
    faceValue: c.face_value ?? "",
    totalShares: c.total_shares ?? "",
    eps: c.eps ?? "",
    nav: c.nav ?? "",
    pe: c.pe ?? "",
    dividendYield: c.dividend_yield ?? "",
    listed: c.listed !== false,
  });
  const [busy, setBusy] = useState(false);
  const numOrNull = (v: unknown) => (v === "" || v == null ? null : Number(v));
  async function save() {
    setBusy(true);
    try {
      await api(`/api/admin/company/${encodeURIComponent(c.symbol)}`, {
        method: "PATCH",
        body: {
          name: f.name || undefined,
          industry: f.industry && f.industry !== c.industry ? f.industry : undefined,
          category: f.category || undefined,
          instrumentType: f.instrumentType,
          board: f.board,
          website: f.website || undefined,
          ...(f.logoOverride !== "(uploaded)" ? { logoOverride: f.logoOverride || null } : {}),
          faceValue: numOrNull(f.faceValue),
          ...(f.totalShares !== "" ? { totalShares: Number(f.totalShares) } : {}),
          eps: numOrNull(f.eps),
          nav: numOrNull(f.nav),
          pe: numOrNull(f.pe),
          dividendYield: numOrNull(f.dividendYield),
          listed: f.listed,
        },
      });
      toast(`${c.symbol} saved.`);
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  function upload(file?: File) {
    if (!file) return;
    if (file.size > 250_000) return toast("Logo files must be under 250 KB.", "error");
    const r = new FileReader();
    r.onload = () => setF((x) => ({ ...x, logoOverride: String(r.result) }));
    r.readAsDataURL(file);
  }
  const field = (k: keyof typeof f, label: string, extra: Record<string, unknown> = {}) => (
    <div>
      <label className="label" htmlFor={`ce-${k}`}>{label}</label>
      <input id={`ce-${k}`} className="input fig" value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
    </div>
  );
  return (
    <Modal open onClose={onClose} title={`Edit ${c.symbol}`} wide>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <CompanyLogo key={f.logoOverride} symbol={c.symbol} logo={f.logoOverride && f.logoOverride !== "(uploaded)" ? f.logoOverride : c.logo_url} website={f.website} size={56} />
          <label className="btn cursor-pointer"><Icon name="upload" size={15} />Upload logo<input type="file" accept="image/*" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} /></label>
          {f.logoOverride && <button className="btn btn-ghost" onClick={() => setF({ ...f, logoOverride: "" })}>Remove logo</button>}
          {c.details_error && <p className="w-full text-xs text-down">Last profile error: {c.details_error}</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("name", "Company name")}
          <div>
            <label className="label" htmlFor="ce-ind">Industry (DSE sector)</label>
            <select id="ce-ind" className="select" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })}>
              <option value="">—</option>
              {[...new Set([...(DSE_INDUSTRIES as readonly string[]), ...(f.industry ? [f.industry] : [])])].map((i) => <option key={i}>{i}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ce-type">Instrument type</label>
            <select id="ce-type" className="select" value={f.instrumentType} onChange={(e) => setF({ ...f, instrumentType: e.target.value })}>
              <option value="equity">Share</option>
              <option value="mutual_fund">Mutual fund</option>
              <option value="bond">Bond</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field("category", "Category", { maxLength: 1 })}
            {field("board", "Board")}
          </div>
          {field("website", "Website (domain)", { placeholder: "example.com.bd" })}
          {field("logoOverride", "Logo URL", { value: f.logoOverride.startsWith("data:") ? "(uploaded image)" : f.logoOverride })}
          {field("faceValue", "Face value (৳)", { inputMode: "decimal" })}
          {field("totalShares", "Total shares", { inputMode: "numeric" })}
          {field("eps", "EPS (৳)", { inputMode: "decimal" })}
          {field("nav", "NAV per share (৳)", { inputMode: "decimal" })}
          {field("pe", "P/E", { inputMode: "decimal" })}
          {field("dividendYield", "Dividend yield (%)", { inputMode: "decimal" })}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={f.listed} onChange={(e) => setF({ ...f, listed: e.target.checked })} />Listed on DSE (shown on the market board even without trades)</label>
        <button className="btn btn-primary self-start" disabled={busy} onClick={save}>Save {c.symbol}</button>
      </div>
    </Modal>
  );
}

function ImportPanel({ onDone, onDownloadCompanies }: { onDone: () => void; onDownloadCompanies: () => void }) {
  const [kind, setKind] = useState<"companies" | "dividends" | "prices">("companies");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const url = kind === "companies" ? "/api/admin/companies/import" : kind === "dividends" ? "/api/admin/dividends/import" : "/api/admin/import-prices";
  async function run(csv: string) {
    setBusy(true);
    try {
      const r = await api<{ rows: number; kind?: string }>(url, { body: { csv } });
      toast(`Imported ${n0(r.rows)} ${r.kind || kind} rows.`);
      setText("");
      onDone();
      globalMutate((k) => typeof k === "string" && /\/api\/(market|portfolio|positions|corporate-actions)/.test(k));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-head flex-wrap">
        <div>
          <SectionTitle>Import from other sources</SectionTitle>
          <p className="hint">If DSE's site is down or wrong, fill the database from any source (Excel, another website, a broker's export) using these CSV layouts.</p>
        </div>
        <button className="btn btn-sm" onClick={onDownloadCompanies}><Icon name="download" size={14} />Download current companies (CSV)</button>
      </div>
      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-2">
          <Seg<"companies" | "dividends" | "prices">
            label="What to import"
            value={kind}
            onChange={setKind}
            options={[{ v: "companies", label: "Companies" }, { v: "dividends", label: "Dividends" }, { v: "prices", label: "Prices or indices" }]}
          />
          <textarea className="textarea fig text-xs" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "companies" ? "symbol,name,industry,category,…" : kind === "dividends" ? "symbol,record_date,cash_pct,cash_per_share,stock_pct,face_value,note" : "date,symbol,open,high,low,close,volume,ycp   (or date,dsex,dses,ds30)"} aria-label="CSV text" />
          <div className="flex flex-wrap gap-2">
            <label className="btn btn-sm cursor-pointer"><Icon name="upload" size={14} />Choose CSV file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) run(await f.text()); e.target.value = ""; }} /></label>
            <button className="btn btn-sm btn-primary" disabled={busy || text.length < 5} onClick={() => run(text)}>Import pasted CSV</button>
          </div>
        </div>
        <div className="text-sm">
          <p className="font-bold">Demo CSV templates</p>
          <ul className="mt-1 flex flex-col gap-1">
            {[["companies.csv", "Companies: industry, category, logo, EPS…"], ["dividends.csv", "Dividends by record date"], ["prices.csv", "Day-end prices"], ["indices.csv", "DSEX, DSES, DS30"], ["README.txt", "What each column means"]].map(([f, d]) => (
              <li key={f}><a className="underline decoration-accent underline-offset-2" href={`/templates/${f}`} download>{f}</a> <span className="text-muted">· {d}</span></li>
            ))}
          </ul>
          <p className="hint mt-2">Empty cells keep the current value. Example numbers in the templates are placeholders, not real data.</p>
          <Tip term="CSV" />
        </div>
      </div>
    </section>
  );
}
