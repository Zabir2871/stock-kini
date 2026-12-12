"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { BoardRow } from "@/lib/queries-types";
import { useApi } from "@/lib/client";
import { Chart, axis, cssVar } from "../Chart";
import { Seg, Empty, Skeleton } from "../ui";
import { pct, mn, n2, tone } from "@/lib/shared/format";
import { SectionTitle, T } from "../Tip";

type Level = "sector" | "industry";
type Size = "value" | "mcap";

export function SectorsTab({ board, day }: { board: BoardRow[]; day: string | null }) {
  const router = useRouter();
  const [level, setLevel] = useState<Level>("industry");
  const [size, setSize] = useState<Size>("value");
  const from = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const { data, isLoading } = useApi<{ groups: { name: string; series: { date: string; value: number; ret: number; turnover: number; adv: number; dec: number; n: number; mcap: number | null }[] }[] }>(
    `/api/market/groups?level=${level}&from=${from}`
  );

  const treemap = useMemo(() => {
    const groups = new Map<string, BoardRow[]>();
    for (const r of board) {
      if ((r.type || "equity") !== "equity") continue;
      const g = (level === "sector" ? r.sector : r.industry) || "Unclassified";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(r);
    }
    const max = 6;
    const color = (v: number | null) => {
      const x = Math.max(-max, Math.min(max, v || 0)) / max;
      const up = cssVar("--up"), down = cssVar("--down"), flat = cssVar("--surface-2");
      return x === 0 ? flat : mix(x > 0 ? up : down, flat, Math.abs(x));
    };
    const children = [...groups.entries()].map(([g, rows]) => ({
      name: g,
      children: rows
        .map((r) => ({ name: r.symbol, value: Math.max(0.0001, size === "value" ? r.valueMn || 0 : r.mcapMn || 0), pctv: r.changePct, itemStyle: { color: color(r.changePct) } }))
        .filter((c) => c.value > 0.001),
    })).filter((g) => g.children.length);
    return {
      tooltip: { formatter: (p: any) => (p.data?.pctv !== undefined ? `<b>${p.name}</b><br/>${pct(p.data.pctv)} · ${size === "value" ? "turnover" : "market cap"} ৳${mn(p.value)}` : `<b>${p.name}</b><br/>৳${mn(p.value)}`) },
      legend: false,
      series: [
        {
          type: "treemap",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          width: "100%",
          height: "100%",
          top: 0,
          left: 0,
          label: { show: true, formatter: (p: any) => (p.data?.pctv !== undefined ? `${p.name}\n${pct(p.data.pctv, 1)}` : p.name), fontFamily: "Barlow Semi Condensed", fontSize: 12, color: cssVar("--ink") },
          upperLabel: { show: true, height: 20, color: cssVar("--surface"), fontWeight: "bold", backgroundColor: cssVar("--rail") },
          itemStyle: { borderColor: cssVar("--surface"), borderWidth: 1, gapWidth: 1 },
          levels: [{ itemStyle: { borderColor: cssVar("--rail"), borderWidth: 2, gapWidth: 2 } }, { itemStyle: { borderColor: cssVar("--surface"), borderWidth: 1, gapWidth: 1 } }],
          data: children,
        },
      ],
    };
  }, [board, level, size]);

  const table = useMemo(() => {
    if (!data) return [];
    const ret = (s: { date: string; value: number }[], days: number) => {
      if (!s.length) return null;
      const cut = new Date(Date.parse(s[s.length - 1].date) - days * 86400000).toISOString().slice(0, 10);
      const base = [...s].reverse().find((p) => p.date <= cut) || s[0];
      return (s[s.length - 1].value / base.value - 1) * 100;
    };
    return data.groups
      .filter((g) => g.name !== "Fixed income")
      .map((g) => {
        const s = day ? g.series.filter((p) => p.date <= day) : g.series;
        const last = s[s.length - 1];
        return { name: g.name, last, d1: last?.ret ?? null, m1: ret(s, 30), m3: ret(s, 91), y1: ret(s, 365), series: s };
      })
      .filter((g) => g.last);
  }, [data, day]);

  const lines = useMemo(() => {
    if (!table.length) return null;
    const top = [...table].sort((a, b) => (b.last?.turnover || 0) - (a.last?.turnover || 0));
    const dates = [...new Set(top.flatMap((g) => g.series.map((p) => p.date)))].sort();
    const selected: Record<string, boolean> = {};
    top.forEach((g, i) => (selected[g.name] = i < 6));
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => n2(v) },
      legend: { type: "scroll", selected },
      grid: { left: 8, right: 12, top: 36, bottom: 8, containLabel: true },
      xAxis: axis({ type: "category", data: dates, boundaryGap: false }),
      yAxis: axis({ type: "value", scale: true }),
      dataZoom: [{ type: "inside" }],
      series: top.map((g) => {
        const m = new Map(g.series.map((p) => [p.date, p.value]));
        return { name: g.name, type: "line", showSymbol: false, connectNulls: true, data: dates.map((d) => m.get(d) ?? null) };
      }),
    };
  }, [table]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Seg<Level> label="Grouping" value={level} onChange={setLevel} options={[{ v: "industry", label: "Industries (DSE)" }, { v: "sector", label: "Broad sectors" }]} />
        <Seg<Size> label="Box size" value={size} onChange={setSize} options={[{ v: "value", label: "Sized by turnover" }, { v: "mcap", label: "Sized by market cap" }]} />
        <p className="hint ml-auto max-w-md">
          DSE publishes DSEX, DSES and DS30 only. Stock Kini builds the {level} indices from stored closing prices, weighted by market cap (base 1000).
        </p>
      </div>

      <section className="panel">
        <div className="panel-head"><SectionTitle>Market map{day ? `, ${day}` : ", today"}</SectionTitle><span className="hint">Green rose, red fell. Click a box to open the company.</span></div>
        <div className="p-2">
          {board.length ? (
            <Chart option={treemap} height={520} onClick={(p) => p.data?.pctv !== undefined && router.push(`/company/${encodeURIComponent(p.name)}${day ? `?date=${day}` : ""}`)} />
          ) : (
            <Empty title="No prices for this day" />
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><SectionTitle>{level === "sector" ? "Sector" : "Industry"} performance</SectionTitle></div>
        {isLoading ? (
          <div className="p-4"><Skeleton h={300} /></div>
        ) : !table.length ? (
          <Empty icon="grid" title="Not enough data yet">Sector indices need stored closing prices and company profiles. The superuser can load both from the data loader.</Empty>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th>{level === "sector" ? "Sector" : "Industry"}</th><th><T>Index</T></th><th><T>Day</T></th><th>1 month</th><th>3 months</th><th>1 year</th><th><T>Up / down</T></th><th><T>Turnover</T></th><th className="hidden md:table-cell"><T>Market cap</T></th></tr>
              </thead>
              <tbody>
                {table.map((g) => (
                  <tr key={g.name}>
                    <td className="l font-bold">{g.name}</td>
                    <td className="fig">{n2(g.last.value)}</td>
                    {[g.d1, g.m1, g.m3, g.y1].map((v, i) => (
                      <td key={i} className={`fig ${tone(v)}`}>{pct(v)}</td>
                    ))}
                    <td className="fig"><span className="up">{g.last.adv}</span> / <span className="down">{g.last.dec}</span></td>
                    <td className="fig">{mn(g.last.turnover)}</td>
                    <td className="fig hidden md:table-cell">{g.last.mcap ? mn(g.last.mcap) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {lines && (
        <section className="panel">
          <div className="panel-head"><SectionTitle>{level === "sector" ? "Sector" : "Industry"} indices over time</SectionTitle><span className="hint">Click names in the legend to add or remove lines</span></div>
          <div className="p-2"><Chart option={lines} height={420} /></div>
        </section>
      )}
    </div>
  );
}

function mix(a: string, b: string, t: number) {
  const p = (h: string) => {
    const s = h.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
  };
  try {
    const x = p(a), y = p(b);
    const c = x.map((v, i) => Math.round(v * t + y[i] * (1 - t)));
    return `rgb(${c.join(",")})`;
  } catch {
    return a;
  }
}

export { tone };
