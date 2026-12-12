"use client";
import { useMemo } from "react";
import { Chart, axis, cssVar } from "../Chart";
import { stdev, drawdown, beta } from "@/lib/shared/indicators";
import { pct, n2, n0 } from "@/lib/shared/format";
import type { Bar } from "./PriceChart";
import { SectionTitle, T } from "../Tip";

export function Analytics({ bars, dsex }: { bars: Bar[]; dsex: { d: string; dsex: number }[] }) {
  const a = useMemo(() => {
    if (bars.length < 30) return null;
    const last = bars.slice(-500);
    const rets: { d: string; r: number }[] = [];
    for (let i = 1; i < last.length; i++) rets.push({ d: last[i].d, r: (last[i].c / last[i - 1].c - 1) * 100 });
    const rs = rets.map((x) => x.r);
    const mean = rs.reduce((p, q) => p + q, 0) / rs.length;
    const sd = stdev(rs);
    const skew = rs.reduce((p, q) => p + ((q - mean) / (sd || 1)) ** 3, 0) / rs.length;
    const dm = new Map(dsex.map((x) => [x.d, x.dsex]));
    const paired: [number, number][] = [];
    for (let i = 1; i < last.length; i++) {
      const m0 = dm.get(last[i - 1].d), m1 = dm.get(last[i].d);
      if (m0 && m1) paired.push([last[i].c / last[i - 1].c - 1, m1 / m0 - 1]);
    }
    const b = beta(paired.map((p) => p[0]), paired.map((p) => p[1]));
    const dd = drawdown(last.map((x) => x.c));
    const days = (Date.parse(last[last.length - 1].d) - Date.parse(last[0].d)) / 86400000;
    const cagr = days > 60 ? ((last[last.length - 1].c / last[0].c) ** (365 / days) - 1) * 100 : null;
    const rf = 10 / 245;
    const sharpe = sd ? ((mean - rf) / sd) * Math.sqrt(245) : null;

    // histogram
    const lo = Math.floor(Math.min(...rs)), hi = Math.ceil(Math.max(...rs));
    const step = Math.max(0.5, (hi - lo) / 24);
    const bins: { x: number; n: number }[] = [];
    for (let x = lo; x < hi; x += step) bins.push({ x, n: 0 });
    rs.forEach((r) => {
      const i = Math.min(bins.length - 1, Math.floor((r - lo) / step));
      if (bins[i]) bins[i].n++;
    });

    // rolling 20-day volatility (annualised)
    const vol: { d: string; v: number }[] = [];
    for (let i = 20; i < rs.length; i++) vol.push({ d: rets[i].d, v: stdev(rs.slice(i - 20, i)) * Math.sqrt(245) });

    // relative strength vs DSEX (stock / index, rebased to 100)
    const rel: { d: string; v: number }[] = [];
    let base: number | null = null;
    for (const x of last) {
      const m = dm.get(x.d);
      if (!m) continue;
      const ratio = x.c / m;
      if (base == null) base = ratio;
      rel.push({ d: x.d, v: (ratio / base) * 100 });
    }

    // weekday pattern
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu"];
    const byWd = wd.map(() => [] as number[]);
    rets.forEach((x) => {
      const k = new Date(x.d + "T00:00:00Z").getUTCDay();
      if (k <= 4) byWd[k].push(x.r);
    });

    return {
      stats: [
        ["Average daily move", pct(mean, 3)],
        ["Daily volatility", pct(sd, 2, false)],
        ["Annual volatility", pct(sd * Math.sqrt(245), 1, false)],
        ["Growth per year (CAGR)", cagr == null ? "—" : pct(cagr, 1)],
        ["Sharpe ratio (rf 10%)", sharpe == null ? "—" : n2(sharpe)],
        ["Beta vs DSEX", b == null ? "—" : n2(b)],
        ["Worst fall from a peak", pct(Math.min(...dd), 1)],
        ["Best day", pct(Math.max(...rs))],
        ["Worst day", pct(Math.min(...rs))],
        ["Up days", `${rs.filter((r) => r > 0).length} of ${rs.length}`],
        ["Skew", n2(skew)],
        ["Avg shares per day (20)", n0(last.slice(-20).reduce((p, q) => p + (q.v || 0), 0) / 20)],
      ],
      hist: {
        tooltip: { trigger: "axis" },
        legend: false,
        xAxis: axis({ type: "category", data: bins.map((b) => b.x.toFixed(1)), name: "% move", nameLocation: "middle", nameGap: 24 }),
        yAxis: axis({ type: "value" }),
        series: [{ type: "bar", data: bins.map((b) => ({ value: b.n, itemStyle: { color: b.x + step / 2 >= 0 ? cssVar("--up") : cssVar("--down"), borderRadius: [2, 2, 0, 0] } })) }],
      },
      dd: {
        tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v, 1) },
        legend: false,
        xAxis: axis({ type: "category", data: last.map((x) => x.d), boundaryGap: false }),
        yAxis: axis({ type: "value", max: 0, axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [{ type: "line", showSymbol: false, data: dd.map((v) => v.toFixed(2)), lineStyle: { color: cssVar("--down"), width: 1.5 }, areaStyle: { color: cssVar("--down") + "33" } }],
      },
      vol: {
        tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v, 1, false) },
        legend: false,
        xAxis: axis({ type: "category", data: vol.map((x) => x.d), boundaryGap: false }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [{ type: "line", showSymbol: false, data: vol.map((x) => x.v.toFixed(2)), lineStyle: { color: "#7a5bb5", width: 1.5 } }],
      },
      rel: rel.length
        ? {
            tooltip: { trigger: "axis", valueFormatter: (v: number) => n2(v) },
            legend: false,
            xAxis: axis({ type: "category", data: rel.map((x) => x.d), boundaryGap: false }),
            yAxis: axis({ type: "value", scale: true }),
            series: [{ type: "line", showSymbol: false, data: rel.map((x) => x.v.toFixed(2)), lineStyle: { color: cssVar("--accent"), width: 1.8 }, markLine: { silent: true, symbol: "none", data: [{ yAxis: 100 }], lineStyle: { color: cssVar("--muted"), type: "dashed" }, label: { show: false } } }],
          }
        : null,
      wd: {
        tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v, 3) },
        legend: false,
        xAxis: axis({ type: "category", data: wd }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [{ type: "bar", data: byWd.map((a2) => { const m = a2.length ? a2.reduce((p, q) => p + q, 0) / a2.length : 0; return { value: m.toFixed(3), itemStyle: { color: m >= 0 ? cssVar("--up") : cssVar("--down"), borderRadius: 3 } }; }) }],
      },
    };
  }, [bars, dsex]);

  if (!a) return <p className="p-4 text-muted">At least 30 stored sessions are needed for these statistics.</p>;
  const Box = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
    <section className="panel">
      <div className="panel-head"><SectionTitle>{title}</SectionTitle>{hint && <span className="hint">{hint}</span>}</div>
      <div className="p-2">{children}</div>
    </section>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="panel lg:col-span-2">
        <div className="panel-head"><SectionTitle>Risk and return, last two years</SectionTitle></div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
          {a.stats.map(([k, v]) => (
            <div key={k}>
              <dt className="stat-label"><T>{k}</T></dt>
              <dd className="fig text-lg font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <Box title="Daily moves" hint="how often each size of move happened"><Chart option={a.hist} height={260} /></Box>
      <Box title="Fall from previous peak" hint="drawdown"><Chart option={a.dd} height={260} /></Box>
      <Box title="Volatility, 20-day rolling" hint="annualised"><Chart option={a.vol} height={260} /></Box>
      {a.rel && <Box title="Strength against DSEX" hint="above 100 = beating the market"><Chart option={a.rel} height={260} /></Box>}
      <Box title="Average move by weekday"><Chart option={a.wd} height={240} /></Box>
    </div>
  );
}
