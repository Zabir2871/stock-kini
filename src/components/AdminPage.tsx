"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useApi, api, toast, setViewAs } from "@/lib/client";
import { useLive } from "@/lib/live";
import { mutate as globalMutate } from "swr";
import { Icon } from "./Icon";
import { Seg, Modal, Empty } from "./ui";
import { CompanyLogo } from "./CompanyLogo";
import { tk, n0, dateTime, ago, date as fdate } from "@/lib/shared/format";
import { dhakaToday, type Rules } from "@/lib/shared/rules";

type Tab = "users" | "rules" | "data" | "companies" | "audit";

export function AdminPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = (sp.get("tab") as Tab) || "users";
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[2rem]">Superuser console</h1>
        <p className="text-sm text-muted">Students, trading rules, market data and logos.</p>
      </div>
      <Seg<Tab>
        label="Console sections"
        value={tab}
        onChange={(v) => router.replace(`/admin?tab=${v}`)}
        options={[
          { v: "users", label: <><Icon name="user" size={15} />Users</> },
          { v: "rules", label: <><Icon name="admin" size={15} />Trading rules</> },
          { v: "data", label: <><Icon name="database" size={15} />Market data</> },
          { v: "companies", label: <><Icon name="grid" size={15} />Companies & logos</> },
          { v: "audit", label: <><Icon name="history" size={15} />Activity log</> },
        ]}
      />
      {tab === "users" ? <Users /> : tab === "rules" ? <RulesEditor /> : tab === "data" ? <DataTab /> : tab === "companies" ? <Companies /> : <Audit />}
    </div>
  );
}

/* ---------------- users ---------------- */
function Users() {
  const router = useRouter();
  const { data, mutate } = useApi<{ users: any[] }>("/api/admin/users");
  const [create, setCreate] = useState(false);
  const [bal, setBal] = useState<any | null>(null);
  const [pwFor, setPwFor] = useState<any | null>(null);
  const [form, setForm] = useState({ username: "", displayName: "", password: "", startingBalance: "1000000" });
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [newPw, setNewPw] = useState("");

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Accounts ({data?.users.length ?? "…"})</h2>
        <button className="btn btn-sm btn-primary" onClick={() => setCreate(true)}><Icon name="buy" size={15} />New account</button>
      </div>
      <div className="scroll-thin overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>User</th><th>Role</th><th>Cash</th><th>Money put in</th><th>Trades</th><th>Last sign-in</th><th className="l">Actions</th></tr></thead>
          <tbody>
            {(data?.users || []).map((u) => (
              <tr key={u.id} className={u.disabled ? "opacity-50" : ""}>
                <td className="l"><b>{u.display_name}</b><span className="block text-xs text-muted">@{u.username}{u.student_id ? ` · ${u.student_id}` : ""}{u.course ? ` · ${u.course}` : ""}</span></td>
                <td>{u.role === "admin" ? <span className="chip chip-accent">superuser</span> : "student"}</td>
                <td className="fig">{tk(u.cash, 0)}</td>
                <td className="fig">{tk(u.contributions, 0)}</td>
                <td className="fig">{n0(u.trades)}</td>
                <td className="fig">{u.last_login_at ? ago(u.last_login_at) : "never"}</td>
                <td className="l">
                  <div className="flex flex-wrap gap-1">
                    <button className="btn btn-sm" onClick={() => { setViewAs(u.id); router.push("/portfolio"); }} title="See portfolio, journal and reports as this user">View as</button>
                    <button className="btn btn-sm" onClick={() => setBal(u)}>Balance</button>
                    <button className="btn btn-sm" onClick={() => setPwFor(u)}>Password</button>
                    <button className="btn btn-sm" onClick={() => act(() => api(`/api/admin/users/${u.id}`, { method: "PATCH", body: { disabled: !u.disabled } }), u.disabled ? "Account enabled." : "Account disabled.")}>{u.disabled ? "Enable" : "Disable"}</button>
                    <button className="btn btn-sm" onClick={() => act(() => api(`/api/admin/users/${u.id}`, { method: "PATCH", body: { role: u.role === "admin" ? "user" : "admin" } }), "Role changed.")}>{u.role === "admin" ? "Make student" : "Make superuser"}</button>
                    <button className="btn btn-sm" onClick={() => confirm(`Erase all trades of ${u.username}? Deposits stay.`) && act(() => api(`/api/admin/users/${u.id}?reset=1`, { method: "DELETE" }), "Trading history cleared.")}>Reset trades</button>
                    <button className="btn btn-sm text-down" onClick={() => confirm(`Delete ${u.username} and all their data? This cannot be undone.`) && act(() => api(`/api/admin/users/${u.id}`, { method: "DELETE" }), "Account deleted.")}><Icon name="trash" size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={create} onClose={() => setCreate(false)} title="New account">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Username</label><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></div>
            <div><label className="label">Name</label><input className="input" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
            <div><label className="label">Password</label><input className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
            <div><label className="label">Starting balance (৳)</label><input className="input fig" value={form.startingBalance} onChange={(e) => setForm({ ...form, startingBalance: e.target.value })} /></div>
          </div>
          <button className="btn btn-primary" onClick={() => act(() => api("/api/admin/users", { body: { ...form, startingBalance: Number(form.startingBalance) || undefined } }), "Account created.").then(() => setCreate(false))}>Create account</button>
        </div>
      </Modal>

      <Modal open={!!bal} onClose={() => setBal(null)} title={`Adjust balance of ${bal?.display_name}`}>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">Use a minus sign to take money out. The change and your note appear in the student's journal and report, marked “by superuser”.</p>
          <input className="input fig" placeholder="Amount, e.g. 200000 or -50000" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input className="input" placeholder="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn btn-primary" disabled={!Number(amount) || note.length < 3} onClick={() => act(() => api(`/api/balance?as=${bal.id}`, { body: { amount: Number(amount), date: dhakaToday(), note } }), "Balance adjusted.").then(() => { setBal(null); setAmount(""); setNote(""); })}>Apply</button>
        </div>
      </Modal>

      <Modal open={!!pwFor} onClose={() => setPwFor(null)} title={`New password for ${pwFor?.username}`}>
        <div className="flex flex-col gap-3">
          <input className="input" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="At least 6 characters" />
          <button className="btn btn-primary" disabled={newPw.length < 6} onClick={() => act(() => api(`/api/admin/users/${pwFor.id}`, { method: "PATCH", body: { password: newPw } }), "Password changed.").then(() => { setPwFor(null); setNewPw(""); })}>Set password</button>
        </div>
      </Modal>
    </section>
  );
}

/* ---------------- rules ---------------- */
function RulesEditor() {
  const { data, mutate } = useApi<{ rules: Rules; defaults: Rules }>("/api/admin/rules");
  const [r, setR] = useState<Rules | null>(null);
  useEffect(() => {
    if (data) setR(data.rules);
  }, [data]);
  if (!r || !data) return null;
  const set = <K extends keyof Rules>(k: K, v: Rules[K]) => setR({ ...r, [k]: v });
  const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
  const Toggle = ({ k, label, hint }: { k: keyof Rules; label: string; hint?: string }) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={!!r[k]} onChange={(e) => set(k, e.target.checked as never)} />
      <span><b>{label}</b>{hint && <span className="block text-muted">{hint}</span>}</span>
    </label>
  );
  async function save() {
    try {
      await api("/api/admin/rules", { method: "PUT", body: r });
      toast("Rules saved. They apply to new orders from now on.");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="panel">
        <div className="panel-head"><h2>Session</h2></div>
        <div className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-3 gap-3">
            <div><label className="label">Opens</label><input className="input fig" value={r.sessionOpen} onChange={(e) => set("sessionOpen", e.target.value)} /></div>
            <div><label className="label">Closes</label><input className="input fig" value={r.sessionClose} onChange={(e) => set("sessionClose", e.target.value)} /></div>
            <div><label className="label">Post-close until</label><input className="input fig" value={r.postCloseUntil} onChange={(e) => set("postCloseUntil", e.target.value)} /></div>
          </div>
          <div>
            <span className="label">Trading days</span>
            <div className="flex gap-1">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => (
                <button key={d} className={`chip cursor-pointer ${r.tradingDays.includes(i) ? "chip-accent" : ""}`} onClick={() => set("tradingDays", r.tradingDays.includes(i) ? r.tradingDays.filter((x) => x !== i) : [...r.tradingDays, i].sort())}>{d}</button>
              ))}
            </div>
          </div>
          <Toggle k="enforceHours" label="Only fill market orders while DSE is open" hint="Off = students can trade at the last price any time." />
          <Toggle k="allowBackdated" label="Allow trades at past closing prices" />
          <div><label className="label">Furthest back a trade may be dated (days, blank = any)</label><input className="input fig" value={r.backdatedMaxDays ?? ""} onChange={(e) => set("backdatedMaxDays", numOrNull(e.target.value))} /></div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Circuit breaker</h2><Toggle k="enforceCircuit" label="Enforce" /></div>
        <div className="p-4">
          <table className="tbl">
            <thead><tr><th>Previous close up to (৳)</th><th>Allowed move ±%</th><th /></tr></thead>
            <tbody>
              {r.circuitTiers.map((t, i) => (
                <tr key={i}>
                  <td className="l"><input className="input fig" value={t.upTo ?? ""} placeholder="no limit" onChange={(e) => set("circuitTiers", r.circuitTiers.map((x, j) => (j === i ? { ...x, upTo: numOrNull(e.target.value) } : x)))} /></td>
                  <td><input className="input fig" value={t.pct} onChange={(e) => set("circuitTiers", r.circuitTiers.map((x, j) => (j === i ? { ...x, pct: Number(e.target.value) } : x)))} /></td>
                  <td><button className="btn btn-ghost btn-icon btn-sm" onClick={() => set("circuitTiers", r.circuitTiers.filter((_, j) => j !== i))}><Icon name="trash" size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn btn-sm mt-2" onClick={() => set("circuitTiers", [...r.circuitTiers, { upTo: null, pct: 5 }])}>Add tier</button>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div><label className="label">Tick size (৳)</label><input className="input fig" value={r.tickSize} onChange={(e) => set("tickSize", Number(e.target.value))} /></div>
            <div><label className="label">Market lot</label><input className="input fig" value={r.marketLot} onChange={(e) => set("marketLot", Number(e.target.value))} /></div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Settlement & costs</h2><Toggle k="enforceSettlement" label="Enforce" /></div>
        <div className="flex flex-col gap-3 p-4">
          <div>
            <span className="label">Trading days before bought shares can be sold, per category</span>
            <div className="grid grid-cols-6 gap-2">
              {["A", "B", "G", "N", "Z", "default"].map((c) => (
                <div key={c}><span className="hint">{c}</span><input className="input fig" value={r.settlementDays[c] ?? ""} onChange={(e) => set("settlementDays", { ...r.settlementDays, [c]: Number(e.target.value) })} /></div>
              ))}
            </div>
            <p className="hint mt-1">DSE uses T+2 (Z category T+3). Set all to 1 when T+1 settlement starts.</p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="label">Commission %</label><input className="input fig" value={r.commissionPct} onChange={(e) => set("commissionPct", Number(e.target.value))} /></div>
            <div><label className="label">Minimum (৳)</label><input className="input fig" value={r.minCommission} onChange={(e) => set("minCommission", Number(e.target.value))} /></div>
            <div><label className="label">Risk-free rate %</label><input className="input fig" value={r.riskFreePct} onChange={(e) => set("riskFreePct", Number(e.target.value))} /></div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Course limits</h2></div>
        <div className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Orders per company per day</label><input className="input fig" placeholder="no limit" value={r.maxOrdersPerSymbolPerDay ?? ""} onChange={(e) => set("maxOrdersPerSymbolPerDay", numOrNull(e.target.value))} /></div>
            <div><label className="label">Shares per company per day</label><input className="input fig" placeholder="no limit" value={r.maxQtyPerSymbolPerDay ?? ""} onChange={(e) => set("maxQtyPerSymbolPerDay", numOrNull(e.target.value))} /></div>
            <div><label className="label">Largest single order (৳)</label><input className="input fig" placeholder="no limit" value={r.maxOrderValue ?? ""} onChange={(e) => set("maxOrderValue", numOrNull(e.target.value))} /></div>
            <div><label className="label">Largest holding (% of portfolio)</label><input className="input fig" placeholder="no limit" value={r.maxPositionPct ?? ""} onChange={(e) => set("maxPositionPct", numOrNull(e.target.value))} /></div>
            <div><label className="label">Default starting balance (৳)</label><input className="input fig" value={r.defaultStartingBalance} onChange={(e) => set("defaultStartingBalance", Number(e.target.value))} /></div>
            <div><label className="label">Minimum reasoning length</label><input className="input fig" value={r.minRationaleChars} onChange={(e) => set("minRationaleChars", Number(e.target.value))} /></div>
          </div>
          <Toggle k="requireRationale" label="Require reasoning with every order" />
          <Toggle k="liquidityCheck" label="Quantity cannot exceed shares actually traded that session" />
          <Toggle k="blockZCategory" label="Block buying Z category shares" />
        </div>
      </section>

      <div className="flex gap-2 lg:col-span-2">
        <button className="btn btn-primary" onClick={save}>Save rules</button>
        <button className="btn" onClick={() => setR(data.defaults)}>Restore DSE defaults</button>
      </div>
    </div>
  );
}

/* ---------------- data ---------------- */
function monthChunks(from: string, to: string) {
  const out: [string, string][] = [];
  let d = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (d <= end) {
    const s = d.toISOString().slice(0, 10);
    const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    out.push([s, (e < end ? e : end).toISOString().slice(0, 10)]);
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return out;
}

function DataTab() {
  const { data, mutate } = useApi<any>("/api/admin/status", { refreshInterval: 15000 });
  const { mutate: mutLive } = useLive();
  const [from, setFrom] = useState(new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(dhakaToday());
  const [job, setJob] = useState<{ label: string; done: number; total: number; log: string[] } | null>(null);
  const [csv, setCsv] = useState("");
  const stop = useMemo(() => ({ v: false }), []);

  async function one(label: string, body: any) {
    setJob({ label, done: 0, total: 1, log: [] });
    try {
      const r = await api("/api/admin/sync", { body });
      setJob({ label, done: 1, total: 1, log: [JSON.stringify(r).slice(0, 400)] });
      toast(`${label}: done.`);
    } catch (e) {
      setJob({ label, done: 1, total: 1, log: [(e as Error).message] });
      toast((e as Error).message, "error");
    }
    mutate();
    mutLive();
    globalMutate((k) => typeof k === "string" && k.startsWith("/api/market"));
  }

  async function history() {
    const chunks = monthChunks(from, to);
    stop.v = false;
    const log: string[] = [];
    setJob({ label: "Loading price history", done: 0, total: chunks.length, log });
    for (let i = 0; i < chunks.length && !stop.v; i++) {
      const [a, b] = chunks[i];
      try {
        const r = await api<{ prices: number; indexDays: number }>("/api/admin/sync", { body: { job: "range", from: a, to: b } });
        log.unshift(`${a} to ${b}: ${n0(r.prices)} prices, ${r.indexDays} index days`);
      } catch (e) {
        log.unshift(`${a} to ${b}: failed, ${(e as Error).message}`);
      }
      setJob({ label: "Loading price history", done: i + 1, total: chunks.length, log: [...log] });
    }
    mutate();
    mutLive();
    toast("History load finished.");
  }

  async function profiles() {
    stop.v = false;
    const log: string[] = [];
    let remaining = 1,
      done = 0,
      guard = 0;
    setJob({ label: "Loading company profiles", done: 0, total: data?.profiles?.total || 1, log });
    while (remaining > 0 && !stop.v && guard++ < 200) {
      try {
        const r = await api<{ done: number; tried: number; remaining: number }>("/api/admin/sync", { body: { job: "companies", limit: 6 } });
        done += r.done;
        remaining = r.remaining;
        if (r.tried === 0) break;
        if (r.done === 0) log.unshift(`A batch of ${r.tried} returned nothing; DSE may be blocking. Stopping.`);
        setJob({ label: "Loading company profiles", done, total: done + remaining, log: [...log] });
        if (r.done === 0) break;
      } catch (e) {
        log.unshift((e as Error).message);
        break;
      }
    }
    mutate();
    toast("Company profiles updated.");
  }

  async function importCsv(text: string) {
    try {
      const r = await api("/api/admin/import-prices", { body: { csv: text } });
      toast(`Imported ${n0(r.rows)} ${r.kind} rows.`);
      setCsv("");
      mutate();
      mutLive();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const c = data?.counts;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="panel lg:col-span-2">
        <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 lg:grid-cols-8">
          {[
            ["Instruments", n0(c?.companies)],
            ["Profiles loaded", data?.profiles ? `${data.profiles.done}/${data.profiles.total}` : "—"],
            ["Price rows", n0(c?.price_rows)],
            ["Sessions stored", c?.first_day ? `${fdate(c.first_day)} → ${fdate(c.last_day)}` : "none"],
            ["Index days", n0(c?.index_days)],
            ["Accounts", n0(c?.users)],
            ["Open orders", n0(c?.open_orders)],
            ["Database size", c?.db_size || "—"],
          ].map(([k, v]) => (
            <div key={k}><div className="stat-label">{k}</div><div className="fig font-semibold">{v}</div></div>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Load and refresh</h2></div>
        <div className="flex flex-col gap-4 p-4">
          <div>
            <p className="font-bold">1. Price history</p>
            <p className="hint mb-2">Downloads DSE's day-end archive month by month. A year takes a few minutes; keep this tab open.</p>
            <div className="flex flex-wrap items-end gap-2">
              <div><label className="label">From</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
              <div><label className="label">To</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
              <button className="btn btn-primary" disabled={!!job && job.done < job.total} onClick={history}><Icon name="download" size={16} />Load price history</button>
            </div>
          </div>
          <div>
            <p className="font-bold">2. Company profiles and index members</p>
            <p className="hint mb-2">Names, industries, categories, EPS, NAV, P/E, websites (used for logos), and DSEX/DS30/DSES membership. Needed for sector indices.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn" disabled={!!job && job.done < job.total} onClick={profiles}><Icon name="grid" size={16} />Load company profiles</button>
              <button className="btn" onClick={() => one("Index members", { job: "members" })}>Update index members</button>
            </div>
          </div>
          <div>
            <p className="font-bold">3. Today</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn" onClick={() => one("Live prices", { job: "live" })}><Icon name="refresh" size={16} />Refresh live prices</button>
              <button className="btn" onClick={() => one("Daily job", { job: "daily" })}>Run the daily close job now</button>
              <button className="btn" onClick={() => one("Open orders", { job: "orders" })}>Check open orders</button>
            </div>
          </div>
          {job && (
            <div className="rounded-lg bg-surface-2 p-3">
              <div className="flex items-center justify-between text-sm"><b>{job.label}</b><span className="fig">{job.done}/{job.total}</span></div>
              <div className="my-2 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent transition-all" style={{ width: `${(job.done / Math.max(1, job.total)) * 100}%` }} /></div>
              {job.done < job.total && <button className="btn btn-sm" onClick={() => (stop.v = true)}>Stop</button>}
              <ul className="fig mt-2 max-h-40 overflow-auto text-xs text-muted">{job.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>DSE connection</h2></div>
        <div className="p-4">
          {data?.sources && Object.keys(data.sources).length ? (
            <ul className="flex flex-col gap-2 text-sm">
              {Object.entries<any>(data.sources).map(([k, s]) => (
                <li key={k} className="flex items-start gap-2">
                  <Icon name={s.ok ? "check" : "warning"} size={16} className={`mt-0.5 shrink-0 ${s.ok ? "text-up" : "text-down"}`} />
                  <span className="min-w-0 flex-1"><b>{k}</b> <span className="text-muted">{ago(s.at)}{s.via ? ` via ${s.via}` : ""}</span>{s.error && <span className="block break-words text-xs text-down">{s.error}</span>}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No requests to DSE since this server instance started.</p>
          )}
          <p className="font-bold mt-5">Import prices from CSV</p>
          <p className="hint mb-2">If DSE's site is unreachable, paste or upload a CSV with a header row. Prices: <code>date,symbol,open,high,low,close,volume,ycp</code>. Indices: <code>date,dsex,dses,ds30</code>.</p>
          <textarea className="textarea fig text-xs" rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="date,symbol,open,high,low,close,volume,ycp" />
          <div className="mt-2 flex gap-2">
            <label className="btn btn-sm cursor-pointer"><Icon name="upload" size={14} />Choose file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) importCsv(await f.text()); }} /></label>
            <button className="btn btn-sm" disabled={csv.length < 10} onClick={() => importCsv(csv)}>Import pasted CSV</button>
          </div>
        </div>
      </section>

      <section className="panel lg:col-span-2">
        <div className="panel-head"><h2>Sync log</h2></div>
        <div className="scroll-thin max-h-80 overflow-auto">
          <table className="tbl">
            <thead><tr><th>When</th><th>Job</th><th>Result</th><th className="l">Message</th></tr></thead>
            <tbody>{(data?.log || []).map((l: any) => <tr key={l.id}><td className="l fig">{dateTime(l.started_at)}</td><td>{l.job}</td><td className={l.ok ? "up" : "down"}>{l.ok ? "ok" : "failed"}</td><td className="l whitespace-normal text-sm">{l.message}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/* ---------------- companies & logos ---------------- */
function Companies() {
  const { data: live } = useLive();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<any | null>(null);
  const [f, setF] = useState({ logoOverride: "", name: "", industry: "", category: "", website: "" });
  const rows = (live?.board || []).filter((r) => !q || r.symbol.toLowerCase().includes(q.toLowerCase()) || (r.name || "").toLowerCase().includes(q.toLowerCase())).slice(0, 80);
  useEffect(() => {
    if (edit) setF({ logoOverride: edit.logo || "", name: edit.name || "", industry: edit.industry || "", category: edit.category || "", website: edit.website || "" });
  }, [edit]);
  async function save() {
    try {
      await api(`/api/admin/company/${encodeURIComponent(edit.symbol)}`, { method: "PATCH", body: { logoOverride: f.logoOverride || null, name: f.name || undefined, industry: f.industry || undefined, category: f.category || undefined, website: f.website || undefined } });
      toast("Company updated.");
      setEdit(null);
      globalMutate((k) => typeof k === "string" && k.startsWith("/api/market"));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 250_000) return toast("Logo files must be under 250 KB.", "error");
    const r = new FileReader();
    r.onload = () => setF((x) => ({ ...x, logoOverride: String(r.result) }));
    r.readAsDataURL(file);
  }
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Companies</h2>
        <input className="input max-w-xs" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="hint px-4 pt-3">Logos come from DSE's profile or the company website's icon. Where neither works, upload the official logo here or paste its URL.</p>
      {!rows.length ? <Empty title="No companies loaded" /> : (
        <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {rows.map((r) => (
            <button key={r.symbol} onClick={() => setEdit(r)} className="panel flex items-center gap-3 p-2.5 text-left hover:border-accent">
              <CompanyLogo symbol={r.symbol} logo={r.logo} website={r.website} size={34} />
              <span className="min-w-0"><span className="fig block font-bold">{r.symbol}</span><span className="block truncate text-xs text-muted">{r.name || "No profile yet"}</span></span>
            </button>
          ))}
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Edit ${edit?.symbol}`}>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            {edit && <CompanyLogo key={f.logoOverride} symbol={edit.symbol} logo={f.logoOverride || null} website={f.website} size={56} />}
            <label className="btn cursor-pointer"><Icon name="upload" size={15} />Upload logo<input type="file" accept="image/*" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} /></label>
            {f.logoOverride && <button className="btn btn-ghost" onClick={() => setF({ ...f, logoOverride: "" })}>Remove</button>}
          </div>
          <div><label className="label">Logo URL</label><input className="input" value={f.logoOverride.startsWith("data:") ? "(uploaded image)" : f.logoOverride} onChange={(e) => setF({ ...f, logoOverride: e.target.value })} /></div>
          <div><label className="label">Website (domain)</label><input className="input" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="example.com.bd" /></div>
          <div><label className="label">Company name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid grid-cols-[1fr_90px] gap-3">
            <div><label className="label">Industry</label><input className="input" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} /></div>
            <div><label className="label">Category</label><input className="input fig" maxLength={1} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value.toUpperCase() })} /></div>
          </div>
          <button className="btn btn-primary" onClick={save}>Save</button>
        </div>
      </Modal>
    </section>
  );
}

function Audit() {
  const { data } = useApi<any>("/api/admin/status");
  return (
    <section className="panel scroll-thin overflow-x-auto">
      <table className="tbl">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Account</th><th className="l">Details</th></tr></thead>
        <tbody>{(data?.audit || []).map((a: any) => <tr key={a.id}><td className="l fig">{dateTime(a.created_at)}</td><td>{a.actor || "—"}</td><td>{a.action}</td><td>{a.target || "—"}</td><td className="l max-w-md truncate text-xs text-muted">{a.details ? JSON.stringify(a.details) : ""}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
