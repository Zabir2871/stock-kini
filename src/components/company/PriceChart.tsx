"use client";
import { forwardRef, useMemo, useState } from "react";
import { Chart, axis, cssVar, type ChartHandle } from "../Chart";
import { Seg } from "../ui";
import { Icon } from "../Icon";
import { sma, ema, bollinger, rsi, macd, obv, atr, linearTrend, supportResistance } from "@/lib/shared/indicators";
import { n2, n0 } from "@/lib/shared/format";

export interface Bar {
  d: string;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number;
  y: number | null;
  v: number | null;
}

export const RANGES = { "1M": 22, "3M": 66, "6M": 130, "1Y": 250, "3Y": 750, All: 1e9 } as const;
export type Range = keyof typeof RANGES;
type Kind = "candle" | "heikin" | "line" | "area";
type Lower = "volume" | "rsi" | "macd" | "obv" | "atr";
const OVERLAYS = ["SMA 20", "SMA 50", "SMA 200", "EMA 20", "Bollinger", "Trend line", "Support/resistance", "vs DSEX"] as const;
type Overlay = (typeof OVERLAYS)[number];

export interface ChartSettings {
  kind: Kind;
  range: string;
  lower: Lower;
  overlays: Overlay[];
}

/** First index whose date is on or after `d`. */
export function indexFrom(bars: { d: string }[], d: string | null | undefined) {
  if (!d) return 0;
  const i = bars.findIndex((b) => b.d >= d);
  return i < 0 ? bars.length - 1 : i;
}
/** Last index whose date is on or before `d`. */
export function indexTo(bars: { d: string }[], d: string | null | undefined) {
  if (!d) return bars.length - 1;
  for (let i = bars.length - 1; i >= 0; i--) if (bars[i].d <= d) return i;
  return -1;
}

export interface ChartPick {
  date: string;
  close: number;
  x: number;
  y: number;
}

export const PriceChart = forwardRef<
  ChartHandle,
  {
    bars: Bar[];
    dsex: { d: string; dsex: number }[];
    from?: string | null;
    to?: string | null;
    markDate?: string | null;
    marks?: { date: string; label: string; color?: string }[];
    trades?: { date: string; side: "buy" | "sell"; price: number; qty: number }[];
    onSettings?: (s: ChartSettings) => void;
    onPick?: (p: ChartPick) => void;
  }
>(
  function PriceChart({ bars: allBars, dsex, from, to, markDate, marks = [], trades = [], onSettings, onPick }, ref) {
    const [kind, setKind] = useState<Kind>("candle");
    const range = `${from || "start"} to ${to || "latest"}`;
    const [lower, setLower] = useState<Lower>("volume");
    const [overlays, setOverlays] = useState<Overlay[]>(["SMA 20", "SMA 50"]);

    const update = (p: Partial<ChartSettings>) => {
      const s = { kind, range, lower, overlays, ...p };
      onSettings?.(s);
    };

    // History up to the chosen end date; indicators use all of it, the chart shows from the chosen start date.
    const bars = useMemo(() => allBars.slice(0, indexTo(allBars, to) + 1), [allBars, to]);
    const startIdx = Math.min(indexFrom(bars, from), Math.max(0, bars.length - 2));

    const option = useMemo(() => {
      if (!bars.length) return null;
      const up = cssVar("--up"), down = cssVar("--down"), accent = cssVar("--accent"), muted = cssVar("--muted");
      // Indicators are computed on the full history, then cut to the visible range so early values are right.
      const closes = bars.map((b) => b.c);
      const highs = bars.map((b) => b.h ?? b.c), lows = bars.map((b) => b.l ?? b.c), opens = bars.map((b, i) => b.o ?? (i ? bars[i - 1].c : b.c));
      const vols = bars.map((b) => b.v || 0);
      const s = startIdx;
      const cut = <T,>(a: T[]) => a.slice(s);
      const dates = cut(bars.map((b) => b.d));
      const series: any[] = [];

      let o = opens, c = closes, h = highs, l = lows;
      if (kind === "heikin") {
        const ho: number[] = [], hc: number[] = [];
        for (let i = 0; i < closes.length; i++) {
          hc.push((opens[i] + highs[i] + lows[i] + closes[i]) / 4);
          ho.push(i === 0 ? (opens[0] + closes[0]) / 2 : (ho[i - 1] + hc[i - 1]) / 2);
        }
        o = ho;
        c = hc;
        h = highs.map((x, i) => Math.max(x, ho[i], hc[i]));
        l = lows.map((x, i) => Math.min(x, ho[i], hc[i]));
      }

      if (kind === "candle" || kind === "heikin") {
        series.push({
          name: kind === "heikin" ? "Heikin-Ashi" : "Price",
          type: "candlestick",
          data: cut(c.map((_, i) => [o[i], c[i], l[i], h[i]])),
          itemStyle: { color: up, color0: down, borderColor: up, borderColor0: down },
          barMaxWidth: 12,
        });
      } else {
        series.push({
          name: "Close",
          type: "line",
          data: cut(closes),
          showSymbol: false,
          lineStyle: { width: 2, color: cssVar("--ink") },
          itemStyle: { color: cssVar("--ink") },
          areaStyle: kind === "area" ? { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: "rgba(47,111,176,.28)" }, { offset: 1, color: "rgba(47,111,176,0)" }] } } : undefined,
        });
      }
      const line = (name: string, data: (number | null)[], color: string, dash = false) =>
        series.push({ name, type: "line", data: cut(data).map((v) => (v == null ? null : Number(v.toFixed(2)))), showSymbol: false, lineStyle: { width: 1.4, color, type: dash ? "dashed" : "solid" }, itemStyle: { color } });
      if (overlays.includes("SMA 20")) line("SMA 20", sma(closes, 20), "#2f6fb0");
      if (overlays.includes("SMA 50")) line("SMA 50", sma(closes, 50), "#e9a23b");
      if (overlays.includes("SMA 200")) line("SMA 200", sma(closes, 200), "#7a5bb5");
      if (overlays.includes("EMA 20")) line("EMA 20", ema(closes, 20), "#2a9d8f", true);
      if (overlays.includes("Bollinger")) {
        const b = bollinger(closes);
        line("BB upper", b.upper, muted, true);
        line("BB lower", b.lower, muted, true);
      }
      if (overlays.includes("Trend line")) {
        const t = linearTrend(cut(closes));
        line(`Trend (R² ${t.r2.toFixed(2)})`, [...new Array(s).fill(null), ...dates.map((_, i) => t.intercept + t.slope * i)], "#c86b98");
      }
      const markLines: any[] = [];
      if (overlays.includes("Support/resistance")) {
        const sr = supportResistance(highs, lows, Math.min(120, bars.length - s));
        sr.resistance.forEach((v) => markLines.push({ yAxis: v, lineStyle: { color: down, type: "dotted" }, label: { formatter: `R ${n2(v)}`, color: down } }));
        sr.support.forEach((v) => markLines.push({ yAxis: v, lineStyle: { color: up, type: "dotted" }, label: { formatter: `S ${n2(v)}`, color: up } }));
      }
      if (markLines.length) series[0].markLine = { silent: true, symbol: "none", data: markLines };
      if (markDate && dates.includes(markDate)) {
        series[0].markLine = { ...(series[0].markLine || { silent: true, symbol: "none", data: [] }) };
        series[0].markLine.data = [...(series[0].markLine.data || []), { xAxis: markDate, lineStyle: { color: accent, width: 2 }, label: { formatter: "Selected day", color: accent } }];
      }
      const extra = marks.filter((m) => dates.includes(m.date));
      if (extra.length) {
        series[0].markLine = { ...(series[0].markLine || { silent: true, symbol: "none", data: [] }) };
        series[0].markLine.data = [...(series[0].markLine.data || []), ...extra.map((m) => ({ xAxis: m.date, lineStyle: { color: m.color || accent, width: 1.5, type: "dashed" }, label: { formatter: m.label, color: m.color || accent } }))];
      }
      // Your own trades on the chart
      const tr = trades.filter((t) => dates.includes(t.date));
      if (tr.length) {
        series.push({
          name: "Your trades",
          type: "scatter",
          data: tr.map((t) => ({ value: [t.date, t.price], symbol: t.side === "buy" ? "triangle" : "pin", symbolRotate: t.side === "buy" ? 0 : 180, itemStyle: { color: t.side === "buy" ? up : down, borderColor: cssVar("--surface"), borderWidth: 1 }, qty: t.qty, side: t.side })),
          symbolSize: 14,
          z: 10,
          tooltip: { formatter: (p: any) => `${p.data.side === "buy" ? "Bought" : "Sold"} ${n0(p.data.qty)} @ ৳${n2(p.value[1])}` },
        });
      }

      let yAxis2: any = { scale: true };
      if (overlays.includes("vs DSEX") && dsex.length) {
        const m = new Map(dsex.map((x) => [x.d, x.dsex]));
        const base = m.get(dates.find((d) => m.has(d)) || "") || null;
        const firstClose = cut(closes)[0];
        if (base) {
          series.push({
            name: "DSEX (rebased)",
            type: "line",
            data: dates.map((d) => (m.get(d) ? Number(((m.get(d)! / base) * firstClose).toFixed(2)) : null)),
            showSymbol: false,
            connectNulls: true,
            lineStyle: { width: 1.4, color: accent },
            itemStyle: { color: accent },
          });
        }
      }

      // Lower pane
      let lowerSeries: any[] = [];
      let lowerAxis: any = { scale: true, splitNumber: 2 };
      if (lower === "volume") {
        lowerSeries = [{ name: "Volume", type: "bar", xAxisIndex: 1, yAxisIndex: 1, data: cut(vols).map((v, i) => ({ value: v, itemStyle: { color: (c[s + i] >= o[s + i] ? up : down) + "99" } })) }];
        lowerAxis = { splitNumber: 2, axisLabel: { formatter: (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v) } };
      } else if (lower === "rsi") {
        lowerSeries = [{ name: "RSI 14", type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, data: cut(rsi(closes)).map((v) => v && Number(v.toFixed(1))), lineStyle: { color: "#7a5bb5" }, itemStyle: { color: "#7a5bb5" }, markLine: { silent: true, symbol: "none", data: [{ yAxis: 70 }, { yAxis: 30 }], lineStyle: { color: muted, type: "dashed" }, label: { show: false } } }];
        lowerAxis = { min: 0, max: 100, splitNumber: 2 };
      } else if (lower === "macd") {
        const m = macd(closes);
        lowerSeries = [
          { name: "MACD hist", type: "bar", xAxisIndex: 1, yAxisIndex: 1, data: cut(m.hist).map((v) => ({ value: v && Number(v.toFixed(3)), itemStyle: { color: (v || 0) >= 0 ? up : down } })) },
          { name: "MACD", type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, data: cut(m.line).map((v) => v && Number(v.toFixed(3))), lineStyle: { color: "#2f6fb0" }, itemStyle: { color: "#2f6fb0" } },
          { name: "Signal", type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, data: cut(m.signal).map((v) => v && Number(v.toFixed(3))), lineStyle: { color: accent }, itemStyle: { color: accent } },
        ];
      } else if (lower === "obv") {
        lowerSeries = [{ name: "On-balance volume", type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, data: cut(obv(closes, vols)), lineStyle: { color: "#2a9d8f" }, itemStyle: { color: "#2a9d8f" } }];
      } else if (lower === "atr") {
        lowerSeries = [{ name: "ATR 14", type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, data: cut(atr(highs, lows, closes)).map((v) => v && Number(v.toFixed(2))), lineStyle: { color: "#b5523b" }, itemStyle: { color: "#b5523b" } }];
      }

      return {
        tooltip: { trigger: "axis", axisPointer: { type: "cross", lineStyle: { color: muted } } },
        legend: { type: "scroll", top: 0, data: series.map((x) => x.name).filter((x) => x !== "Price" && x !== "Close" && x !== "Heikin-Ashi" && x !== "Your trades") },
        axisPointer: { link: [{ xAxisIndex: "all" }] },
        grid: [
          { left: 8, right: 56, top: 30, height: "62%", containLabel: false },
          { left: 8, right: 56, top: "77%", bottom: 22, containLabel: false },
        ],
        xAxis: [
          axis({ type: "category", data: dates, boundaryGap: kind === "candle" || kind === "heikin", axisLabel: { show: false } }),
          axis({ type: "category", data: dates, gridIndex: 1, boundaryGap: kind === "candle" || kind === "heikin" }),
        ],
        yAxis: [axis({ ...yAxis2, position: "right" }), axis({ ...lowerAxis, gridIndex: 1, position: "right" })],
        dataZoom: [{ type: "inside", xAxisIndex: [0, 1], start: 0, end: 100 }],
        series: [...series, ...lowerSeries],
      };
    }, [bars, dsex, kind, startIdx, lower, overlays, markDate, trades, marks]);

    return (
      <div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <Seg<Kind>
            label="Chart type"
            value={kind}
            onChange={(v) => {
              setKind(v);
              update({ kind: v });
            }}
            options={[
              { v: "candle", label: <><Icon name="candle" size={15} />Candles</> },
              { v: "heikin", label: "Heikin-Ashi" },
              { v: "line", label: <><Icon name="line" size={15} />Line</> },
              { v: "area", label: <><Icon name="area" size={15} />Area</> },
            ]}
          />
          <details className="relative">
            <summary className="btn btn-sm cursor-pointer list-none"><Icon name="layers" size={15} />Overlays ({overlays.length})</summary>
            <div className="panel absolute z-20 mt-1 flex w-56 flex-col gap-1 p-2" style={{ boxShadow: "0 10px 30px rgba(0,0,0,.15)" }}>
              {OVERLAYS.map((o) => (
                <label key={o} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="accent-[var(--accent)]"
                    checked={overlays.includes(o)}
                    onChange={(e) => {
                      const next = e.target.checked ? [...overlays, o] : overlays.filter((x) => x !== o);
                      setOverlays(next);
                      update({ overlays: next });
                    }}
                  />
                  {o}
                </label>
              ))}
            </div>
          </details>
          <Seg<Lower>
            label="Lower pane"
            value={lower}
            onChange={(v) => {
              setLower(v);
              update({ lower: v });
            }}
            options={[
              { v: "volume", label: "Volume" },
              { v: "rsi", label: "RSI" },
              { v: "macd", label: "MACD" },
              { v: "obv", label: "OBV" },
              { v: "atr", label: "ATR" },
            ]}
          />
        </div>
        <div className="p-1">
          {option ? (
            <Chart
              ref={ref}
              option={option}
              height={480}
              onAxisClick={
                onPick
                  ? (a) => {
                      const b = bars[startIdx + a.index];
                      if (b) onPick({ date: b.d, close: b.c, x: a.x, y: a.y });
                    }
                  : undefined
              }
            />
          ) : null}
        </div>
      </div>
    );
  }
);
