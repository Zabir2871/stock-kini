"use client";
import { useMemo } from "react";
import { Chart, cssVar, SERIES, axis } from "../Chart";
import { n2, short, date as fdate } from "@/lib/shared/format";

const nice = (k: string) =>
  k
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());

function cell(v: unknown) {
  if (v == null || v === "") return "—";
  if (typeof v === "number") return Math.abs(v) >= 1e5 ? short(v) : n2(v);
  if (typeof v === "object") return JSON.stringify(v).slice(0, 60);
  return String(v);
}

/** Render any list of records DSE returns (dividends, financials...) as a table. */
export function RecordTable({ rows, max = 10 }: { rows: any[]; max?: number }) {
  if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== "object") return <p className="p-4 text-sm text-muted">Not published by DSE for this company.</p>;
  const keys = Object.keys(rows[0]).filter((k) => rows.some((r) => r[k] != null && typeof r[k] !== "object")).slice(0, 9);
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>{keys.map((k) => <th key={k}>{nice(k)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, max).map((r, i) => (
            <tr key={i}>{keys.map((k) => <td key={k} className={typeof r[k] === "number" ? "fig" : "l"}>{cell(r[k])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Shareholding({ pattern }: { pattern: any }) {
  const option = useMemo(() => {
    const list = Array.isArray(pattern) ? pattern : pattern && typeof pattern === "object" ? [pattern] : [];
    if (!list.length) return null;
    const latest = [...list].sort((a, b) => String(b.date ?? b.asOn ?? "").localeCompare(String(a.date ?? a.asOn ?? "")))[0];
    const pick = (re: RegExp) => {
      const k = Object.keys(latest).find((x) => re.test(x) && typeof latest[x] === "number");
      return k ? latest[k] : null;
    };
    const parts = [
      ["Sponsors & directors", pick(/sponsor|director/i)],
      ["Government", pick(/gov/i)],
      ["Institutions", pick(/institut/i)],
      ["Foreign", pick(/foreign/i)],
      ["General public", pick(/public/i)],
    ].filter(([, v]) => v != null && (v as number) > 0) as [string, number][];
    if (!parts.length) return null;
    return {
      tooltip: { trigger: "item", formatter: (p: any) => `${p.name}: ${p.value}%` },
      legend: { orient: "vertical", right: 0, top: "middle" },
      color: [cssVar("--rail"), SERIES[3], SERIES[1], SERIES[2], SERIES[0]],
      series: [{ type: "pie", radius: ["45%", "75%"], center: ["35%", "50%"], label: { show: false }, data: parts.map(([name, value]) => ({ name, value })) }],
      _date: latest.date ?? latest.asOn ?? null,
    };
  }, [pattern]);
  if (!option) return <p className="p-4 text-sm text-muted">Shareholding pattern not published.</p>;
  return (
    <div>
      <Chart option={option} height={220} />
      {option._date && <p className="hint px-3 pb-2">As on {fdate(String(option._date))}</p>}
    </div>
  );
}

export function EpsChart({ rows }: { rows: any[] }) {
  const option = useMemo(() => {
    if (!Array.isArray(rows) || !rows.length) return null;
    const yk = Object.keys(rows[0]).find((k) => /year|period/i.test(k));
    const ek = Object.keys(rows[0]).find((k) => /eps/i.test(k) && typeof rows[0][k] === "number");
    const nk = Object.keys(rows[0]).find((k) => /nav/i.test(k) && typeof rows[0][k] === "number");
    if (!yk || !ek) return null;
    const sorted = [...rows].sort((a, b) => String(a[yk]).localeCompare(String(b[yk])));
    return {
      tooltip: { trigger: "axis" },
      xAxis: axis({ type: "category", data: sorted.map((r) => String(r[yk])) }),
      yAxis: axis({ type: "value" }),
      series: [
        { name: "EPS", type: "bar", data: sorted.map((r) => r[ek]), itemStyle: { color: cssVar("--rail"), borderRadius: [3, 3, 0, 0] } },
        ...(nk ? [{ name: "NAV per share", type: "line", data: sorted.map((r) => r[nk]), itemStyle: { color: cssVar("--accent") } }] : []),
      ],
    };
  }, [rows]);
  if (!option) return null;
  return <Chart option={option} height={240} />;
}
