"use client";
import Link from "next/link";
import type { BoardRow } from "@/lib/queries-types";
import { CompanyLogo } from "../CompanyLogo";
import { n2, pct, mn, n0, tone } from "@/lib/shared/format";
import { Chart, axis, cssVar } from "../Chart";
import { useMemo } from "react";
import { SectionTitle } from "../Tip";

export function MoversTab({ board, past }: { board: BoardRow[]; past: string | null }) {
  const traded = board.filter((r) => (r.volume || 0) > 0 && (r.type || "equity") === "equity");
  const lists = [
    { title: "Top gainers", rows: [...traded].sort((a, b) => (b.changePct || 0) - (a.changePct || 0)).slice(0, 10), show: (r: BoardRow) => <span className={`fig ${tone(r.changePct)}`}>{pct(r.changePct)}</span> },
    { title: "Top losers", rows: [...traded].sort((a, b) => (a.changePct || 0) - (b.changePct || 0)).slice(0, 10), show: (r: BoardRow) => <span className={`fig ${tone(r.changePct)}`}>{pct(r.changePct)}</span> },
    { title: "Most traded by value", rows: [...traded].sort((a, b) => (b.valueMn || 0) - (a.valueMn || 0)).slice(0, 10), show: (r: BoardRow) => <span className="fig">৳{mn(r.valueMn)}</span> },
    { title: "Most shares traded", rows: [...traded].sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, 10), show: (r: BoardRow) => <span className="fig">{n0(r.volume)}</span> },
    { title: "Most trades", rows: [...traded].sort((a, b) => (b.trades || 0) - (a.trades || 0)).slice(0, 10), show: (r: BoardRow) => <span className="fig">{n0(r.trades)}</span> },
  ];

  const dist = useMemo(() => {
    const buckets = [-10, -7.5, -5, -2.5, -1, 0, 1, 2.5, 5, 7.5, 10];
    const labels = ["≤−7.5", "−7.5…−5", "−5…−2.5", "−2.5…−1", "−1…0", "0…1", "1…2.5", "2.5…5", "5…7.5", "≥7.5"];
    const counts = new Array(labels.length).fill(0);
    for (const r of traded) {
      const v = r.changePct || 0;
      let i = buckets.findIndex((b, k) => k > 0 && v < b) - 1;
      if (i < 0) i = v < buckets[1] ? 0 : labels.length - 1;
      counts[Math.min(labels.length - 1, Math.max(0, i))]++;
    }
    return {
      tooltip: { trigger: "axis" },
      legend: false,
      xAxis: axis({ type: "category", data: labels }),
      yAxis: axis({ type: "value" }),
      series: [{ type: "bar", data: counts.map((c, i) => ({ value: c, itemStyle: { color: i < 5 ? cssVar("--down") : cssVar("--up"), borderRadius: [3, 3, 0, 0] } })) }],
    };
  }, [traded]);

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {lists.map((l) => (
        <section key={l.title} className="panel">
          <div className="panel-head"><SectionTitle>{l.title}</SectionTitle></div>
          <ol>
            {l.rows.map((r, i) => (
              <li key={r.symbol} className="border-b border-line last:border-0">
                <Link href={`/company/${encodeURIComponent(r.symbol)}${past ? `?date=${past}` : ""}`} className="flex items-center gap-3 px-4 py-2 hover:bg-surface-2">
                  <span className="fig w-5 text-right text-sm text-faint">{i + 1}</span>
                  <CompanyLogo symbol={r.symbol} logo={r.logo} website={r.website} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="fig block font-bold">{r.symbol}</span>
                    <span className="block truncate text-xs text-muted">{r.name || r.industry}</span>
                  </span>
                  <span className="text-right">
                    <span className="block">{l.show(r)}</span>
                    <span className="fig block text-xs text-muted">৳{n2(r.ltp || r.close)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ))}
      <section className="panel">
        <div className="panel-head"><SectionTitle>How far prices moved</SectionTitle><span className="hint">number of shares per % band</span></div>
        <div className="p-2"><Chart option={dist} height={300} /></div>
      </section>
    </div>
  );
}
