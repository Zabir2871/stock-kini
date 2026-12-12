"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardRow } from "@/lib/queries-types";
import { CompanyLogo } from "../CompanyLogo";
import { CategoryBadge, Empty } from "../ui";
import { Icon } from "../Icon";
import { n2, n0, pct, mn, tone } from "@/lib/shared/format";
import { api, toast, useApi } from "@/lib/client";
import { T } from "../Tip";

type SortKey = "symbol" | "ltp" | "changePct" | "change" | "high" | "low" | "ycp" | "volume" | "valueMn" | "trades" | "mcapMn" | "pe" | "ifSold";

interface Pos {
  qty: number;
  cost: number;
  avgCost: number;
  dividends: number;
}

/** Profit or loss if every share held that day had been sold at that day's price, after commission, dividends included. */
export function ifSold(p: Pos | undefined, price: number | null | undefined, pctFee: number, minFee: number) {
  if (!p || !price) return null;
  const gross = p.qty * price;
  const fee = Math.max(minFee, (gross * pctFee) / 100);
  const pnl = gross - fee - p.cost + p.dividends;
  return { pnl, pct: p.cost ? (pnl / p.cost) * 100 : 0, value: gross - fee, qty: p.qty };
}

export function Board({ rows, past, listed }: { rows: BoardRow[]; past: string | null; listed?: number | null }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("");
  const [cats, setCats] = useState<string[]>([]);
  const [idx, setIdx] = useState("");
  const [type, setType] = useState("equity");
  const [board, setBoard] = useState("");
  const [onlyTraded, setOnlyTraded] = useState(true);
  const [onlyWatch, setOnlyWatch] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const { data: posData } = useApi<{ positions: Record<string, Pos>; commissionPct: number; minCommission: number }>(`/api/positions${past ? `?date=${past}` : ""}`, { refreshInterval: past ? 0 : 60_000 });
  const pos = posData?.positions || {};
  const sold = (r: BoardRow) => ifSold(pos[r.symbol], r.ltp || r.close, posData?.commissionPct ?? 0.4, posData?.minCommission ?? 0);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "valueMn", dir: -1 });
  const [limit, setLimit] = useState(120);
  const { data: wl, mutate: mutWl } = useApi<{ items: { symbol: string }[] }>("/api/watchlist");
  const watch = new Set((wl?.items || []).map((w) => w.symbol));

  // Remember filters between visits.
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("sk_board") || "{}");
      if (s.sort) setSort(s.sort);
      if (s.type !== undefined) setType(s.type);
      if (s.onlyTraded !== undefined) setOnlyTraded(s.onlyTraded);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("sk_board", JSON.stringify({ sort, type, onlyTraded }));
    } catch {
      /* ignore */
    }
  }, [sort, type, onlyTraded]);

  // Flash cells whose price moved since the last refresh.
  const prev = useRef(new Map<string, number>());
  const [flash, setFlash] = useState<Map<string, "up" | "down">>(new Map());
  useEffect(() => {
    if (past) return;
    const f = new Map<string, "up" | "down">();
    for (const r of rows) {
      const p = prev.current.get(r.symbol);
      const now = r.ltp || r.close || 0;
      if (p != null && now !== p) f.set(r.symbol, now > p ? "up" : "down");
      prev.current.set(r.symbol, now);
    }
    setFlash(f);
  }, [rows, past]);

  const boards = useMemo(() => [...new Set(rows.map((r) => r.board || "PUBLIC"))].sort(), [rows]);
  const typeCount = (t: string) => rows.filter((r) => (r.type || "equity") === t).length;
  const sectors = useMemo(() => [...new Set(rows.map((r) => r.industry).filter(Boolean) as string[])].sort(), [rows]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (t && !r.symbol.toLowerCase().includes(t) && !(r.name || "").toLowerCase().includes(t)) return false;
      if (sector && r.industry !== sector) return false;
      if (cats.length && !cats.includes(r.category || "")) return false;
      if (idx && !(r.indices || []).includes(idx)) return false;
      if (type && (r.type || "equity") !== type) return false;
      if (board && (r.board || "PUBLIC") !== board) return false;
      if (onlyTraded && !(r.volume && r.volume > 0)) return false;
      if (onlyWatch && !watch.has(r.symbol)) return false;
      if (onlyMine && !pos[r.symbol]) return false;
      return true;
    });
    const get = (r: BoardRow) => (sort.k === "ltp" ? r.ltp || r.close : sort.k === "ifSold" ? sold(r)?.pnl ?? null : r[sort.k]);
    out.sort((a, b) => {
      const x = get(a), y = get(b);
      if (sort.k === "symbol") return String(x).localeCompare(String(y)) * sort.dir;
      return ((Number(x ?? -Infinity) || 0) - (Number(y ?? -Infinity) || 0)) * sort.dir;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, sector, cats, idx, type, board, onlyTraded, onlyWatch, onlyMine, watch, sort, posData]);

  async function toggleWatch(sym: string) {
    try {
      if (watch.has(sym)) await api(`/api/watchlist?symbol=${encodeURIComponent(sym)}`, { method: "DELETE" });
      else await api("/api/watchlist", { body: { symbol: sym } });
      mutWl();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const H = ({ k, children, className = "" }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={className} aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <button onClick={() => setSort({ k, dir: sort.k === k ? (-sort.dir as 1 | -1) : k === "symbol" ? 1 : -1 })}>
        <T noTap>{children}</T>
        {sort.k === k && <Icon name={sort.dir === 1 ? "up" : "down"} size={12} />}
      </button>
    </th>
  );

  const open = (sym: string) => router.push(`/company/${encodeURIComponent(sym)}${past ? `?date=${past}` : ""}`);

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <label className="relative min-w-[200px] flex-1">
          <Icon name="search" size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <span className="sr-only">Filter</span>
          <input className="input pl-8" placeholder="Filter by code or name" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select className="select w-auto" value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Industry">
          <option value="">All industries</option>
          {sectors.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select className="select w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Instrument type">
          <option value="equity">Shares ({typeCount("equity")})</option>
          <option value="mutual_fund">Mutual funds ({typeCount("mutual_fund")})</option>
          <option value="bond">Bonds ({typeCount("bond")})</option>
          <option value="">Everything ({rows.length})</option>
        </select>
        {boards.length > 1 && (
          <select className="select w-auto" value={board} onChange={(e) => setBoard(e.target.value)} aria-label="Trading board" title="DSE trades shares on the main (PUBLIC) board; bonds trade on the DEBT and YIELD boards">
            <option value="">All boards</option>
            {boards.map((b) => <option key={b} value={b}>{b === "PUBLIC" ? "Main board" : `${b} board`}</option>)}
          </select>
        )}
        <select className="select w-auto" value={idx} onChange={(e) => setIdx(e.target.value)} aria-label="Index membership">
          <option value="">Any index</option>
          <option value="DSEX">In DSEX</option>
          <option value="DS30">In DS30</option>
          <option value="DSES">In DSES</option>
        </select>
        <div className="flex items-center gap-1" role="group" aria-label="Category">
          {["A", "B", "G", "N", "Z"].map((c) => (
            <button
              key={c}
              onClick={() => setCats(cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c])}
              aria-pressed={cats.includes(c)}
              className={`cat cat-${c} cursor-pointer ${cats.includes(c) ? "bg-accent-soft" : "opacity-60 hover:opacity-100"}`}
              title={`Category ${c}`}
            >
              {c}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={onlyTraded} onChange={(e) => setOnlyTraded(e.target.checked)} className="accent-[var(--accent)]" /> Traded only
        </label>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={onlyWatch} onChange={(e) => setOnlyWatch(e.target.checked)} className="accent-[var(--accent)]" /> Watchlist
        </label>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="accent-[var(--accent)]" /> My holdings{Object.keys(pos).length ? ` (${Object.keys(pos).length})` : ""}
        </label>
        <span className="fig ml-auto text-right text-sm text-muted" title="Rows shown after your filters, out of every instrument on this board. Untick “Traded only” and pick “Everything” to see all of them.">
          {shown.length} shown of {rows.length}
          {!past && listed ? <span className="block text-xs">DSE lists {listed} securities</span> : null}
        </span>
      </div>

      {(() => {
        const held = rows.map((r) => sold(r)).filter(Boolean) as NonNullable<ReturnType<typeof sold>>[];
        if (!held.length) return null;
        const pnl = held.reduce((a, x) => a + x.pnl, 0);
        const value = held.reduce((a, x) => a + x.value, 0);
        return (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface-2 px-3 py-2 text-sm">
            <Icon name="wallet" size={16} className="text-muted" />
            <span>
              If you sold all {held.length} holdings {past ? `at the close of ${past}` : "now"}: you would receive <b className="fig">৳{n0(value)}</b> after commission,
              {" "}a total <b className={`fig ${tone(pnl)}`}>{pnl >= 0 ? "profit" : "loss"} of ৳{n0(Math.abs(pnl))}</b> including dividends received.
            </span>
            <button className="btn btn-sm ml-auto" onClick={() => setOnlyMine(!onlyMine)}>{onlyMine ? "Show all companies" : "Show only my holdings"}</button>
          </div>
        );
      })()}

      {shown.length === 0 ? (
        <Empty icon="filter" title="Nothing matches these filters">Clear the search box or pick “Everything” to see all instruments.</Empty>
      ) : (
        <div className="scroll-thin max-h-[70vh] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <H k="symbol">Company</H>
                <H k="ltp">{past ? "Close" : "LTP"}</H>
                <H k="changePct">Change</H>
                {Object.keys(pos).length > 0 && (
                  <H k="ifSold" className="hidden sm:table-cell">
                    <span>
                      If sold {past ? "that day" : "now"}
                    </span>
                  </H>
                )}
                <H k="high" className="hidden md:table-cell">High</H>
                <H k="low" className="hidden md:table-cell">Low</H>
                <H k="ycp" className="hidden lg:table-cell">YCP</H>
                <H k="volume" className="hidden sm:table-cell">Volume</H>
                <H k="valueMn" className="hidden sm:table-cell">Value</H>
                <H k="trades" className="hidden xl:table-cell">Trades</H>
                <H k="mcapMn" className="hidden xl:table-cell">Mkt cap</H>
                <H k="pe" className="hidden xl:table-cell">P/E</H>
                <th className="w-8"><span className="sr-only">Watch</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((r) => {
                const fl = flash.get(r.symbol);
                return (
                  <tr key={r.symbol} className="cursor-pointer" onClick={() => open(r.symbol)}>
                    <td className="l">
                      <a
                        href={`/company/${encodeURIComponent(r.symbol)}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          open(r.symbol);
                        }}
                        className="flex items-center gap-2.5"
                      >
                        <CompanyLogo symbol={r.symbol} logo={r.logo} website={r.website} size={28} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="fig font-bold">{r.symbol}</span>
                            <CategoryBadge c={r.category} />
                          </span>
                          <span className="block max-w-[14rem] truncate text-xs text-muted">{r.name || r.industry || " "}</span>
                          {(() => {
                            const x = sold(r);
                            return x ? (
                              <span className={`fig block text-xs font-semibold sm:hidden ${tone(x.pnl)}`}>
                                You hold {n0(x.qty)} · if sold {x.pnl >= 0 ? "+" : "−"}৳{n0(Math.abs(x.pnl))} ({pct(x.pct, 1)})
                              </span>
                            ) : null;
                          })()}
                        </span>
                      </a>
                    </td>
                    <td className={`fig font-semibold ${fl === "up" ? "flash-up" : fl === "down" ? "flash-down" : ""}`} key={(r.ltp || r.close || 0) + "p"}>
                      {n2(r.ltp || r.close)}
                    </td>
                    <td className={`fig ${tone(r.changePct)}`}>
                      <span className="block">{pct(r.changePct)}</span>
                      <span className="block text-xs opacity-80">{r.change != null ? `${r.change > 0 ? "+" : ""}${n2(r.change)}` : ""}</span>
                    </td>
                    {Object.keys(pos).length > 0 && (
                      <td className="fig hidden sm:table-cell">
                        {(() => {
                          const x = sold(r);
                          if (!x) return <span className="text-faint">—</span>;
                          return (
                            <span className={tone(x.pnl)} title={`${n0(x.qty)} shares · you would receive ৳${n0(x.value)} after commission`}>
                              <span className="block font-semibold">{x.pnl >= 0 ? "+" : "−"}৳{n0(Math.abs(x.pnl))}</span>
                              <span className="block text-xs">{pct(x.pct, 1)} · {n0(x.qty)} sh</span>
                            </span>
                          );
                        })()}
                      </td>
                    )}
                    <td className="fig hidden md:table-cell">{n2(r.high)}</td>
                    <td className="fig hidden md:table-cell">{n2(r.low)}</td>
                    <td className="fig hidden text-muted lg:table-cell">{n2(r.ycp)}</td>
                    <td className="fig hidden sm:table-cell">{n0(r.volume)}</td>
                    <td className="fig hidden sm:table-cell">{mn(r.valueMn)}</td>
                    <td className="fig hidden xl:table-cell">{n0(r.trades)}</td>
                    <td className="fig hidden xl:table-cell">{r.mcapMn ? mn(r.mcapMn) : "—"}</td>
                    <td className="fig hidden xl:table-cell">{r.pe ? n2(r.pe) : "—"}</td>
                    <td>
                      <button
                        className={`btn btn-ghost btn-icon btn-sm ${watch.has(r.symbol) ? "text-accent" : "text-faint"}`}
                        title={watch.has(r.symbol) ? "Remove from watchlist" : "Add to watchlist"}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleWatch(r.symbol);
                        }}
                      >
                        <Icon name={watch.has(r.symbol) ? "starFilled" : "star"} size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length > limit && (
            <div className="flex justify-center p-3">
              <button className="btn" onClick={() => setLimit(limit + 200)}>
                Show {Math.min(200, shown.length - limit)} more
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
