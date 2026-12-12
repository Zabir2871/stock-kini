"use client";
// The charts a student can put in their report. Each one is built from the report data only, so what is
// previewed on the Reports page is exactly what goes into the PDF, Word and Excel files.
import { axis, cssVar, SERIES } from "@/components/Chart";
import { short } from "./shared/format";
import type { ReportData } from "./report-export";

export interface ChartDef {
  key: string;
  title: string;
  note: string;
  height?: number;
  build: (d: ReportData) => Record<string, unknown> | null;
}

const AMBER = "#e9a23b";
const NAVY = "#17324d";
const SLATE = "#5b6a72";
const up = () => cssVar("--up") || "#12805c";
const down = () => cssVar("--down") || "#c2412d";

function dailyIndex(d: ReportData) {
  const s: { date: string; twr: number; dsex: number | null }[] = d.portfolio.metrics?.series || [];
  return s.map((x) => ({ date: x.date, v: 1 + x.twr / 100, dsex: x.dsex }));
}

const pie = (data: { name: string; value: number }[]) => ({
  animation: false,
  tooltip: { trigger: "item", valueFormatter: (v: number) => `৳${short(v)}` },
  legend: { type: "scroll", orient: "vertical", right: 0, top: "middle" },
  color: SERIES,
  series: [{ type: "pie", radius: ["45%", "75%"], center: ["35%", "50%"], label: { show: false }, data: data.filter((x) => x.value > 0) }],
});

export const REPORT_CHARTS: ChartDef[] = [
  {
    key: "equity",
    title: "Value of the account over time",
    note: "Total value (cash + shares) against the money put in.",
    build: (d) => {
      const c = d.portfolio.curve || [];
      if (!c.length) return null;
      return {
        animation: false,
        tooltip: { trigger: "axis" },
        legend: { top: 0 },
        xAxis: axis({ type: "category", data: c.map((x: any) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", scale: true, axisLabel: { formatter: (v: number) => short(v) } }),
        series: [
          { name: "Total value", type: "line", showSymbol: false, data: c.map((x: any) => x.equity.toFixed(0)), lineStyle: { width: 2.4, color: AMBER }, itemStyle: { color: AMBER }, areaStyle: { color: "rgba(233,162,59,.15)" } },
          { name: "Money put in", type: "line", step: "end", showSymbol: false, data: c.map((x: any) => x.contributions.toFixed(0)), lineStyle: { type: "dashed", color: SLATE }, itemStyle: { color: SLATE } },
        ],
      };
    },
  },
  {
    key: "vsDsex",
    title: "Return compared with DSEX",
    note: "Your time-weighted return against the DSEX index over the same days.",
    build: (d) => {
      const s = d.portfolio.metrics?.series || [];
      if (!s.length) return null;
      return {
        animation: false,
        tooltip: { trigger: "axis" },
        legend: { top: 0 },
        xAxis: axis({ type: "category", data: s.map((x: any) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [
          { name: "Portfolio", type: "line", showSymbol: false, data: s.map((x: any) => x.twr.toFixed(2)), lineStyle: { width: 2.4, color: AMBER }, itemStyle: { color: AMBER } },
          { name: "DSEX", type: "line", showSymbol: false, data: s.map((x: any) => (x.dsex == null ? null : x.dsex.toFixed(2))), lineStyle: { color: NAVY }, itemStyle: { color: NAVY } },
        ],
      };
    },
  },
  {
    key: "allocation",
    title: "Allocation at the end",
    note: "How the final value is split between holdings and cash.",
    build: (d) => pie([...d.portfolio.holdings.filter((h: any) => h.qty > 0).map((h: any) => ({ name: h.symbol, value: Math.round(h.value) })), { name: "Cash", value: Math.round(Math.max(0, d.portfolio.cash)) }]),
  },
  {
    key: "industry",
    title: "Money by industry",
    note: "Value of the shares held at the end, grouped by DSE industry.",
    build: (d) => {
      const m = new Map<string, number>();
      for (const h of d.portfolio.holdings.filter((h: any) => h.qty > 0)) m.set(h.industry || "Other", (m.get(h.industry || "Other") || 0) + h.value);
      if (!m.size) return null;
      return pie([...m].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value: Math.round(value) })));
    },
  },
  {
    key: "profitByCompany",
    title: "Profit and loss by company",
    note: "Unrealised (still held), realised (sold) and dividends for every company traded.",
    height: 300,
    build: (d) => {
      const hs = (d.portfolio.holdings as any[]).filter((h) => h.qty > 0 || h.realized || h.dividends);
      if (!hs.length) return null;
      hs.sort((a, b) => b.unrealized + b.realized + (b.dividends || 0) - (a.unrealized + a.realized + (a.dividends || 0)));
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `৳${short(v)}` },
        legend: { top: 0 },
        grid: { left: 70, right: 16, top: 34, bottom: 50 },
        xAxis: axis({ type: "category", data: hs.map((h) => h.symbol), axisLabel: { rotate: hs.length > 8 ? 40 : 0 } }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => short(v) } }),
        series: [
          { name: "Unrealised", type: "bar", stack: "p", stackStrategy: "all", data: hs.map((h) => Math.round(h.qty > 0 ? h.unrealized : 0)), itemStyle: { color: AMBER } },
          { name: "Realised", type: "bar", stack: "p", stackStrategy: "all", data: hs.map((h) => Math.round(h.realized || 0)), itemStyle: { color: NAVY } },
          { name: "Dividends", type: "bar", stack: "p", stackStrategy: "all", data: hs.map((h) => Math.round(h.dividends || 0)), itemStyle: { color: up() } },
        ],
      };
    },
  },
  {
    key: "drawdown",
    title: "Fall from the previous high",
    note: "Drawdown: how far the portfolio (and DSEX) stood below its own best level on each day.",
    build: (d) => {
      const s = dailyIndex(d);
      if (s.length < 2) return null;
      let peak = 0,
        dpeak = 0;
      const dd = s.map((x) => ((peak = Math.max(peak, x.v)), ((x.v / peak - 1) * 100).toFixed(2)));
      const ddx = s.map((x) => (x.dsex == null ? null : ((dpeak = Math.max(dpeak, 1 + x.dsex / 100)), (((1 + x.dsex / 100) / dpeak - 1) * 100).toFixed(2))));
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `${v}%` },
        legend: { top: 0 },
        xAxis: axis({ type: "category", data: s.map((x) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", max: 0, axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [
          { name: "Portfolio", type: "line", showSymbol: false, data: dd, lineStyle: { color: down() }, itemStyle: { color: down() }, areaStyle: { color: "rgba(194,65,45,.15)" } },
          { name: "DSEX", type: "line", showSymbol: false, data: ddx, lineStyle: { color: NAVY, type: "dashed" }, itemStyle: { color: NAVY } },
        ],
      };
    },
  },
  {
    key: "daily",
    title: "Daily returns",
    note: "The portfolio's % change on each trading day (deposits and withdrawals removed).",
    build: (d) => {
      const s = dailyIndex(d);
      if (s.length < 2) return null;
      const r = s.slice(1).map((x, i) => +((x.v / s[i].v - 1) * 100).toFixed(2));
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `${v}%` },
        xAxis: axis({ type: "category", data: s.slice(1).map((x) => x.date) }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [{ name: "Daily return", type: "bar", data: r.map((v) => ({ value: v, itemStyle: { color: v >= 0 ? up() : down() } })) }],
      };
    },
  },
  {
    key: "monthly",
    title: "Monthly returns",
    note: "Portfolio and DSEX return in each calendar month.",
    build: (d) => {
      const s = dailyIndex(d);
      if (s.length < 2) return null;
      const months = new Map<string, { first: number; last: number; df: number | null; dl: number | null; prev: number; dprev: number | null }>();
      let prev = s[0].v,
        dprev: number | null = s[0].dsex == null ? null : 1 + s[0].dsex / 100;
      for (const x of s) {
        const k = x.date.slice(0, 7);
        const dv = x.dsex == null ? null : 1 + x.dsex / 100;
        if (!months.has(k)) months.set(k, { first: prev, last: x.v, df: dprev, dl: dv, prev, dprev });
        const m = months.get(k)!;
        m.last = x.v;
        if (dv != null) m.dl = dv;
        prev = x.v;
        if (dv != null) dprev = dv;
      }
      const keys = [...months.keys()];
      const fmt = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `${v}%` },
        legend: { top: 0 },
        xAxis: axis({ type: "category", data: keys.map(fmt) }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [
          { name: "Portfolio", type: "bar", data: keys.map((k) => { const m = months.get(k)!; return +((m.last / m.first - 1) * 100).toFixed(2); }), itemStyle: { color: AMBER } },
          { name: "DSEX", type: "bar", data: keys.map((k) => { const m = months.get(k)!; return m.df && m.dl ? +((m.dl / m.df - 1) * 100).toFixed(2) : null; }), itemStyle: { color: NAVY } },
        ],
      };
    },
  },
  {
    key: "cashInvested",
    title: "Cash and shares over time",
    note: "How much of the account was invested in shares and how much was held as cash.",
    build: (d) => {
      const c = d.portfolio.curve || [];
      if (!c.length) return null;
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `৳${short(v)}` },
        legend: { top: 0 },
        xAxis: axis({ type: "category", data: c.map((x: any) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => short(v) } }),
        series: [
          { name: "Shares", type: "line", stack: "v", showSymbol: false, data: c.map((x: any) => Math.round(x.invested)), lineStyle: { width: 0 }, areaStyle: { color: AMBER, opacity: 0.75 }, itemStyle: { color: AMBER } },
          { name: "Cash", type: "line", stack: "v", showSymbol: false, data: c.map((x: any) => Math.round(Math.max(0, x.cash))), lineStyle: { width: 0 }, areaStyle: { color: SLATE, opacity: 0.45 }, itemStyle: { color: SLATE } },
        ],
      };
    },
  },
  {
    key: "activity",
    title: "Trading activity by month",
    note: "Taka value bought and sold in each month.",
    build: (d) => {
      const m = new Map<string, { buy: number; sell: number }>();
      for (const l of d.ledger) {
        if (l.kind !== "buy" && l.kind !== "sell") continue;
        const k = String(l.trade_date).slice(0, 7);
        const o = m.get(k) || { buy: 0, sell: 0 };
        o[l.kind as "buy" | "sell"] += Math.abs(Number(l.gross ?? l.qty * l.price) || 0);
        m.set(k, o);
      }
      if (!m.size) return null;
      const keys = [...m.keys()].sort();
      const fmt = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `৳${short(v)}` },
        legend: { top: 0 },
        xAxis: axis({ type: "category", data: keys.map(fmt) }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => short(v) } }),
        series: [
          { name: "Bought", type: "bar", data: keys.map((k) => Math.round(m.get(k)!.buy)), itemStyle: { color: up() } },
          { name: "Sold", type: "bar", data: keys.map((k) => Math.round(m.get(k)!.sell)), itemStyle: { color: down() } },
        ],
      };
    },
  },
  {
    key: "dividends",
    title: "Dividends received",
    note: "Cash dividends credited by record date, per company.",
    build: (d) => {
      const m = new Map<string, number>();
      for (const l of d.ledger) if (l.kind === "dividend" && l.symbol) m.set(l.symbol, (m.get(l.symbol) || 0) + Number(l.cash || 0));
      if (!m.size) return null;
      const rows = [...m].sort((a, b) => b[1] - a[1]);
      return {
        animation: false,
        tooltip: { trigger: "axis", valueFormatter: (v: number) => `৳${v}` },
        xAxis: axis({ type: "category", data: rows.map((r) => r[0]) }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => short(v) } }),
        series: [{ name: "Dividends", type: "bar", data: rows.map((r) => +r[1].toFixed(2)), itemStyle: { color: up() }, barMaxWidth: 48 }],
      };
    },
  },
];

/** Price of one company over the period with the student's buys and sells marked on it. */
export function tradesChart(symbol: string, rows: { d: string; c: number }[], d: ReportData) {
  const trades = d.ledger.filter((l) => l.symbol === symbol && (l.kind === "buy" || l.kind === "sell"));
  const dates = rows.map((r) => r.d);
  const at = (date: string) => {
    const i = dates.findIndex((x) => x >= String(date).slice(0, 10));
    return i < 0 ? dates.length - 1 : i;
  };
  const mark = (kind: string, color: string) => ({
    name: kind === "buy" ? "Bought" : "Sold",
    type: "scatter",
    symbol: kind === "buy" ? "triangle" : "pin",
    symbolSize: kind === "buy" ? 13 : 20,
    symbolRotate: 0,
    itemStyle: { color },
    data: trades.filter((t) => t.kind === kind).map((t) => [at(t.trade_date), Number(t.price), Number(t.qty)]),
    tooltip: { formatter: (p: any) => `${p.seriesName} ${p.value[2]} at ৳${p.value[1]}<br>${dates[p.value[0]]}` },
  });
  return {
    animation: false,
    tooltip: { trigger: "axis" },
    legend: { top: 0 },
    xAxis: axis({ type: "category", data: dates, boundaryGap: false }),
    yAxis: axis({ type: "value", scale: true }),
    series: [
      { name: `${symbol} close`, type: "line", showSymbol: false, data: rows.map((r) => r.c), lineStyle: { color: NAVY, width: 1.8 }, itemStyle: { color: NAVY } },
      mark("buy", up()),
      mark("sell", down()),
    ],
  };
}

export const REPORT_SECTIONS: { key: string; label: string }[] = [
  { key: "summary", label: "Summary table" },
  { key: "holdings", label: "Holdings at the end" },
  { key: "transactions", label: "Every transaction with reasoning" },
  { key: "closed", label: "Closed trades" },
  { key: "notes", label: "Research notes" },
  { key: "forecasts", label: "Saved forecasts" },
  { key: "rules", label: "Trading rules applied" },
];
