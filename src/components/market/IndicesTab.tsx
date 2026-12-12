"use client";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/client";
import { Chart, axis, cssVar } from "../Chart";
import { Seg, Empty, Skeleton } from "../ui";
import { n2, pct, mn, n0, date as fdate, tone } from "@/lib/shared/format";
import { SectionTitle, T } from "../Tip";

const RANGES = { "1M": 31, "3M": 92, "6M": 183, "1Y": 366, "3Y": 1096, All: 99999 } as const;
type Range = keyof typeof RANGES;
type Code = "dsex" | "dses" | "ds30" | "dgen";

export function IndicesTab() {
  const { data, isLoading } = useApi<{ history: any[]; intraday: { code: string; ts: string; price: number }[] }>("/api/market/indices");
  const [code, setCode] = useState<Code>("dsex");
  const [range, setRange] = useState<Range>("1Y");
  const [kind, setKind] = useState<"area" | "line">("area");

  const hist = useMemo(() => {
    const h = (data?.history || []).filter((r) => r[code] > 0);
    const cut = new Date(Date.now() - RANGES[range] * 86400000).toISOString().slice(0, 10);
    return h.filter((r) => r.date >= cut);
  }, [data, code, range]);

  const main = useMemo(() => {
    if (!hist.length) return null;
    const up = cssVar("--up"), down = cssVar("--down"), accent = cssVar("--accent");
    const first = hist[0][code], last = hist[hist.length - 1][code];
    const col = last >= first ? up : down;
    return {
      tooltip: { trigger: "axis" },
      legend: false,
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      grid: [
        { left: 8, right: 12, top: 12, height: "64%", containLabel: true },
        { left: 8, right: 12, top: "76%", bottom: 8, containLabel: true },
      ],
      xAxis: [
        axis({ type: "category", data: hist.map((r) => r.date), boundaryGap: false, axisLabel: { show: false } }),
        axis({ type: "category", data: hist.map((r) => r.date), gridIndex: 1, boundaryGap: true }),
      ],
      yAxis: [axis({ scale: true, type: "value" }), axis({ type: "value", gridIndex: 1, splitNumber: 2, axisLabel: { formatter: (v: number) => mn(v) } })],
      dataZoom: [{ type: "inside", xAxisIndex: [0, 1] }],
      series: [
        {
          name: code.toUpperCase(),
          type: "line",
          data: hist.map((r) => r[code]),
          showSymbol: false,
          lineStyle: { width: 2, color: col },
          itemStyle: { color: col },
          areaStyle: kind === "area" ? { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: col + "55" }, { offset: 1, color: col + "00" }] } } : undefined,
          markLine: { silent: true, symbol: "none", lineStyle: { color: accent, type: "dashed" }, data: [{ yAxis: first, label: { formatter: `Start ${n2(first)}`, color: cssVar("--muted") } }] },
        },
        { name: "Turnover", type: "bar", xAxisIndex: 1, yAxisIndex: 1, data: hist.map((r) => r.value_mn), itemStyle: { color: cssVar("--line-strong") } },
      ],
    };
  }, [hist, code, kind]);

  const compare = useMemo(() => {
    if (!hist.length) return null;
    const keys: Code[] = ["dsex", "dses", "ds30"];
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v) },
      xAxis: axis({ type: "category", data: hist.map((r) => r.date), boundaryGap: false }),
      yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
      series: keys.map((k) => {
        const base = hist.find((r) => r[k] > 0)?.[k];
        return { name: k.toUpperCase(), type: "line", showSymbol: false, data: hist.map((r) => (r[k] && base ? ((r[k] / base - 1) * 100).toFixed(2) : null)) };
      }),
    };
  }, [hist]);

  const intraday = useMemo(() => {
    const ticks = (data?.intraday || []).filter((t) => t.code === code.toUpperCase());
    if (ticks.length < 2) return null;
    return {
      tooltip: { trigger: "axis" },
      legend: false,
      xAxis: axis({ type: "time" }),
      yAxis: axis({ type: "value", scale: true }),
      series: [{ type: "line", showSymbol: false, data: ticks.map((t) => [t.ts, t.price]), lineStyle: { width: 2, color: cssVar("--accent") }, itemStyle: { color: cssVar("--accent") } }],
    };
  }, [data, code]);

  // Monthly returns as a calendar heatmap: rows are years, columns months.
  const heat = useMemo(() => {
    const all = (data?.history || []).filter((r) => r[code] > 0);
    if (all.length < 40) return null;
    const lastByMonth = new Map<string, number>();
    for (const r of all) lastByMonth.set(r.date.slice(0, 7), r[code]);
    const months = [...lastByMonth.keys()].sort();
    const cells: [number, number, number][] = [];
    const years = [...new Set(months.map((m) => m.slice(0, 4)))];
    for (let i = 1; i < months.length; i++) {
      const r = (lastByMonth.get(months[i])! / lastByMonth.get(months[i - 1])! - 1) * 100;
      cells.push([Number(months[i].slice(5)) - 1, years.indexOf(months[i].slice(0, 4)), Number(r.toFixed(2))]);
    }
    const max = Math.max(3, ...cells.map((c) => Math.abs(c[2])));
    return {
      tooltip: { formatter: (p: any) => `${years[p.value[1]]}-${String(p.value[0] + 1).padStart(2, "0")}: ${pct(p.value[2])}` },
      legend: false,
      grid: { left: 8, right: 12, top: 8, bottom: 40, containLabel: true },
      xAxis: axis({ type: "category", data: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], splitArea: { show: false } }),
      yAxis: axis({ type: "category", data: years }),
      visualMap: { min: -max, max, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, inRange: { color: [cssVar("--down"), cssVar("--surface-2"), cssVar("--up")] }, textStyle: { color: cssVar("--muted") } },
      series: [{ type: "heatmap", data: cells, label: { show: true, formatter: (p: any) => p.value[2].toFixed(1), fontSize: 11, color: cssVar("--ink") } }],
    };
  }, [data, code]);

  if (isLoading) return <Skeleton h={480} />;
  if (!data?.history.length) return <div className="panel"><Empty icon="line" title="No index history stored yet">Index values are saved every trading day after the close. The superuser can load past sessions from the data loader.</Empty></div>;

  const last = hist[hist.length - 1], first = hist[0];
  const chg = last && first ? (last[code] / first[code] - 1) * 100 : null;
  const hi = Math.max(...hist.map((r) => r[code])), lo = Math.min(...hist.map((r) => r[code]));

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section className="panel xl:col-span-2">
        <div className="panel-head flex-wrap">
          <Seg<Code> label="Index" value={code} onChange={setCode} options={[{ v: "dsex", label: "DSEX" }, { v: "dses", label: "DSES" }, { v: "ds30", label: "DS30" }, { v: "dgen", label: "DGEN" }]} />
          <div className="flex flex-wrap gap-2">
            <Seg<Range> label="Range" value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ v: r, label: r }))} />
            <Seg<"area" | "line"> label="Chart type" value={kind} onChange={setKind} options={[{ v: "area", label: "Area" }, { v: "line", label: "Line" }]} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-b border-line px-4 py-3 sm:grid-cols-4">
          <div><div className="stat-label"><T>Last close</T></div><div className="stat-value">{n2(last?.[code])}</div></div>
          <div><div className="stat-label"><T>Change over {range}</T></div><div className={`stat-value ${tone(chg)}`}>{pct(chg)}</div></div>
          <div><div className="stat-label"><T>Range high</T></div><div className="stat-value">{n2(hi)}</div></div>
          <div><div className="stat-label"><T>Range low</T></div><div className="stat-value">{n2(lo)}</div></div>
        </div>
        <div className="p-2">{main && <Chart option={main} height={420} />}</div>
      </section>

      <section className="panel">
        <div className="panel-head"><SectionTitle>DSEX, DSES and DS30 compared</SectionTitle><span className="hint">% change from the start of the range</span></div>
        <div className="p-2">{compare && <Chart option={compare} height={300} />}</div>
      </section>

      <section className="panel">
        <div className="panel-head"><SectionTitle>Today, minute by minute</SectionTitle></div>
        <div className="p-2">
          {intraday ? <Chart option={intraday} height={300} /> : <Empty icon="clock" title="No intraday ticks">They are recorded while the market is open and someone has Stock Kini open.</Empty>}
        </div>
      </section>

      <section className="panel xl:col-span-2">
        <div className="panel-head"><SectionTitle>Monthly returns of {code.toUpperCase()}</SectionTitle></div>
        <div className="p-2">{heat ? <Chart option={heat} height={Math.max(180, 60 + 34 * new Set((data?.history || []).map((r) => r.date.slice(0, 4))).size)} /> : <Empty title="Needs at least two months of history" />}</div>
      </section>

      <section className="panel xl:col-span-2">
        <div className="panel-head"><SectionTitle>Recent sessions</SectionTitle></div>
        <div className="scroll-thin max-h-[420px] overflow-auto">
          <table className="tbl">
            <thead>
              <tr><th><T>Date</T></th><th><T>DSEX</T></th><th><T>DSES</T></th><th><T>DS30</T></th><th><T>Trades</T></th><th><T>Volume</T></th><th><T>Turnover</T></th><th><T>Market cap</T></th></tr>
            </thead>
            <tbody>
              {[...(data?.history || [])].reverse().slice(0, 60).map((r, i, arr) => {
                const p = arr[i + 1];
                const c = (k: Code) => (p?.[k] ? (r[k] / p[k] - 1) * 100 : null);
                return (
                  <tr key={r.date}>
                    <td className="l fig">{fdate(r.date)}</td>
                    {(["dsex", "dses", "ds30"] as Code[]).map((k) => (
                      <td key={k} className="fig">{n2(r[k])} <span className={`text-xs ${tone(c(k))}`}>{pct(c(k))}</span></td>
                    ))}
                    <td className="fig">{n0(r.trades)}</td>
                    <td className="fig">{n0(r.volume)}</td>
                    <td className="fig">{mn(r.value_mn)}</td>
                    <td className="fig">{mn(r.market_cap_mn)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
