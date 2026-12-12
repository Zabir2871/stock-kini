"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, toast, downloadBlob, api } from "@/lib/client";
import { Chart, axis, cssVar, type ChartHandle } from "./Chart";
import { Icon } from "./Icon";
import { Skeleton, Empty } from "./ui";
import { tk, n2, n0, pct, short, tone, date as fdate } from "@/lib/shared/format";
import { summaryRows, txRows, period, type ReportData, type ReportChart } from "@/lib/report-export";
import { REPORT_CHARTS, REPORT_SECTIONS, tradesChart } from "@/lib/report-charts";
import { SectionTitle, T } from "./Tip";

export function ReportsPage() {
  const { data, isLoading, error } = useApi<ReportData>("/api/report");
  const refs = useRef<Record<string, ChartHandle | null>>({});
  const card = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [cfg, setCfg] = useState<ReportCfg>(DEFAULT_CFG);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sk_report_cfg") || "null");
      if (saved?.charts) setCfg({ ...DEFAULT_CFG, ...saved });
    } catch {}
  }, []);
  const save = (c: ReportCfg) => {
    setCfg(c);
    try {
      localStorage.setItem("sk_report_cfg", JSON.stringify(c));
    } catch {}
  };
  const traded = useMemo(() => [...new Set((data?.ledger || []).filter((l) => l.kind === "buy" || l.kind === "sell").map((l) => l.symbol as string))].sort(), [data]);
  const firstTrade = useMemo(() => (data?.ledger || []).find((l) => l.kind === "buy")?.trade_date as string | undefined, [data]);

  const opts = useMemo(() => {
    if (!data) return null;
    const o: Record<string, Record<string, unknown> | null> = {};
    for (const c of REPORT_CHARTS) o[c.key] = c.build(data);
    return o;
  }, [data]);

  /** Charts to export, in the chosen order, as PNG images with their size. */
  async function collect(): Promise<ReportChart[]> {
    const out: ReportChart[] = [];
    for (const k of cfg.charts) {
      const png = refs.current[k]?.png();
      if (!png) continue;
      const im = new Image();
      im.src = png;
      await im.decode().catch(() => {});
      const def = REPORT_CHARTS.find((c) => c.key === k);
      out.push({ title: def?.title || `${k.replace(/^trades:/, "")}: price and your trades`, png, w: im.naturalWidth || 1000, h: im.naturalHeight || 420 });
    }
    return out;
  }

  async function run(kind: string) {
    if (!data) return;
    setBusy(kind);
    try {
      const mod = await import("@/lib/report-export");
      const img = { charts: await collect(), sections: cfg.sections, title: cfg.title };
      if (kind === "pdf") await mod.exportPdf(data, img);
      else if (kind === "xlsx") await mod.exportXlsx(data, img);
      else if (kind === "docx") await mod.exportDocx(data, img);
      else if (kind === "csv") mod.exportCsv(data);
      else if (kind === "json") mod.exportJson(data);
      else if (kind === "backup") {
        const b = await api("/api/backup");
        downloadBlob(new Blob([JSON.stringify(b, null, 2)], { type: "application/json" }), `Stock-Kini-backup-${data.user.username}-${new Date().toISOString().slice(0, 10)}.json`);
      } else if (kind === "png" && card.current) {
        const { toPng } = await import("html-to-image");
        const url = await toPng(card.current, { pixelRatio: 2, backgroundColor: cssVar("--surface") });
        downloadBlob(await (await fetch(url)).blob(), `Stock-Kini-summary-${data.user.username}-${new Date().toISOString().slice(0, 10)}.png`);
      }
      toast("Download ready.");
    } catch (e) {
      console.error(e);
      toast(`Could not create the file: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  }

  if (error) return <div className="panel"><Empty icon="warning" title="Could not build the report">{(error as Error).message}</Empty></div>;
  if (isLoading || !data || !opts) return <Skeleton h={500} />;
  const p = data.portfolio;
  const tx = txRows(data);

  const buttons = [
    { k: "pdf", label: "PDF report", icon: "report", primary: true },
    { k: "xlsx", label: "Excel workbook", icon: "grid" },
    { k: "docx", label: "Word document", icon: "journal" },
    { k: "png", label: "Summary image (PNG)", icon: "area" },
    { k: "csv", label: "Transactions (CSV)", icon: "download" },
    { k: "json", label: "Report data (JSON)", icon: "database" },
    { k: "backup", label: "Full backup (JSON)", icon: "upload" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-[2rem]">Reports</h1>
          <p className="text-sm text-muted">Everything your instructor asks for: results, every transaction with your reasoning, and the charts. Choose the contents below; the preview is what goes into the PDF, Word and Excel files.</p>
        </div>
      </div>
      <section className="panel p-3">
        <div className="flex flex-wrap gap-2">
          {buttons.map((b) => (
            <button key={b.k} className={`btn ${b.primary ? "btn-primary" : ""}`} disabled={!!busy} onClick={() => run(b.k)}>
              <Icon name={b.icon} size={16} />
              {busy === b.k ? "Preparing…" : b.label}
            </button>
          ))}
          <button className="btn" onClick={() => window.print()}><Icon name="report" size={16} />Print</button>
        </div>
        <p className="hint mt-2">The full backup can be imported again from Account → Backups, on this or another Stock Kini installation.</p>
      </section>

      <ReportContents cfg={cfg} onChange={save} traded={traded} available={opts} />

      <div ref={card} className="flex flex-col gap-4 bg-bg">
      <div className="panel overflow-hidden">
        <div className="bg-rail px-5 py-4 text-white" style={{ borderBottom: "3px solid var(--accent)" }}>
          {cfg.title && <div className="text-sm text-rail-ink">{cfg.title}</div>}
          <div className="fig text-2xl font-semibold">{data.user.display_name}{data.user.student_id ? ` · ${data.user.student_id}` : ""}</div>
          <div className="text-sm text-rail-ink">{data.user.course ? `${data.user.course} · ` : ""}{period(data)}</div>
        </div>
        <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-4">
          <div><div className="stat-label"><T>Value at end</T></div><div className="stat-value">{tk(p.equity, 0)}</div></div>
          <div><div className="stat-label"><T>Profit / loss</T></div><div className={`stat-value ${tone(p.profit)}`}>{tk(p.profit, 0)}</div><div className={`fig text-sm ${tone(p.returnPct)}`}>{pct(p.returnPct)}</div></div>
          <div><div className="stat-label"><T>Time-weighted return</T></div><div className={`stat-value ${tone(p.metrics.twrPct)}`}>{pct(p.metrics.twrPct)}</div><div className="fig text-sm text-muted">DSEX {pct(p.metrics.dsexPct)}</div></div>
          <div><div className="stat-label"><T>Trades</T></div><div className="stat-value">{tx.filter((t) => t.type === "Buy" || t.type === "Sell").length}</div><div className="fig text-sm text-muted">{p.holdings.filter((h: any) => h.qty > 0).length} holdings</div></div>
        </div>
      </div>
      {cfg.charts.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          {cfg.charts.map((k) => {
            if (k.startsWith("trades:")) {
              const sym = k.slice(7);
              return <TradesPanel key={k} symbol={sym} from={firstTrade} data={data} setRef={(h) => (refs.current[k] = h)} />;
            }
            const def = REPORT_CHARTS.find((c) => c.key === k);
            if (!def) return null;
            return (
              <section key={k} className="panel">
                <div className="panel-head"><SectionTitle help={def.note}>{def.title}</SectionTitle></div>
                <div className="p-2">
                  {opts[k] ? <Chart ref={(h) => { refs.current[k] = h; }} option={opts[k]!} height={def.height || 270} /> : <Empty title="Nothing to draw yet">This chart needs more trading days or trades.</Empty>}
                </div>
              </section>
            );
          })}
        </div>
      )}
      </div>

      {cfg.sections.summary !== false && (
        <section className="panel">
          <div className="panel-head"><SectionTitle>Summary</SectionTitle></div>
          <table className="tbl"><tbody>{summaryRows(data).map(([k, v]) => <tr key={k}><td className="l"><T>{k}</T></td><td className="fig">{v.replace(/^(-?)Tk /, "$1৳")}</td></tr>)}</tbody></table>
        </section>
      )}

      {cfg.sections.transactions !== false && (
      <section className="panel">
        <div className="panel-head"><SectionTitle>Transactions and reasoning</SectionTitle><span className="hint">{tx.length} entries</span></div>
        <div className="scroll-thin overflow-x-auto">
          <table className="tbl">
            <thead><tr><th><T>Date</T></th><th><T>Type</T></th><th><T>Company</T></th><th><T>Shares</T></th><th><T>Price</T></th><th><T>Cash effect</T></th><th className="l"><T>Reasoning</T></th></tr></thead>
            <tbody>
              {tx.map((r, i) => (
                <tr key={i} className="align-top">
                  <td className="l fig">{fdate(r.date)}</td>
                  <td className="l">{r.type}{r.how && <span className="block text-xs text-muted">{r.how}</span>}</td>
                  <td className="l fig font-bold">{r.symbol}</td>
                  <td className="fig">{r.qty == null ? "" : n0(r.qty)}</td>
                  <td className="fig">{r.price == null ? "" : n2(r.price)}</td>
                  <td className={`fig ${tone(r.cash)}`}>{tk(r.cash)}</td>
                  <td className="l min-w-[280px] whitespace-normal">{r.reasoning}{r.context && <span className="mt-1 block text-xs text-muted">At the time: {r.context}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      )}
      {cfg.sections.closed !== false && p.closed.length > 0 && (
        <section className="panel">
          <div className="panel-head"><SectionTitle>Closed trades</SectionTitle></div>
          <table className="tbl">
            <thead><tr><th><T>Date</T></th><th><T>Company</T></th><th><T>Shares</T></th><th><T>Avg cost</T></th><th><T>Sold at</T></th><th><T>Profit</T></th></tr></thead>
            <tbody>{p.closed.map((c: any) => <tr key={c.id}><td className="l fig">{fdate(c.date)}</td><td className="l fig font-bold">{c.symbol}</td><td className="fig">{n0(c.qty)}</td><td className="fig">{n2(c.avgCost)}</td><td className="fig">{n2(c.price)}</td><td className={`fig ${tone(c.pnl)}`}>{tk(c.pnl, 0)} ({pct(c.pnlPct)})</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}

/* ---------------- report contents picker ---------------- */

interface ReportCfg {
  title: string;
  charts: string[]; // chart keys in order; "trades:SYMBOL" for a company price chart
  sections: Record<string, boolean>;
}
const DEFAULT_CFG: ReportCfg = { title: "", charts: ["equity", "vsDsex", "allocation"], sections: {} };

function ReportContents({ cfg, onChange, traded, available }: { cfg: ReportCfg; onChange: (c: ReportCfg) => void; traded: string[]; available: Record<string, unknown> | null }) {
  const [open, setOpen] = useState(true);
  const toggle = (k: string) => onChange({ ...cfg, charts: cfg.charts.includes(k) ? cfg.charts.filter((x) => x !== k) : [...cfg.charts, k] });
  const move = (k: string, by: number) => {
    const i = cfg.charts.indexOf(k);
    const j = i + by;
    if (i < 0 || j < 0 || j >= cfg.charts.length) return;
    const c = [...cfg.charts];
    [c[i], c[j]] = [c[j], c[i]];
    onChange({ ...cfg, charts: c });
  };
  const label = (k: string) => (k.startsWith("trades:") ? `${k.slice(7)}: price and your trades` : REPORT_CHARTS.find((c) => c.key === k)?.title || k);
  return (
    <section className="panel">
      <div className="panel-head">
        <SectionTitle>Report contents</SectionTitle>
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide" : `Show (${cfg.charts.length} charts)`}</button>
      </div>
      {open && (
        <div className="grid gap-5 p-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <div>
              <label className="label" htmlFor="rep-title">Report title (optional)</label>
              <input id="rep-title" className="input" maxLength={90} placeholder="e.g. FIN 302 trading simulation: final report" value={cfg.title} onChange={(e) => onChange({ ...cfg, title: e.target.value })} />
            </div>
            <fieldset>
              <legend className="label">Charts to include</legend>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {REPORT_CHARTS.map((c) => (
                  <label key={c.key} className={`flex min-h-10 items-start gap-2 py-1 text-sm ${available && !available[c.key] ? "text-muted" : ""}`}>
                    <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={cfg.charts.includes(c.key)} onChange={() => toggle(c.key)} />
                    <span>{c.title}<span className="block text-xs text-muted">{available && !available[c.key] ? "Not enough data yet" : c.note}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            {traded.length > 0 && (
              <fieldset>
                <legend className="label">Company price charts with your buys and sells marked</legend>
                <div className="flex flex-wrap gap-1.5">
                  {traded.map((s) => {
                    const on = cfg.charts.includes(`trades:${s}`);
                    return <button key={s} type="button" aria-pressed={on} className={`chip fig cursor-pointer ${on ? "chip-accent" : ""}`} onClick={() => toggle(`trades:${s}`)}>{s}</button>;
                  })}
                </div>
              </fieldset>
            )}
          </div>
          <div className="flex flex-col gap-4">
            <div>
              <p className="label">Order in the files</p>
              {cfg.charts.length === 0 ? (
                <p className="hint">No charts chosen: the files will contain text and tables only.</p>
              ) : (
                <ol className="flex flex-col gap-1">
                  {cfg.charts.map((k, i) => (
                    <li key={k} className="flex items-center gap-2 rounded-md bg-surface-2 py-1 pl-3 pr-1 text-sm">
                      <span className="fig w-5 text-muted">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{label(k)}</span>
                      <button className="btn btn-sm btn-ghost px-2" aria-label={`Move ${label(k)} up`} disabled={i === 0} onClick={() => move(k, -1)}><Icon name="up" size={14} /></button>
                      <button className="btn btn-sm btn-ghost px-2" aria-label={`Move ${label(k)} down`} disabled={i === cfg.charts.length - 1} onClick={() => move(k, 1)}><Icon name="down" size={14} /></button>
                      <button className="btn btn-sm btn-ghost px-2" aria-label={`Remove ${label(k)}`} onClick={() => toggle(k)}><Icon name="close" size={14} /></button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <fieldset>
              <legend className="label">Sections</legend>
              {REPORT_SECTIONS.map((x) => (
                <label key={x.key} className="flex min-h-9 items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-[var(--accent)]" checked={cfg.sections[x.key] !== false} onChange={(e) => onChange({ ...cfg, sections: { ...cfg.sections, [x.key]: e.target.checked } })} />
                  {x.label}
                </label>
              ))}
              <p className="hint mt-1">The Excel workbook always keeps every data sheet; sections apply to PDF and Word.</p>
            </fieldset>
            <button className="btn btn-sm self-start" onClick={() => onChange(DEFAULT_CFG)}>Reset to the standard report</button>
          </div>
        </div>
      )}
    </section>
  );
}

function TradesPanel({ symbol, from, data, setRef }: { symbol: string; from?: string; data: ReportData; setRef: (h: ChartHandle | null) => void }) {
  const start = from ? new Date(new Date(from).getTime() - 30 * 864e5).toISOString().slice(0, 10) : "";
  const { data: hist } = useApi<{ rows: { d: string; c: number }[] }>(`/api/company/${encodeURIComponent(symbol)}/history?from=${start}`);
  const opt = useMemo(() => (hist?.rows.length ? tradesChart(symbol, hist.rows.map((r) => ({ d: r.d, c: Number(r.c) })), data) : null), [hist, symbol, data]);
  return (
    <section className="panel">
      <div className="panel-head"><SectionTitle help="Closing price over your trading period. Green triangles are buys, red pins are sells.">{symbol}: price and your trades</SectionTitle></div>
      <div className="p-2">{!hist ? <Skeleton h={270} /> : opt ? <Chart ref={setRef} option={opt} height={270} /> : <Empty title="No stored prices for this period" />}</div>
    </section>
  );
}
