"use client";
import { useMemo, useRef, useState } from "react";
import { useApi, toast, downloadBlob, api } from "@/lib/client";
import { Chart, axis, cssVar, type ChartHandle } from "./Chart";
import { Icon } from "./Icon";
import { Skeleton, Empty } from "./ui";
import { tk, n2, n0, pct, short, tone, date as fdate } from "@/lib/shared/format";
import { summaryRows, txRows, period, type ReportData } from "@/lib/report-export";

export function ReportsPage() {
  const { data, isLoading, error } = useApi<ReportData>("/api/report");
  const eq = useRef<ChartHandle>(null);
  const vs = useRef<ChartHandle>(null);
  const al = useRef<ChartHandle>(null);
  const card = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const opts = useMemo(() => {
    if (!data) return null;
    const c = data.portfolio.curve;
    const s = data.portfolio.metrics.series;
    return {
      equity: {
        animation: false,
        tooltip: { trigger: "axis" },
        xAxis: axis({ type: "category", data: c.map((x: any) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", scale: true, axisLabel: { formatter: (v: number) => short(v) } }),
        series: [
          { name: "Total value", type: "line", showSymbol: false, data: c.map((x: any) => x.equity.toFixed(0)), lineStyle: { width: 2.4, color: "#e9a23b" }, itemStyle: { color: "#e9a23b" }, areaStyle: { color: "rgba(233,162,59,.15)" } },
          { name: "Money put in", type: "line", step: "end", showSymbol: false, data: c.map((x: any) => x.contributions.toFixed(0)), lineStyle: { type: "dashed", color: "#5b6a72" }, itemStyle: { color: "#5b6a72" } },
        ],
      },
      vs: {
        animation: false,
        tooltip: { trigger: "axis" },
        xAxis: axis({ type: "category", data: s.map((x: any) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [
          { name: "Portfolio", type: "line", showSymbol: false, data: s.map((x: any) => x.twr.toFixed(2)), lineStyle: { width: 2.4, color: "#e9a23b" }, itemStyle: { color: "#e9a23b" } },
          { name: "DSEX", type: "line", showSymbol: false, data: s.map((x: any) => (x.dsex == null ? null : x.dsex.toFixed(2))), lineStyle: { color: "#17324d" }, itemStyle: { color: "#17324d" } },
        ],
      },
      alloc: {
        animation: false,
        tooltip: { trigger: "item" },
        legend: { type: "scroll", orient: "vertical", right: 0, top: "middle" },
        series: [{ type: "pie", radius: ["45%", "75%"], center: ["35%", "50%"], label: { show: false }, data: [...data.portfolio.holdings.filter((h: any) => h.qty > 0).map((h: any) => ({ name: h.symbol, value: Math.round(h.value) })), { name: "Cash", value: Math.round(Math.max(0, data.portfolio.cash)) }] }],
      },
    };
  }, [data]);

  async function run(kind: string) {
    if (!data) return;
    setBusy(kind);
    try {
      const mod = await import("@/lib/report-export");
      const img = { equity: eq.current?.png(), vsDsex: vs.current?.png(), allocation: al.current?.png() };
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
          <p className="text-sm text-muted">Everything your instructor asks for: results, every transaction with your reasoning, and the charts. The preview below is what goes into the files.</p>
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

      <div ref={card} className="panel overflow-hidden">
        <div className="bg-rail px-5 py-4 text-white" style={{ borderBottom: "3px solid var(--accent)" }}>
          <div className="fig text-2xl font-semibold">{data.user.display_name}{data.user.student_id ? ` · ${data.user.student_id}` : ""}</div>
          <div className="text-sm text-rail-ink">{data.user.course ? `${data.user.course} · ` : ""}{period(data)}</div>
        </div>
        <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-4">
          <div><div className="stat-label">Value at end</div><div className="stat-value">{tk(p.equity, 0)}</div></div>
          <div><div className="stat-label">Profit / loss</div><div className={`stat-value ${tone(p.profit)}`}>{tk(p.profit, 0)}</div><div className={`fig text-sm ${tone(p.returnPct)}`}>{pct(p.returnPct)}</div></div>
          <div><div className="stat-label">Time-weighted return</div><div className={`stat-value ${tone(p.metrics.twrPct)}`}>{pct(p.metrics.twrPct)}</div><div className="fig text-sm text-muted">DSEX {pct(p.metrics.dsexPct)}</div></div>
          <div><div className="stat-label">Trades</div><div className="stat-value">{tx.filter((t) => t.type === "Buy" || t.type === "Sell").length}</div><div className="fig text-sm text-muted">{p.holdings.filter((h: any) => h.qty > 0).length} holdings</div></div>
        </div>
        <div className="grid gap-2 px-3 pb-3 lg:grid-cols-2">
          <Chart ref={eq} option={opts.equity} height={260} />
          <Chart ref={vs} option={opts.vs} height={260} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="panel">
          <div className="panel-head"><h2>Summary</h2></div>
          <table className="tbl"><tbody>{summaryRows(data).map(([k, v]) => <tr key={k}><td className="l">{k}</td><td className="fig">{v.replace(/^(-?)Tk /, "$1৳")}</td></tr>)}</tbody></table>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Allocation at the end</h2></div>
          <div className="p-2"><Chart ref={al} option={opts.alloc} height={300} /></div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h2>Transactions and reasoning</h2><span className="hint">{tx.length} entries</span></div>
        <div className="scroll-thin overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Date</th><th>Type</th><th>Company</th><th>Shares</th><th>Price</th><th>Cash effect</th><th className="l">Reasoning</th></tr></thead>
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
      {p.closed.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h2>Closed trades</h2></div>
          <table className="tbl">
            <thead><tr><th>Date</th><th>Company</th><th>Shares</th><th>Avg cost</th><th>Sold at</th><th>Profit</th></tr></thead>
            <tbody>{p.closed.map((c: any) => <tr key={c.id}><td className="l fig">{fdate(c.date)}</td><td className="l fig font-bold">{c.symbol}</td><td className="fig">{n0(c.qty)}</td><td className="fig">{n2(c.avgCost)}</td><td className="fig">{n2(c.price)}</td><td className={`fig ${tone(c.pnl)}`}>{tk(c.pnl, 0)} ({pct(c.pnlPct)})</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
