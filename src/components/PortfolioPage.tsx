"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useApi, api, toast } from "@/lib/client";
import { mutate as globalMutate } from "swr";
import { Chart, axis, cssVar, SERIES } from "./Chart";
import { CompanyLogo } from "./CompanyLogo";
import { Icon } from "./Icon";
import { Empty, Modal, Seg, Skeleton, Stat, CategoryBadge } from "./ui";
import { tk, n2, n0, pct, tone, short, date as fdate, signed } from "@/lib/shared/format";
import { runModel } from "@/lib/shared/forecast";
import { stdev } from "@/lib/shared/indicators";
import { dhakaToday } from "@/lib/shared/rules";
import { SectionTitle, T } from "./Tip";

export function PortfolioPage() {
  const { data: p, isLoading, error } = useApi<any>("/api/portfolio", { refreshInterval: 60_000 });
  const { data: wl } = useApi<{ items: any[] }>("/api/watchlist");
  const [adjust, setAdjust] = useState(false);
  const [corp, setCorp] = useState(false);
  const [curveView, setCurveView] = useState<"value" | "return">("value");

  const curveOpt = useMemo(() => {
    if (!p?.curve?.length) return null;
    const c = p.curve;
    if (curveView === "return") {
      const s = p.metrics.series;
      return {
        tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v) },
        xAxis: axis({ type: "category", data: s.map((x: any) => x.date), boundaryGap: false }),
        yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
        series: [
          { name: "Your portfolio (time-weighted)", type: "line", showSymbol: false, data: s.map((x: any) => x.twr.toFixed(2)), lineStyle: { width: 2.4, color: cssVar("--accent") }, itemStyle: { color: cssVar("--accent") } },
          { name: "DSEX", type: "line", showSymbol: false, data: s.map((x: any) => (x.dsex == null ? null : x.dsex.toFixed(2))), lineStyle: { width: 1.6, color: cssVar("--rail") }, itemStyle: { color: cssVar("--rail") } },
        ],
      };
    }
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => tk(v, 0) },
      xAxis: axis({ type: "category", data: c.map((x: any) => x.date), boundaryGap: false }),
      yAxis: axis({ type: "value", scale: true, axisLabel: { formatter: (v: number) => short(v) } }),
      series: [
        { name: "Total value", type: "line", showSymbol: c.length < 3, data: c.map((x: any) => x.equity.toFixed(2)), lineStyle: { width: 2.4, color: cssVar("--accent") }, itemStyle: { color: cssVar("--accent") }, areaStyle: { color: cssVar("--accent") + "22" } },
        { name: "Shares at market value", type: "line", showSymbol: false, data: c.map((x: any) => x.invested.toFixed(2)), lineStyle: { width: 1.4, color: SERIES[0] }, itemStyle: { color: SERIES[0] } },
        { name: "Money put in", type: "line", step: "end", showSymbol: false, data: c.map((x: any) => x.contributions.toFixed(2)), lineStyle: { width: 1.4, type: "dashed", color: cssVar("--muted") }, itemStyle: { color: cssVar("--muted") } },
      ],
    };
  }, [p, curveView]);

  const allocOpt = useMemo(() => {
    if (!p) return null;
    const data = [...p.holdings.filter((h: any) => h.qty > 0).map((h: any) => ({ name: h.symbol, value: Number(h.value.toFixed(2)) })), { name: "Cash", value: Number(Math.max(0, p.cash).toFixed(2)) }];
    return {
      tooltip: { trigger: "item", formatter: (x: any) => `${x.name}: ${tk(x.value, 0)} (${x.percent}%)` },
      legend: { type: "scroll", orient: "vertical", right: 0, top: "middle" },
      series: [{ type: "pie", radius: ["48%", "76%"], center: ["36%", "50%"], label: { show: false }, data, itemStyle: { borderColor: cssVar("--surface"), borderWidth: 2 } }],
    };
  }, [p]);

  const sectorOpt = useMemo(() => {
    if (!p) return null;
    const m = new Map<string, number>();
    p.holdings.filter((h: any) => h.qty > 0).forEach((h: any) => m.set(h.industry || "Unclassified", (m.get(h.industry || "Unclassified") || 0) + h.value));
    if (!m.size) return null;
    const rows = [...m.entries()].sort((a, b) => b[1] - a[1]);
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => tk(v, 0) },
      legend: false,
      grid: { left: 8, right: 20, top: 8, bottom: 8, containLabel: true },
      xAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => short(v) } }),
      yAxis: axis({ type: "category", data: rows.map((r) => r[0]).reverse(), axisLabel: { width: 120, overflow: "truncate" } }),
      series: [{ type: "bar", data: rows.map((r) => r[1].toFixed(2)).reverse(), itemStyle: { color: cssVar("--rail"), borderRadius: [0, 3, 3, 0] } }],
    };
  }, [p]);

  const plOpt = useMemo(() => {
    if (!p) return null;
    const rows = p.holdings.filter((h: any) => h.qty > 0 || h.realized);
    if (!rows.length) return null;
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => tk(v, 0) },
      legend: false,
      xAxis: axis({ type: "category", data: rows.map((h: any) => h.symbol) }),
      yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => short(v) } }),
      series: [
        { name: "Unrealised", type: "bar", stack: "pl", data: rows.map((h: any) => ({ value: h.unrealized.toFixed(2), itemStyle: { color: h.unrealized >= 0 ? cssVar("--up") : cssVar("--down") } })) },
        { name: "Realised", type: "bar", stack: "pl", data: rows.map((h: any) => ({ value: h.realized.toFixed(2), itemStyle: { color: (h.realized >= 0 ? cssVar("--up") : cssVar("--down")) + "88" } })) },
      ],
    };
  }, [p]);

  const ddOpt = useMemo(() => {
    if (!p?.metrics?.drawdown?.length || p.metrics.drawdown.length < 3) return null;
    const d = p.metrics.drawdown;
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v, 1) },
      legend: false,
      xAxis: axis({ type: "category", data: d.map((x: any) => x.date), boundaryGap: false }),
      yAxis: axis({ type: "value", max: 0, axisLabel: { formatter: (v: number) => `${v}%` } }),
      series: [{ type: "line", showSymbol: false, data: d.map((x: any) => x.dd.toFixed(2)), lineStyle: { color: cssVar("--down") }, areaStyle: { color: cssVar("--down") + "33" } }],
    };
  }, [p]);

  const retOpt = useMemo(() => {
    const r = p?.metrics?.dailyReturns;
    if (!r || r.length < 3) return null;
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => pct(v) },
      legend: false,
      xAxis: axis({ type: "category", data: r.map((x: any) => x.date) }),
      yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
      series: [{ type: "bar", data: r.map((x: any) => ({ value: x.r.toFixed(3), itemStyle: { color: x.r >= 0 ? cssVar("--up") : cssVar("--down") } })) }],
    };
  }, [p]);

  if (error) return <div className="panel"><Empty icon="warning" title="Could not load your portfolio">{(error as Error).message}</Empty></div>;
  if (isLoading || !p) return <div className="grid gap-4"><Skeleton h={130} /><Skeleton h={380} /></div>;

  const m = p.metrics;
  const today = p.holdings.reduce((a: number, h: any) => a + (h.dayChangePct != null && h.qty ? (h.value * h.dayChangePct) / (100 + h.dayChangePct) : 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-[2rem]">Portfolio</h1>
          <p className="text-sm text-muted">Practice money only. Prices are real DSE prices.</p>
        </div>
        <button className="btn" onClick={() => setCorp(true)}><Icon name="layers" size={16} />Record dividend or bonus</button>
        <button className="btn" onClick={() => setAdjust(true)}><Icon name="wallet" size={16} />Adjust balance</button>
      </div>

      {p.ledgerErrors?.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-down-soft px-3 py-2 text-sm text-down">
          <Icon name="warning" className="mt-0.5 shrink-0" />
          <span>Your ledger has a problem: {p.ledgerErrors[0]} Ask the superuser to review it.</span>
        </div>
      )}

      <section className="panel grid grid-cols-2 gap-x-6 gap-y-4 p-4 md:grid-cols-4 xl:grid-cols-7">
        <Stat className="col-span-2 md:col-span-1" label="Total value" value={<span className="text-[1.9rem]">{tk(p.equity, 0)}</span>} sub={<span className={`fig ${tone(today)}`}>{signed(today, 0)} today</span>} />
        <Stat label="Profit / loss" value={<span className={tone(p.profit)}>{signed(p.profit, 0)}</span>} sub={<span className={`fig ${tone(p.returnPct)}`}>{pct(p.returnPct)} on ৳{short(p.contributions)} put in</span>} />
        <Stat label="Cash" value={tk(p.cash, 0)} sub={<span className="hint">{p.equity ? ((p.cash / p.equity) * 100).toFixed(1) : 0}% of total</span>} />
        <Stat label="Shares" value={tk(p.invested, 0)} sub={<span className="hint">{p.holdings.filter((h: any) => h.qty > 0).length} companies</span>} />
        <Stat label="Unrealised" value={<span className={tone(p.unrealized)}>{signed(p.unrealized, 0)}</span>} sub={<span className="hint">on shares still held</span>} />
        <Stat label="Realised" value={<span className={tone(p.realized)}>{signed(p.realized, 0)}</span>} sub={<span className="hint">dividends {tk(p.dividends, 0)}</span>} />
        <Stat label="Vs DSEX" value={<span className={tone(m.alphaPct)}>{m.alphaPct == null ? "—" : pct(m.alphaPct)}</span>} sub={<span className="hint">you {pct(m.twrPct)} · DSEX {pct(m.dsexPct)}</span>} />
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="panel">
          <div className="panel-head">
            <SectionTitle>Growth of your account</SectionTitle>
            <Seg<"value" | "return"> label="Show" value={curveView} onChange={setCurveView} options={[{ v: "value", label: "Taka" }, { v: "return", label: "% vs DSEX" }]} />
          </div>
          <div className="p-2">{curveOpt ? <Chart option={curveOpt} height={340} /> : <Empty title="Nothing to chart yet" />}</div>
        </section>
        <section className="panel">
          <div className="panel-head"><SectionTitle>Where the money is</SectionTitle></div>
          <div className="p-2">{allocOpt && <Chart option={allocOpt} height={340} />}</div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><SectionTitle>Holdings</SectionTitle><Link href="/market" className="btn btn-sm"><Icon name="buy" size={15} />Find something to buy</Link></div>
        {!p.holdings.filter((h: any) => h.qty > 0).length ? (
          <Empty icon="portfolio" title="You do not own any shares yet" action={<Link href="/market" className="btn btn-primary mt-2">Open the market board</Link>}>
            Pick a company on the market board, study its chart and forecast, then buy. You can also record trades at past closing prices from the start of the assignment.
          </Empty>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th><T>Company</T></th><th><T>Shares</T></th><th className="hidden md:table-cell"><T>Sellable</T></th><th><T>Avg cost</T></th><th><T>Price</T></th><th className="hidden sm:table-cell"><T>Today</T></th><th><T>Value</T></th><th><T>Profit / loss</T></th><th className="hidden md:table-cell"><T>Weight</T></th><th /></tr>
              </thead>
              <tbody>
                {p.holdings.filter((h: any) => h.qty > 0).map((h: any) => (
                  <tr key={h.symbol}>
                    <td className="l">
                      <Link href={`/company/${encodeURIComponent(h.symbol)}`} className="flex items-center gap-2.5">
                        <CompanyLogo symbol={h.symbol} logo={h.logo} website={h.website} size={28} />
                        <span><span className="flex items-center gap-1.5"><span className="fig font-bold">{h.symbol}</span><CategoryBadge c={h.category} /></span><span className="block max-w-[12rem] truncate text-xs text-muted">{h.name || h.industry}</span></span>
                      </Link>
                    </td>
                    <td className="fig">{n0(h.qty)}</td>
                    <td className="fig hidden md:table-cell">{h.sellable < h.qty ? <span title="Some shares have not settled yet">{n0(h.sellable)} <Icon name="clock" size={13} className="inline text-muted" /></span> : n0(h.sellable)}</td>
                    <td className="fig">{n2(h.avgCost)}</td>
                    <td className="fig">{n2(h.price)}</td>
                    <td className={`fig hidden sm:table-cell ${tone(h.dayChangePct)}`}>{pct(h.dayChangePct)}</td>
                    <td className="fig">{tk(h.value, 0)}</td>
                    <td className={`fig ${tone(h.unrealized + h.dividends)}`}>
                      {signed(h.unrealized + h.dividends, 0)}
                      <span className="block text-xs">{pct(h.cost ? ((h.unrealized + h.dividends) / h.cost) * 100 : 0)}{h.dividends ? ` · incl. ${tk(h.dividends, 0)} dividends` : ""}</span>
                    </td>
                    <td className="fig hidden md:table-cell">
                      <span className="flex items-center justify-end gap-2">{h.weight.toFixed(1)}%<span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-accent" style={{ width: `${Math.min(100, h.weight)}%` }} /></span></span>
                    </td>
                    <td><Link className="btn btn-sm" href={`/company/${encodeURIComponent(h.symbol)}`}>Trade</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {p.openOrders?.length > 0 && <OpenOrders orders={p.openOrders} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel">
          <div className="panel-head"><SectionTitle>Risk measures</SectionTitle><span className="hint">{m.sessions} sessions</span></div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-3">
            {[
              ["Time-weighted return", pct(m.twrPct), "Return with deposits and withdrawals removed"],
              ["Yearly rate", m.annualizedPct == null ? "—" : pct(m.annualizedPct), "Time-weighted return scaled to one year"],
              ["Volatility (yearly)", pct(m.volatilityPct, 1, false), "How much daily value swings, annualised"],
              ["Sharpe ratio", m.sharpe == null ? "—" : n2(m.sharpe), "Return above the risk-free rate per unit of risk"],
              ["Sortino ratio", m.sortino == null ? "—" : n2(m.sortino), "Like Sharpe but only counts falls"],
              ["Beta vs DSEX", m.beta == null ? "—" : n2(m.beta), "1 = moves with the market"],
              ["Biggest fall", pct(m.maxDrawdownPct, 1), "Largest drop from a previous high"],
              ["Best day", pct(m.bestDayPct), ""],
              ["Worst day", pct(m.worstDayPct), ""],
              ["Fees paid", tk(p.feesPaid, 0), "Brokerage commission so far"],
              ["Closed trades", String(p.closed.length), ""],
              ["Winning trades", p.closed.length ? `${Math.round((p.closed.filter((c: any) => c.pnl > 0).length / p.closed.length) * 100)}%` : "—", ""],
            ].map(([k, v, t]) => (
              <div key={k} title={t}>
                <dt className="stat-label"><T>{k}</T></dt>
                <dd className="fig text-lg font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <Projection p={p} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {plOpt && <section className="panel"><div className="panel-head"><SectionTitle>Profit by company</SectionTitle><span className="hint">solid = still held, faded = already sold</span></div><div className="p-2"><Chart option={plOpt} height={280} /></div></section>}
        {sectorOpt && <section className="panel"><div className="panel-head"><SectionTitle>By industry</SectionTitle></div><div className="p-2"><Chart option={sectorOpt} height={280} /></div></section>}
        {ddOpt && <section className="panel"><div className="panel-head"><SectionTitle>Fall from your highest value</SectionTitle></div><div className="p-2"><Chart option={ddOpt} height={240} /></div></section>}
        {retOpt && <section className="panel"><div className="panel-head"><SectionTitle>Daily returns</SectionTitle></div><div className="p-2"><Chart option={retOpt} height={240} /></div></section>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel">
          <div className="panel-head"><SectionTitle>Closed trades</SectionTitle><span className="hint">average cost method</span></div>
          {p.autoDividends?.length > 0 && (
            <div className="border-b border-line px-4 py-2 text-sm">
              <b>Dividends credited by record date:</b>{" "}
              {p.autoDividends.map((e: any) => `${e.symbol} ${fdate(e.trade_date)} ${e.kind === "bonus" ? `+${e.quantity} shares` : tk(e.cash, 0)}`).join(" · ")}
            </div>
          )}
          {!p.closed.length ? (
            <p className="p-4 text-sm text-muted">Realised profit appears here after you sell.</p>
          ) : (
            <div className="scroll-thin max-h-[360px] overflow-auto">
              <table className="tbl">
                <thead><tr><th><T>Date</T></th><th><T>Company</T></th><th><T>Shares</T></th><th><T>Avg cost</T></th><th><T>Sold at</T></th><th><T>Profit</T></th></tr></thead>
                <tbody>
                  {[...p.closed].reverse().map((c: any) => (
                    <tr key={c.id}>
                      <td className="l fig">{fdate(c.date)}</td>
                      <td className="l fig font-bold">{c.symbol}</td>
                      <td className="fig">{n0(c.qty)}</td>
                      <td className="fig">{n2(c.avgCost)}</td>
                      <td className="fig">{n2(c.price)}</td>
                      <td className={`fig ${tone(c.pnl)}`}>{signed(c.pnl, 0)} <span className="text-xs">{pct(c.pnlPct)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="panel-head"><SectionTitle>Watchlist</SectionTitle></div>
          {!wl?.items.length ? (
            <p className="p-4 text-sm text-muted">Star companies on the market board to follow them here.</p>
          ) : (
            <ul>
              {wl.items.map((w) => (
                <li key={w.symbol} className="border-b border-line last:border-0">
                  <Link href={`/company/${encodeURIComponent(w.symbol)}`} className="flex items-center gap-3 px-4 py-2 hover:bg-surface-2">
                    <CompanyLogo symbol={w.symbol} logo={w.logo} website={w.website} size={26} />
                    <span className="min-w-0 flex-1"><span className="fig block font-bold">{w.symbol}</span><span className="block truncate text-xs text-muted">{w.name}</span></span>
                    <span className="text-right"><span className="fig block">{n2(w.ltp || w.close)}</span><span className={`fig block text-xs ${tone(w.change_pct)}`}>{pct(w.change_pct)}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <AdjustBalance open={adjust} onClose={() => setAdjust(false)} />
      <CorporateAction open={corp} onClose={() => setCorp(false)} holdings={p.holdings.filter((h: any) => h.qty > 0).map((h: any) => h.symbol)} />
    </div>
  );
}

function OpenOrders({ orders }: { orders: any[] }) {
  async function cancel(id: number) {
    try {
      await api(`/api/orders/${id}`, { method: "DELETE" });
      toast("Order cancelled.");
      globalMutate((k) => typeof k === "string" && /\/api\/(portfolio|orders)/.test(k));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  return (
    <section className="panel">
      <div className="panel-head"><SectionTitle>Open orders</SectionTitle><span className="hint">Limit orders wait until the price reaches your limit; they expire at the end of their session.</span></div>
      <div className="scroll-thin overflow-x-auto">
        <table className="tbl">
          <thead><tr><th><T>Company</T></th><th><T>Side</T></th><th><T>Shares</T></th><th><T>Limit</T></th><th><T>Session</T></th><th /></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="l fig font-bold">{o.symbol}</td>
                <td className={o.side === "buy" ? "up" : "down"}>{o.side === "buy" ? "Buy" : "Sell"}</td>
                <td className="fig">{n0(o.quantity)}</td>
                <td className="fig">৳{n2(o.limit_price)}</td>
                <td className="fig">{fdate(o.trade_date)}</td>
                <td><button className="btn btn-sm" onClick={() => cancel(o.id)}>Cancel</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Where could the account be in a few weeks? Monte Carlo on its own daily returns, plus a per-holding model forecast. */
function Projection({ p }: { p: any }) {
  const [h, setH] = useState(20);
  const [rows, setRows] = useState<{ symbol: string; now: number; next: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const rets: number[] = (p.metrics.dailyReturns || []).map((x: any) => x.r / 100);
  const mc = useMemo(() => {
    if (rets.length < 10) return null;
    const mu = rets.reduce((a, b) => a + b, 0) / rets.length;
    const sd = stdev(rets);
    const paths = 800;
    const finals: number[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < paths; i++) {
      let v = p.equity;
      for (let k = 0; k < h; k++) {
        const z = Math.sqrt(-2 * Math.log(Math.max(rnd(), 1e-9))) * Math.cos(2 * Math.PI * rnd());
        v *= 1 + mu + sd * z;
      }
      finals.push(v);
    }
    finals.sort((a, b) => a - b);
    const q = (t: number) => finals[Math.floor(t * (finals.length - 1))];
    return { p5: q(0.05), p50: q(0.5), p95: q(0.95), lossChance: finals.filter((f) => f < p.equity).length / finals.length };
  }, [rets, h, p.equity]);

  async function byHolding() {
    setBusy(true);
    try {
      const held = p.holdings.filter((x: any) => x.qty > 0);
      const out = [];
      for (const x of held) {
        const hist = await api<{ rows: { c: number }[] }>(`/api/company/${encodeURIComponent(x.symbol)}/history?from=${new Date(Date.now() - 500 * 86400000).toISOString().slice(0, 10)}`);
        const f = runModel("holt", hist.rows.map((r) => r.c), h);
        out.push({ symbol: x.symbol, now: x.value, next: x.qty * (f.values[f.values.length - 1] || x.price) });
      }
      setRows(out);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const total = rows ? rows.reduce((a, r) => a + r.next, 0) + p.cash : null;
  return (
    <section className="panel">
      <div className="panel-head">
        <SectionTitle>Projection</SectionTitle>
        <Seg<string> label="Horizon" value={String(h)} onChange={(v) => { setH(Number(v)); setRows(null); }} options={["5", "20", "60"].map((x) => ({ v: x, label: `${x} sessions` }))} />
      </div>
      <div className="flex flex-col gap-4 p-4">
        {mc ? (
          <div>
            <p className="text-sm text-muted">800 simulated futures based on how your account has moved so far:</p>
            <div className="mt-2 grid grid-cols-3 gap-3">
              <Stat label="Bad case (5%)" value={<span className="down">{tk(mc.p5, 0)}</span>} />
              <Stat label="Middle" value={tk(mc.p50, 0)} />
              <Stat label="Good case (95%)" value={<span className="up">{tk(mc.p95, 0)}</span>} />
            </div>
            <p className="hint mt-2">Chance of being below today's value after {h} sessions: {(mc.lossChance * 100).toFixed(0)}%.</p>
          </div>
        ) : (
          <p className="text-sm text-muted">The simulation needs at least 10 sessions of account history.</p>
        )}
        <div className="border-t border-line pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted">Or forecast each holding with Holt's trend model.</p>
            <button className="btn btn-sm" onClick={byHolding} disabled={busy || !p.holdings.some((x: any) => x.qty > 0)}><Icon name="forecast" size={15} />{busy ? "Working…" : "Forecast holdings"}</button>
          </div>
          {rows && (
            <table className="tbl mt-2">
              <thead><tr><th><T>Company</T></th><th><T>Now</T></th><th>In {h} sessions</th><th><T>Change</T></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.symbol}><td className="l fig font-bold">{r.symbol}</td><td className="fig">{tk(r.now, 0)}</td><td className="fig">{tk(r.next, 0)}</td><td className={`fig ${tone(r.next - r.now)}`}>{pct(((r.next - r.now) / r.now) * 100)}</td></tr>
                ))}
                <tr className="font-bold"><td className="l">Total incl. cash</td><td className="fig">{tk(p.equity, 0)}</td><td className="fig">{tk(total, 0)}</td><td className={`fig ${tone((total || 0) - p.equity)}`}>{pct((((total || 0) - p.equity) / p.equity) * 100)}</td></tr>
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

function AdjustBalance({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [dir, setDir] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [d, setD] = useState(dhakaToday());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const a = Number(amount.replace(/,/g, ""));
      await api("/api/balance", { body: { amount: dir === "add" ? a : -a, date: d, note } });
      toast("Balance updated and noted in your journal.");
      globalMutate((k) => typeof k === "string" && /\/api\/(portfolio|ledger)/.test(k));
      setAmount("");
      setNote("");
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Adjust balance">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">The money is fictional, so you can add or remove it, but every change is written to your journal and shown in your report. Returns are measured so that added money does not count as profit.</p>
        <Seg<"add" | "remove"> label="Direction" value={dir} onChange={setDir} options={[{ v: "add", label: "Add money" }, { v: "remove", label: "Take money out" }]} />
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="amt">Amount (৳)</label><input id="amt" className="input fig" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div><label className="label" htmlFor="adate">Date</label><input id="adate" type="date" className="input" value={d} onChange={(e) => setD(e.target.value)} max={dhakaToday()} /></div>
        </div>
        <div><label className="label" htmlFor="anote">Reason</label><input id="anote" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Instructor added ৳2 lakh for the second phase" /></div>
        <button className="btn btn-primary" onClick={save} disabled={busy || !Number(amount) || note.trim().length < 3}>{busy ? "Saving…" : "Save change"}</button>
      </div>
    </Modal>
  );
}

function CorporateAction({ open, onClose, holdings }: { open: boolean; onClose: () => void; holdings: string[] }) {
  const [how, setHow] = useState<"record" | "manual">("record");
  const [kind, setKind] = useState<"dividend" | "bonus">("dividend");
  const [symbol, setSymbol] = useState("");
  const [amount, setAmount] = useState("");
  const [d, setD] = useState(dhakaToday());
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const sym = symbol || holdings[0];
      if (how === "record") {
        await api("/api/corporate-actions", { body: { symbol: sym, recordDate: d, cashPerShare: kind === "dividend" ? Number(amount) : 0, stockPct: kind === "bonus" ? Number(amount) : 0, forEveryone: false } });
        toast("Saved. It is credited automatically if you held settled shares on the record date.");
      } else {
        await api("/api/corporate-action", { body: { kind, symbol: sym, amount: Number(amount), date: d } });
        toast(kind === "dividend" ? "Cash dividend recorded." : "Bonus shares added.");
      }
      globalMutate((k) => typeof k === "string" && /\/api\/(portfolio|ledger|positions|corporate-actions)/.test(k));
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Record a dividend or bonus">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Dividends announced on DSE are picked up and credited automatically. Add one here if it is missing. With a record date, Stock Kini checks you held settled shares on that day; if you sold before it, nothing is credited.
        </p>
        <Seg<"record" | "manual"> label="How" value={how} onChange={setHow} options={[{ v: "record", label: "By record date (checked)" }, { v: "manual", label: "Credit directly" }]} />
        <Seg<"dividend" | "bonus"> label="Kind" value={kind} onChange={setKind} options={[{ v: "dividend", label: "Cash dividend" }, { v: "bonus", label: "Stock dividend (bonus)" }]} />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="cs">Company</label>
            {how === "manual" ? (
              <select id="cs" className="select" value={symbol || holdings[0] || ""} onChange={(e) => setSymbol(e.target.value)}>
                {holdings.map((h) => <option key={h}>{h}</option>)}
              </select>
            ) : (
              <input id="cs" className="input fig" list="cs-hold" value={symbol} placeholder={holdings[0] || "GP"} onChange={(e) => setSymbol(e.target.value.toUpperCase())} />
            )}
            <datalist id="cs-hold">{holdings.map((h) => <option key={h} value={h} />)}</datalist>
          </div>
          <div><label className="label" htmlFor="cd">Record date</label><input id="cd" type="date" className="input" value={d} onChange={(e) => setD(e.target.value)} /></div>
        </div>
        <div>
          <label className="label" htmlFor="ca">{kind === "dividend" ? "Taka per share (35% on a ৳10 face value = 3.5)" : "Bonus percent (10 = 1 new share per 10 held)"}</label>
          <input id="ca" className="input fig" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <button className="btn btn-primary" onClick={save} disabled={busy || !Number(amount) || (how === "manual" && !holdings.length) || (how === "record" && !(symbol || holdings[0]))}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </Modal>
  );
}
