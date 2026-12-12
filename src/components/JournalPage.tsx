"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApi, api, toast } from "@/lib/client";
import { CompanyLogo } from "./CompanyLogo";
import { Icon } from "./Icon";
import { Empty, Seg, Skeleton, Modal } from "./ui";
import { tk, n2, n0, date as fdate, dateTime, pct } from "@/lib/shared/format";
import { MODELS } from "@/lib/shared/forecast";
import { SectionTitle, T } from "./Tip";

type Tab = "trades" | "orders" | "notes" | "forecasts";

const KIND_LABEL: Record<string, string> = { buy: "Bought", sell: "Sold", deposit: "Money added", withdraw: "Money removed", dividend: "Dividend", bonus: "Bonus shares", fee: "Fee" };

export function JournalPage() {
  const [tab, setTab] = useState<Tab>("trades");
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[2rem]">Journal</h1>
        <p className="text-sm text-muted">Every transaction with the reasoning you gave and what the market looked like at that moment.</p>
      </div>
      <Seg<Tab>
        label="Journal views"
        value={tab}
        onChange={setTab}
        options={[
          { v: "trades", label: <><Icon name="journal" size={15} />Transactions</> },
          { v: "orders", label: <><Icon name="clock" size={15} />All orders</> },
          { v: "notes", label: <><Icon name="note" size={15} />Research notes</> },
          { v: "forecasts", label: <><Icon name="forecast" size={15} />Saved forecasts</> },
        ]}
      />
      {tab === "trades" ? <Trades /> : tab === "orders" ? <Orders /> : tab === "notes" ? <Notes /> : <Forecasts />}
    </div>
  );
}

function Trades() {
  const { data, isLoading, mutate } = useApi<{ entries: any[] }>("/api/ledger");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<any | null>(null);
  const list = useMemo(() => (data?.entries || []).filter((e) => (!kind || e.kind === kind) && (!q || (e.symbol || "").toLowerCase().includes(q.toLowerCase()) || (e.rationale || "").toLowerCase().includes(q.toLowerCase()) || (e.tags || []).some((t: string) => t.toLowerCase().includes(q.toLowerCase())))), [data, kind, q]);
  if (isLoading) return <Skeleton h={400} />;
  if (!data?.entries.length) return <div className="panel"><Empty icon="journal" title="No transactions yet" /></div>;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[220px] flex-1">
          <Icon name="search" size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input pl-8" placeholder="Search code, reasoning or tag" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search journal" />
        </label>
        <select className="select w-auto" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
          <option value="">Everything</option>
          {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <ol className="flex flex-col gap-3">
        {list.map((e) => (
          <li key={e.id} className="panel p-4">
            <div className="flex flex-wrap items-center gap-3">
              {e.symbol ? <CompanyLogo symbol={e.symbol} logo={e.logo} website={e.website} size={34} /> : <span className="grid h-[34px] w-[34px] place-items-center rounded-md bg-surface-2 text-muted"><Icon name="wallet" /></span>}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`chip ${e.kind === "buy" || e.kind === "deposit" || e.kind === "dividend" || e.kind === "bonus" ? "chip-up" : e.kind === "sell" || e.kind === "withdraw" ? "chip-down" : ""}`}>{KIND_LABEL[e.kind] || e.kind}</span>
                  {e.symbol && <Link href={`/company/${encodeURIComponent(e.symbol)}`} className="fig text-lg font-bold hover:underline">{e.symbol}</Link>}
                  {e.order_type === "historical" && <span className="chip" title="Recorded at a past closing price">past close</span>}
                  {e.order_type === "limit" && <span className="chip">limit</span>}
                  {(e.tags || []).map((t: string) => <span key={t} className="chip chip-accent">{t}</span>)}
                </div>
                <div className="fig text-sm text-muted">
                  {fdate(e.trade_date)}
                  {e.quantity ? ` · ${n0(e.quantity)} shares` : ""}
                  {e.price ? ` @ ৳${n2(e.price)}` : ""}
                  {e.fees ? ` · commission ${tk(e.fees)}` : ""}
                </div>
              </div>
              <div className={`fig text-right text-lg font-semibold ${e.cash > 0 ? "up" : e.cash < 0 ? "down" : ""}`}>{e.cash ? `${e.cash > 0 ? "+" : "−"}${tk(Math.abs(e.cash))}` : "—"}</div>
            </div>
            {(e.rationale || e.note) && <p className="mt-3 whitespace-pre-line border-l-2 border-accent pl-3">{e.rationale || e.note}</p>}
            {e.context && (e.kind === "buy" || e.kind === "sell") && <Context c={e.context} />}
            {(e.kind === "buy" || e.kind === "sell") && (
              <div className="mt-2 flex justify-end">
                <button className="btn btn-ghost btn-sm" onClick={() => setEdit(e)}><Icon name="edit" size={14} />{e.rationale ? "Edit reasoning" : "Add reasoning"}</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <EditRationale entry={edit} onClose={() => setEdit(null)} onSaved={() => mutate()} />
    </>
  );
}

function Context({ c }: { c: any }) {
  const items: [string, string][] = [];
  if (c.ycp) items.push(["Prev close", n2(c.ycp)]);
  if (c.sma20) items.push(["SMA 20", n2(c.sma20)]);
  if (c.sma50) items.push(["SMA 50", n2(c.sma50)]);
  if (c.rsi14) items.push(["RSI 14", n2(c.rsi14)]);
  if (c.high52w) items.push(["52w high", n2(c.high52w)]);
  if (c.low52w) items.push(["52w low", n2(c.low52w)]);
  if (c.pe) items.push(["P/E", n2(c.pe)]);
  if (c.band) items.push(["Circuit band", `${n2(c.band.low)}–${n2(c.band.high)}`]);
  if (c.forecastModel) items.push(["Forecast", `${c.forecastModel}: ৳${n2(c.forecastEnd)} in ${c.forecastHorizon}`]);
  if (c.chart) items.push(["Chart view", String(c.chart)]);
  if (!items.length) return null;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-bold text-muted">Market at the time of the trade</summary>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-surface-2 p-3 text-sm sm:grid-cols-4">
        {items.map(([k, v]) => (
          <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="fig">{v}</dd></div>
        ))}
      </dl>
    </details>
  );
}

function EditRationale({ entry, onClose, onSaved }: { entry: any | null; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const open = !!entry;
  useEffect(() => {
    if (entry) setText(entry.rationale || "");
  }, [entry]);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/ledger/${entry.id}`, { method: "PATCH", body: { rationale: text } });
      toast("Reasoning updated.");
      onSaved();
      setText("");
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={() => { setText(""); onClose(); }} title="Reasoning for this trade">
      <p className="mb-2 text-sm text-muted">Amounts and dates cannot be changed. Edits are marked in your report.</p>
      <textarea className="textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn btn-primary mt-3" onClick={save} disabled={busy}>Save</button>
    </Modal>
  );
}

function Orders() {
  const { data, isLoading } = useApi<{ orders: any[] }>("/api/orders");
  if (isLoading) return <Skeleton h={300} />;
  if (!data?.orders.length) return <div className="panel"><Empty icon="clock" title="No orders yet" /></div>;
  return (
    <section className="panel scroll-thin overflow-x-auto">
      <table className="tbl">
        <thead><tr><th><T>Placed</T></th><th><T>Company</T></th><th><T>Side</T></th><th><T>Type</T></th><th><T>Shares</T></th><th><T>Limit</T></th><th><T>Filled at</T></th><th><T>Session</T></th><th><T>Status</T></th></tr></thead>
        <tbody>
          {data.orders.map((o) => (
            <tr key={o.id} title={o.status_note || ""}>
              <td className="l fig">{dateTime(o.placed_at)}</td>
              <td className="l fig font-bold">{o.symbol}</td>
              <td className={o.side === "buy" ? "up" : "down"}>{o.side}</td>
              <td>{o.order_type === "historical" ? "past close" : o.order_type}</td>
              <td className="fig">{n0(o.quantity)}</td>
              <td className="fig">{o.limit_price ? n2(o.limit_price) : "—"}</td>
              <td className="fig">{o.fill_price ? n2(o.fill_price) : "—"}</td>
              <td className="fig">{fdate(o.trade_date)}</td>
              <td><span className={`chip ${o.status === "filled" ? "chip-up" : o.status === "open" ? "chip-accent" : o.status === "rejected" ? "chip-down" : ""}`}>{o.status}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Notes() {
  const { data, mutate, isLoading } = useApi<{ notes: any[] }>("/api/notes");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [symbol, setSymbol] = useState("");
  async function add() {
    try {
      await api("/api/notes", { body: { title, body, symbol: symbol || null } });
      setTitle("");
      setBody("");
      setSymbol("");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function del(id: number) {
    await api(`/api/notes/${id}`, { method: "DELETE" });
    mutate();
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <section className="panel h-fit">
        <div className="panel-head"><SectionTitle>New note</SectionTitle></div>
        <div className="flex flex-col gap-2 p-4">
          <input className="input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="input fig" placeholder="Trading code (optional)" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
          <textarea className="textarea" rows={6} placeholder="Market observations, plans, lessons learned…" value={body} onChange={(e) => setBody(e.target.value)} />
          <button className="btn btn-primary self-start" onClick={add} disabled={!title.trim()}>Add note</button>
        </div>
      </section>
      <section className="flex flex-col gap-3">
        {isLoading ? <Skeleton h={200} /> : !data?.notes.length ? <div className="panel"><Empty icon="note" title="No notes yet">Write down what you notice about the market. Notes are included in your report.</Empty></div> : data.notes.map((n) => (
          <article key={n.id} className="panel p-4">
            <div className="flex items-start gap-2">
              <div className="flex-1">
                <h3 className="text-lg">{n.title}</h3>
                <p className="fig text-xs text-muted">{n.symbol ? `${n.symbol} · ` : ""}{dateTime(n.updated_at)}</p>
              </div>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => del(n.id)} title="Delete note"><Icon name="trash" size={15} /></button>
            </div>
            {n.body && <p className="mt-2 whitespace-pre-line">{n.body}</p>}
          </article>
        ))}
      </section>
    </div>
  );
}

function Forecasts() {
  const { data, isLoading } = useApi<{ forecasts: any[] }>("/api/forecasts");
  if (isLoading) return <Skeleton h={300} />;
  if (!data?.forecasts.length) return <div className="panel"><Empty icon="forecast" title="No saved forecasts">Open a company, go to Forecast, and save one. It is checked against real prices as days pass.</Empty></div>;
  return (
    <section className="panel scroll-thin overflow-x-auto">
      <table className="tbl">
        <thead><tr><th><T>Made on</T></th><th><T>Company</T></th><th><T>Model</T></th><th><T>Horizon</T></th><th><T>Predicted end</T></th><th><T>Days checked</T></th><th><T>Avg error</T></th></tr></thead>
        <tbody>
          {data.forecasts.map((f) => {
            const act = new Map((f.actual || []).map((a: any) => [a.date, a.close]));
            const pairs = (f.points as any[]).filter((p) => act.has(p.date));
            const mape = pairs.length ? (pairs.reduce((s, p) => s + Math.abs((act.get(p.date) as number) - p.value) / (act.get(p.date) as number), 0) / pairs.length) * 100 : null;
            return (
              <tr key={f.id}>
                <td className="l fig">{fdate(f.base_date)}</td>
                <td className="l"><Link className="fig font-bold hover:underline" href={`/company/${encodeURIComponent(f.symbol)}?tab=forecast`}>{f.symbol}</Link></td>
                <td className="l">{MODELS.find((m) => m.id === f.model)?.name || f.model}</td>
                <td className="fig">{f.horizon}</td>
                <td className="fig">৳{n2(f.points[f.points.length - 1]?.value)}</td>
                <td className="fig">{pairs.length}/{f.points.length}</td>
                <td className="fig">{mape == null ? "—" : pct(mape, 2, false)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
