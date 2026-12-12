"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, api, toast, downloadBlob } from "@/lib/client";
import { useLive } from "@/lib/live";
import { CompanyLogo } from "../CompanyLogo";
import { Icon } from "../Icon";
import { CategoryBadge, Seg, Skeleton, Empty, Stat } from "../ui";
import { PriceChart, indexFrom, indexTo, type Bar } from "./PriceChart";
import { ProfitCalculator } from "./ProfitCalculator";
import { type TicketPreset } from "./TradeTicket";
import { Analytics } from "./Analytics";
import { ForecastPanel } from "./ForecastPanel";
import { TradeTicket } from "./TradeTicket";
import { RecordTable, Shareholding, EpsChart } from "./Fundamentals";
import type { ChartHandle } from "../Chart";
import { n2, n0, pct, tone, mn, short, date as fdate, dateTime, tk } from "@/lib/shared/format";
import { SectionTitle, T } from "../Tip";

type Tab = "chart" | "analysis" | "forecast" | "calc" | "fundamentals" | "news" | "mine";

const PRESETS: [string, number][] = [["1M", 1], ["3M", 3], ["6M", 6], ["1Y", 12], ["3Y", 36], ["All", 0]];
const monthsBack = (d: string, m: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCMonth(x.getUTCMonth() - m);
  return x.toISOString().slice(0, 10);
};

interface Pick {
  date: string;
  price: number;
  x: number;
  y: number;
  future: boolean;
  source: "chart" | "forecast" | "calc";
}

export function CompanyPage({ symbol }: { symbol: string }) {
  const sp = useSearchParams();
  const presetDate = sp.get("date");
  const { data, error, mutate } = useApi<any>(`/api/company/${encodeURIComponent(symbol)}`);
  const { data: hist } = useApi<{ rows: Bar[]; intraday: any[]; dsex: { d: string; dsex: number }[] }>(`/api/company/${encodeURIComponent(symbol)}/history`);
  const { data: live } = useLive();
  const [tab, setTab] = useState<Tab>((sp.get("tab") as Tab) || "chart");
  const [ticket, setTicket] = useState<"buy" | "sell" | null>(null);
  const [ctx, setCtx] = useState<Record<string, unknown>>({});
  const chartRef = useRef<ChartHandle>(null);
  const [win, setWin] = useState<{ from: string | null; to: string | null; preset: string }>({ from: null, to: null, preset: "6M" });
  const [calc, setCalc] = useState<{ buy: string; sell: string } | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [preset, setPreset] = useState<TicketPreset | null>(null);
  const { data: acts, mutate: mutActs } = useApi<{ items: any[] }>(`/api/corporate-actions?symbol=${encodeURIComponent(symbol)}`);
  const { data: newsData } = useApi<{ items: { title: string; date: string }[] }>(`/api/company/${encodeURIComponent(symbol)}/news`);
  const { data: me } = useApi<{ user: { role: string } | null }>("/api/auth/me");
  // Reading the news also records any dividend it announces, so refresh the dividend list afterwards.
  useEffect(() => {
    if (newsData) mutActs();
  }, [newsData, mutActs]);

  /** Open the ticket for a day picked on a chart: a past day trades at its close, a future day becomes a limit order. */
  function openTrade(side: "buy" | "sell", date: string, price: number, future: boolean) {
    if (future) {
      setPreset({ type: "limit", limit: price, note: `Limit order at the forecast price ৳${price.toFixed(2)} for ${date}. A DSE limit order is valid for the next session only, so it fills only if the price gets there that day.` });
    } else {
      setPreset({ type: "historical", date, note: `Recorded at the closing price of ${date} (৳${price.toFixed(2)}).` });
    }
    setTicket(side);
  }

  const row = live?.board.find((r) => r.symbol === symbol);
  const quote = row ? { ltp: row.ltp, close: row.close, ycp: row.ycp, volume: row.volume, high: row.high, low: row.low, change: row.change, changePct: row.changePct, valueMn: row.valueMn, trades: row.trades, open: row.open } : data?.quote ? { ...data.quote, changePct: data.quote.change_pct, valueMn: data.quote.value_mn } : null;
  const bars = hist?.rows || [];
  const presetBar = presetDate ? bars.find((b) => b.d === presetDate) : null;
  const lastDay = bars[bars.length - 1]?.d || null;
  // Default window: six months up to the last stored session (or the chosen past day).
  const from = win.from ?? (lastDay ? (win.preset === "All" ? bars[0]?.d ?? null : monthsBack(presetDate || lastDay, PRESETS.find((x) => x[0] === win.preset)?.[1] ?? 6)) : null);
  const to = win.to ?? (presetDate || lastDay);
  const calcDates = calc ?? { buy: presetDate || (from && bars[indexFrom(bars, from)]?.d) || bars[0]?.d || "", sell: to || "" };
  const actions = (acts?.items || []).map((a: any) => ({ record_date: a.record_date, cash_per_share: a.cash_per_share, stock_pct: a.stock_pct }));

  const { data: led } = useApi<{ entries: any[] }>("/api/ledger");
  const myTrades = useMemo(() => (led?.entries || []).filter((e) => e.symbol === symbol), [led, symbol]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "b") {
        setPreset(null);
        setTicket("buy");
      } else if (e.key === "s") {
        setPreset(null);
        setTicket("sell");
      }
      else if (e.key === "f") setTab("forecast");
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  if (error) return <div className="panel"><Empty icon="warning" title={`Could not open ${symbol}`}>{(error as Error).message}</Empty></div>;
  if (!data) return <div className="flex flex-col gap-4"><Skeleton h={120} /><Skeleton h={480} /></div>;

  const c = data.company;
  const d = c.details || {};
  const price = quote?.ltp || quote?.close || bars[bars.length - 1]?.c || null;
  const last250 = bars.slice(-250);
  const hi52 = last250.length ? Math.max(...last250.map((b) => b.h || b.c)) : null;
  const lo52 = last250.length ? Math.min(...last250.map((b) => b.l || b.c)) : null;
  const mcap = c.total_shares && price ? c.total_shares * price : null;
  const pnav = c.nav && price ? price / c.nav : null;
  const phase = live?.state.phase || "closed";

  async function toggleWatch() {
    try {
      if (data.watching) await api(`/api/watchlist?symbol=${encodeURIComponent(symbol)}`, { method: "DELETE" });
      else await api("/api/watchlist", { body: { symbol } });
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <nav className="text-sm text-muted" aria-label="Breadcrumb">
        <Link href={presetDate ? `/market?date=${presetDate}` : "/market"} className="inline-flex items-center gap-1 hover:text-ink"><Icon name="back" size={14} />Market{presetDate ? ` on ${fdate(presetDate)}` : ""}</Link>
      </nav>

      <header className="panel flex flex-wrap items-start gap-x-6 gap-y-4 p-4">
        <div className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-auto sm:gap-4">
          <span className="sm:hidden"><CompanyLogo symbol={symbol} logo={c.logo} website={c.website} size={40} /></span>
          <span className="hidden sm:block"><CompanyLogo symbol={symbol} logo={c.logo} website={c.website} size={56} /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[2rem]">{symbol}</h1>
              <CategoryBadge c={c.category} />
              {(c.indices || []).map((i: string) => <span key={i} className="chip">{i}</span>)}
            </div>
            <p className="truncate text-muted">{c.name || "Company name not loaded yet"}{c.industry ? ` · ${c.industry}` : ""}</p>
            {data.categoryInfo && <p className="hint hidden sm:block">Category {c.category}: {data.categoryInfo}. Shares bought settle after T+{data.settlement}.</p>}
          </div>
        </div>
        <div className="flex items-baseline gap-3 sm:block sm:text-right">
          <div className="fig text-[2.4rem] font-semibold leading-none">{price ? n2(price) : "—"}</div>
          <div className={`fig text-lg ${tone(quote?.changePct)}`}>{quote?.change != null ? `${quote.change > 0 ? "+" : ""}${n2(quote.change)} (${pct(quote.changePct)})` : ""}</div>
          <div className="hint">{presetBar ? `Close on ${fdate(presetDate)}: ৳${n2(presetBar.c)}` : live?.state.updatedAt ? `Updated ${dateTime(live.state.updatedAt)}` : ""}</div>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <button className="btn btn-buy flex-1 sm:flex-none" onClick={() => { setPreset(null); setTicket("buy"); }}><Icon name="buy" size={16} />Buy <span className="kbd ml-1 hidden border-white/40 bg-transparent text-white lg:inline-grid">B</span></button>
          <button className="btn btn-sell flex-1 sm:flex-none" onClick={() => { setPreset(null); setTicket("sell"); }}><Icon name="sell" size={16} />Sell <span className="kbd ml-1 hidden border-white/40 bg-transparent text-white lg:inline-grid">S</span></button>
          <button className="btn" onClick={() => setTab("forecast")} title="Forecast"><Icon name="forecast" size={16} /><span className="hidden sm:inline">Forecast</span></button>
          <button className={`btn btn-icon ${data.watching ? "text-accent" : ""}`} onClick={toggleWatch} title={data.watching ? "Remove from watchlist" : "Add to watchlist"}><Icon name={data.watching ? "starFilled" : "star"} /></button>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <RangeBox label="Today's range" lo={quote?.low} hi={quote?.high} at={price} />
        <RangeBox label="52-week range" lo={lo52} hi={hi52} at={price} />
        <RangeBox label={`Circuit limits (±${data.band?.pct ?? "—"}%)`} lo={data.band?.low} hi={data.band?.high} at={price} accent />
        <div className="panel px-3 py-2.5"><Stat label="Volume" value={n0(quote?.volume)} sub={<span className="hint">{n0(quote?.trades)} trades</span>} /></div>
        <div className="panel px-3 py-2.5"><Stat label="Turnover" value={`৳${mn(quote?.valueMn)}`} sub={<span className="hint">YCP ৳{n2(quote?.ycp)}</span>} /></div>
        <div className="panel px-3 py-2.5"><Stat label="Market cap" value={mcap ? `৳${short(mcap)}` : "—"} sub={<span className="hint">P/E {c.pe ? n2(c.pe) : "—"} · P/NAV {pnav ? n2(pnav) : "—"}</span>} /></div>
      </section>

      <Seg<Tab>
        label="Company views"
        value={tab}
        onChange={setTab}
        options={[
          { v: "chart", label: <><Icon name="candle" size={15} />Chart</> },
          { v: "analysis", label: <><Icon name="compare" size={15} />Risk & returns</> },
          { v: "forecast", label: <><Icon name="forecast" size={15} />Forecast</> },
          { v: "calc", label: <><Icon name="calc" size={15} />Profit calculator</> },
          { v: "fundamentals", label: <><Icon name="report" size={15} />Fundamentals</> },
          { v: "news", label: <><Icon name="note" size={15} />News</> },
          { v: "mine", label: <><Icon name="wallet" size={15} />My trades & notes</> },
        ]}
      />

      {(tab === "chart" || tab === "analysis") && bars.length > 0 && (
        <div className="panel flex flex-wrap items-end gap-2 px-3 py-2" role="group" aria-label="Dates shown">
          <div className="seg" role="group" aria-label="Quick ranges">
            {PRESETS.map(([k]) => (
              <button key={k} aria-pressed={!win.from && !win.to && win.preset === k} onClick={() => setWin({ from: null, to: null, preset: k })}>{k}</button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-sm">
            <span className="text-muted">From</span>
            <input type="date" className="input w-[9.5rem]" value={from || ""} min={bars[0]?.d} max={to || lastDay || undefined} onChange={(e) => setWin({ ...win, from: e.target.value || null, preset: "" })} />
          </label>
          <label className="flex items-center gap-1.5 text-sm">
            <span className="text-muted">To</span>
            <input type="date" className="input w-[9.5rem]" value={to || ""} min={from || bars[0]?.d} max={lastDay || undefined} onChange={(e) => setWin({ ...win, to: e.target.value || null, preset: win.preset || "" })} />
          </label>
          <span className="hint ml-auto">
            {bars.slice(indexFrom(bars, from), indexTo(bars, to) + 1).length} sessions · tap a day on the chart to trade at that price
          </span>
        </div>
      )}

      {!hist ? (
        <Skeleton h={480} />
      ) : tab === "chart" ? (
        bars.length ? (
          <section className="panel">
            <PriceChart
              ref={chartRef}
              bars={bars}
              dsex={hist.dsex}
              from={from}
              to={to}
              markDate={presetDate}
              marks={calc ? [{ date: calc.buy, label: "Buy", color: "#12805c" }, { date: calc.sell, label: "Sell", color: "#c2412d" }] : []}
              onPick={(p) => setPick({ date: p.date, price: p.close, x: p.x, y: p.y, future: false, source: "chart" })}
              trades={myTrades.filter((t) => t.kind === "buy" || t.kind === "sell").map((t) => ({ date: t.trade_date, side: t.kind, price: t.price, qty: t.quantity }))}
              onSettings={(s) => setCtx((x) => ({ ...x, chart: `${s.kind}, ${s.range}, ${s.overlays.join(" + ") || "no overlays"}, lower pane ${s.lower}` }))}
            />
            <div className="flex justify-end gap-2 border-t border-line px-3 py-2">
              <button
                className="btn btn-sm"
                onClick={() => {
                  const url = chartRef.current?.png();
                  if (!url) return;
                  fetch(url).then((r) => r.blob()).then((b) => downloadBlob(b, `${symbol}-chart-${new Date().toISOString().slice(0, 10)}.png`));
                }}
              >
                <Icon name="download" size={15} />Save chart as PNG
              </button>
            </div>
          </section>
        ) : (
          <div className="panel"><Empty icon="candle" title="No price history stored for this company">The superuser can load history from the data loader.</Empty></div>
        )
      ) : tab === "analysis" ? (
        <Analytics bars={bars.slice(indexFrom(bars, from), indexTo(bars, to) + 1)} dsex={hist.dsex} />
      ) : tab === "forecast" ? (
        <ForecastPanel
          symbol={symbol}
          bars={bars}
          onUse={(f) => {
            setCtx((x) => ({ ...x, ...f }));
            setPreset(null);
            setTicket("buy");
            toast("Forecast attached. It will be saved with your trade.", "info");
          }}
          onPick={(p) => setPick({ ...p, source: "forecast" })}
          actions={actions}
          commissionPct={data.rules.commissionPct}
          settlement={data.settlement}
          dividendTaxPct={data.rules.dividendTaxPct}
        />
      ) : tab === "calc" ? (
        bars.length ? (
          <ProfitCalculator
            symbol={symbol}
            bars={bars}
            actions={actions}
            commissionPct={data.rules.commissionPct}
            minCommission={data.rules.minCommission}
            settlement={data.settlement}
            dividendTaxPct={data.rules.dividendTaxPct}
            buyDate={calcDates.buy}
            sellDate={calcDates.sell}
            onDates={(b, s2) => setCalc({ buy: b, sell: s2 })}
            onPick={(p) => setPick({ ...p, source: "calc" })}
            onTrade={(side, date, price, future) => openTrade(side, date, price, future)}
          />
        ) : (
          <div className="panel"><Empty icon="calc" title="No price history stored for this company" /></div>
        )
      ) : tab === "fundamentals" ? (
        <Fundamentals c={c} d={d} peers={data.peers} price={price} actions={acts?.items || []} admin={me?.user?.role === "admin"} onActions={() => mutActs()} onRefresh={async () => { try { await api(`/api/company/${encodeURIComponent(symbol)}/refresh`, { method: "POST" }); toast("Profile refreshed from DSE."); mutate(); } catch (e) { toast((e as Error).message, "error"); } }} />
      ) : tab === "news" ? (
        <News symbol={symbol} announcements={d.recentAnnouncements} />
      ) : (
        <Mine symbol={symbol} trades={myTrades} price={price} />
      )}

      <TradeTicket
        open={ticket !== null}
        onClose={() => setTicket(null)}
        symbol={symbol}
        side={ticket || "buy"}
        quote={quote}
        band={data.band}
        settlement={data.settlement}
        rules={data.rules}
        phase={phase}
        bars={bars}
        presetDate={presetDate}
        preset={preset}
        extraContext={ctx}
        facts={{
          symbol,
          dsex: hist?.dsex || [],
          company: c,
          peers: (data.peers || []).map((x: any) => ({ symbol: x.symbol, pe: x.pe })),
          dividends: actions,
          news: newsData?.items || [],
        }}
      />

      {pick && (
        <PickMenu
          pick={pick}
          lastDay={lastDay}
          liveDay={live?.state.tradeDate ?? null}
          marketOpen={phase === "open" || phase === "post"}
          onClose={() => setPick(null)}
          onTrade={(side, kind) => {
            const p = pick;
            setPick(null);
            if (kind === "historical") openTrade(side, p.date, p.price, false);
            else if (kind === "market") {
              setPreset({ type: "market", note: null });
              setTicket(side);
            } else openTrade(side, p.date, p.price, true);
          }}
          onCalc={(which) => {
            const cur = calcDates;
            const next = which === "buy" ? { buy: pick.date, sell: cur.sell < pick.date ? pick.date : cur.sell } : { buy: cur.buy > pick.date ? pick.date : cur.buy, sell: pick.date };
            setCalc(next);
            setPick(null);
            setTab("calc");
          }}
        />
      )}
    </div>
  );
}

function RangeBox({ label, lo, hi, at, accent }: { label: string; lo?: number | null; hi?: number | null; at?: number | null; accent?: boolean }) {
  const posn = lo != null && hi != null && at != null && hi > lo ? Math.max(0, Math.min(100, ((at - lo) / (hi - lo)) * 100)) : null;
  return (
    <div className="panel px-3 py-2.5">
      <div className="stat-label"><T>{label}</T></div>
      <div className="relative my-2 h-1.5 rounded-full bg-surface-2">
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${posn ?? 0}%`, background: accent ? "var(--accent)" : "var(--line-strong)" }} />
        {posn != null && <div className="absolute -top-1 h-3.5 w-1 rounded bg-ink" style={{ left: `calc(${posn}% - 2px)` }} />}
      </div>
      <div className="fig flex justify-between text-sm"><span>{n2(lo)}</span><span>{n2(hi)}</span></div>
    </div>
  );
}

function Fundamentals({ c, d, peers, price, onRefresh, actions, admin, onActions }: { c: any; d: any; peers: any[]; price: number | null; onRefresh: () => void; actions: any[]; admin: boolean; onActions: () => void }) {
  const facts: [string, string][] = [
    ["Industry", c.industry || "—"],
    ["Broad sector", c.sector || "—"],
    ["Category", c.category || "—"],
    ["EPS", c.eps != null ? n2(c.eps) : "—"],
    ["NAV per share", c.nav != null ? n2(c.nav) : "—"],
    ["P/E", c.pe != null ? n2(c.pe) : "—"],
    ["Dividend yield", c.dividend_yield != null ? `${n2(c.dividend_yield)}%` : "—"],
    ["Face value", c.face_value != null ? `৳${n2(c.face_value)}` : "—"],
    ["Market lot", c.market_lot != null ? n0(c.market_lot) : "—"],
    ["Paid-up capital", c.paid_up_capital ? `৳${short(c.paid_up_capital)}` : "—"],
    ["Authorised capital", c.authorized_capital ? `৳${short(c.authorized_capital)}` : "—"],
    ["Total shares", c.total_shares ? n0(c.total_shares) : "—"],
    ["Year end", c.year_end || "—"],
    ["Last AGM", c.agm_date || "—"],
    ["Listed since", c.listing_year || "—"],
    ["Website", c.website || "—"],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="panel lg:col-span-2">
        <div className="panel-head">
          <SectionTitle>Company facts</SectionTitle>
          <button className="btn btn-sm" onClick={onRefresh}><Icon name="refresh" size={15} />Refresh from DSE</button>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="stat-label"><T>{k}</T></dt>
              <dd className="fig font-semibold">{k === "Website" && v !== "—" ? <a className="underline decoration-accent" href={`https://${v}`} target="_blank" rel="noreferrer">{v}</a> : v}</dd>
            </div>
          ))}
        </dl>
        {c.details_updated_at && <p className="hint px-4 pb-3">Profile from DSE, fetched {fdate(c.details_updated_at)}.</p>}
      </section>
      <section className="panel">
        <div className="panel-head"><SectionTitle>Who owns the shares</SectionTitle></div>
        <Shareholding pattern={d.sharePattern} />
      </section>
      <section className="panel lg:col-span-2">
        <div className="panel-head"><SectionTitle>Earnings per share by year</SectionTitle></div>
        <div className="p-2"><EpsChart rows={d.multiYearFinancials} /></div>
        <RecordTable rows={d.multiYearFinancials} />
      </section>
      <section className="panel">
        <div className="panel-head"><SectionTitle>Dividend history</SectionTitle></div>
        <RecordTable rows={d.dividendHistory} max={12} />
      </section>
      <Dividends symbol={c.symbol} items={actions} admin={admin} onChange={onActions} faceValue={c.face_value} />
      <section className="panel lg:col-span-3">
        <div className="panel-head"><SectionTitle>Peers in {c.industry || "the same industry"}</SectionTitle></div>
        {peers?.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="tbl">
              <thead><tr><th><T>Company</T></th><th><T>Price</T></th><th><T>Change</T></th><th><T>P/E</T></th><th><T>Market cap</T></th></tr></thead>
              <tbody>
                {peers.map((p) => (
                  <tr key={p.symbol}>
                    <td className="l"><Link className="flex items-center gap-2" href={`/company/${encodeURIComponent(p.symbol)}`}><CompanyLogo symbol={p.symbol} logo={p.logo} size={22} /><span className="fig font-bold">{p.symbol}</span><span className="truncate text-xs text-muted">{p.name}</span></Link></td>
                    <td className="fig">{n2(p.ltp)}</td>
                    <td className={`fig ${tone(p.change_pct)}`}>{pct(p.change_pct)}</td>
                    <td className={`fig ${c.pe && p.pe ? (p.pe < c.pe ? "up" : "") : ""}`}>{p.pe ? n2(p.pe) : "—"}</td>
                    <td className="fig">{p.total_shares && p.ltp ? short(p.total_shares * p.ltp) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-4 text-sm text-muted">Peers appear once company profiles are loaded.</p>
        )}
        {price && c.pe && <p className="hint px-4 py-2">Green P/E = cheaper than {c.symbol} per Taka of earnings.</p>}
      </section>
    </div>
  );
}

function News({ symbol, announcements }: { symbol: string; announcements: any[] }) {
  const { data, isLoading } = useApi<{ items: { title: string; body: string; date: string; type: string }[] }>(`/api/company/${encodeURIComponent(symbol)}/news`);
  const items = data?.items?.length ? data.items : (announcements || []).map((a: any) => ({ title: a.summary || a.title || "", body: a.body || "", date: a.filedAt || a.date || "", type: a.type || "" }));
  if (isLoading) return <Skeleton h={300} />;
  if (!items.length) return <div className="panel"><Empty icon="note" title="No recent announcements">DSE has not published news for {symbol} recently, or the news service is unreachable.</Empty></div>;
  return (
    <section className="panel">
      <ul>
        {items.map((n: any, i: number) => (
          <li key={i} className="border-b border-line px-4 py-3 last:border-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="fig text-sm text-muted">{fdate(n.date)}</span>
              {n.type && <span className="chip">{n.type}</span>}
            </div>
            <p className="mt-1 font-bold">{n.title}</p>
            {n.body && <p className="mt-1 whitespace-pre-line text-sm text-muted">{n.body.slice(0, 700)}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Mine({ symbol, trades, price }: { symbol: string; trades: any[]; price: number | null }) {
  const { data: notes, mutate } = useApi<{ notes: any[] }>(`/api/notes?symbol=${encodeURIComponent(symbol)}`);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const qty = trades.reduce((a, t) => a + (t.kind === "buy" || t.kind === "bonus" ? t.quantity : t.kind === "sell" ? -t.quantity : 0), 0);
  async function add() {
    if (!title.trim()) return;
    try {
      await api("/api/notes", { body: { symbol, title, body } });
      setTitle("");
      setBody("");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="panel">
        <div className="panel-head"><SectionTitle>Your trades in {symbol}</SectionTitle>{qty > 0 && price && <span className="fig text-sm">Holding {n0(qty)} · worth {tk(qty * price)}</span>}</div>
        {!trades.length ? (
          <p className="p-4 text-sm text-muted">You have not traded {symbol} yet.</p>
        ) : (
          <ul>
            {trades.map((t) => (
              <li key={t.id} className="border-b border-line px-4 py-3 last:border-0">
                <div className="flex items-center gap-2">
                  <span className={`chip ${t.kind === "buy" ? "chip-up" : t.kind === "sell" ? "chip-down" : ""}`}>{t.kind}</span>
                  <span className="fig font-semibold">{n0(t.quantity)} @ ৳{n2(t.price)}</span>
                  <span className="fig ml-auto text-sm text-muted">{fdate(t.trade_date)}</span>
                </div>
                {t.rationale && <p className="mt-1.5 text-sm">{t.rationale}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <div className="panel-head"><SectionTitle>Research notes</SectionTitle></div>
        <div className="flex flex-col gap-2 border-b border-line p-4">
          <input className="input" placeholder="Note title, e.g. Q3 results look strong" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea className="textarea" rows={3} placeholder="What did you find?" value={body} onChange={(e) => setBody(e.target.value)} />
          <button className="btn self-start" onClick={add} disabled={!title.trim()}><Icon name="note" size={15} />Add note</button>
        </div>
        <ul>
          {(notes?.notes || []).map((n) => (
            <li key={n.id} className="border-b border-line px-4 py-3 last:border-0">
              <div className="flex items-baseline gap-2"><b>{n.title}</b><span className="fig ml-auto text-xs text-muted">{fdate(n.updated_at)}</span></div>
              {n.body && <p className="mt-1 whitespace-pre-line text-sm text-muted">{n.body}</p>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Menu shown after tapping a day on a chart: trade at that day's price, or use the day in the calculator. */
function PickMenu({
  pick,
  lastDay,
  liveDay,
  marketOpen,
  onClose,
  onTrade,
  onCalc,
}: {
  pick: Pick;
  lastDay: string | null;
  liveDay: string | null;
  marketOpen: boolean;
  onClose: () => void;
  onTrade: (side: "buy" | "sell", kind: "historical" | "market" | "limit") => void;
  onCalc: (which: "buy" | "sell") => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const isToday = !!liveDay && pick.date >= liveDay && marketOpen;
  const isPast = !pick.future && !!lastDay && pick.date <= lastDay && !isToday;
  return (
    <div className="fixed inset-0 z-40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-label={`Actions for ${pick.date}`}
        className="panel fixed inset-x-2 bottom-20 mx-auto max-w-md p-3 lg:bottom-6"
        style={{ boxShadow: "0 18px 50px rgba(10,20,30,.3)" }}
      >
        <div className="mb-2 flex items-start gap-2">
          <div className="flex-1">
            <div className="fig text-lg font-semibold">{fdate(pick.date)}</div>
            <div className="hint">
              {pick.future ? `Forecast price ৳${n2(pick.price)}` : isToday ? `Last price ৳${n2(pick.price)}` : `Closing price ৳${n2(pick.price)}`}
            </div>
          </div>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {isPast && (
            <>
              <button className="btn btn-buy" onClick={() => onTrade("buy", "historical")}>Buy at this close</button>
              <button className="btn btn-sell" onClick={() => onTrade("sell", "historical")}>Sell at this close</button>
            </>
          )}
          {isToday && (
            <>
              <button className="btn btn-buy" onClick={() => onTrade("buy", "market")}>Buy at market</button>
              <button className="btn btn-sell" onClick={() => onTrade("sell", "market")}>Sell at market</button>
            </>
          )}
          {(pick.future || isToday) && (
            <>
              <button className="btn" onClick={() => onTrade("buy", "limit")}>Limit buy at ৳{n2(pick.price)}</button>
              <button className="btn" onClick={() => onTrade("sell", "limit")}>Limit sell at ৳{n2(pick.price)}</button>
            </>
          )}
          {!pick.future && <button className="btn btn-sm" onClick={() => onCalc("buy")}><Icon name="calc" size={14} />Use as buy date</button>}
          <button className={`btn btn-sm ${pick.future ? "col-span-2" : ""}`} onClick={() => onCalc("sell")}><Icon name="calc" size={14} />Use as sell date</button>
        </div>
        {pick.future && <p className="hint mt-2">A limit order waits for the next DSE session and fills only if the price reaches your limit that day.</p>}
      </div>
    </div>
  );
}

/** Dividends and bonus issues by record date for one company, with a form to add one. */
function Dividends({ symbol, items, admin, onChange, faceValue }: { symbol: string; items: any[]; admin: boolean; onChange: () => void; faceValue: number | null }) {
  const [f, setF] = useState({ recordDate: "", cashPct: "", cash: "", stock: "", note: "", forEveryone: true });
  async function add() {
    try {
      const cash = f.cash ? Number(f.cash) : f.cashPct ? (Number(f.cashPct) / 100) * (faceValue || 10) : 0;
      await api("/api/corporate-actions", { body: { symbol, recordDate: f.recordDate, cashPerShare: cash, stockPct: Number(f.stock) || 0, note: f.note || undefined, forEveryone: admin ? f.forEveryone : false } });
      toast("Dividend saved. Portfolios that held settled shares on the record date are credited automatically.");
      setF({ ...f, recordDate: "", cashPct: "", cash: "", stock: "", note: "" });
      onChange();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function del(id: number) {
    try {
      await api(`/api/corporate-actions/${id}`, { method: "DELETE" });
      onChange();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  return (
    <section className="panel lg:col-span-3">
      <div className="panel-head flex-wrap">
        <SectionTitle>Dividends by record date</SectionTitle>
        <span className="hint">Credited to anyone holding settled shares on the record date; nothing if sold before it.</span>
      </div>
      {items.length ? (
        <div className="scroll-thin overflow-x-auto">
          <table className="tbl">
            <thead><tr><th><T>Record date</T></th><th><T>Cash per share</T></th><th><T>Stock (bonus)</T></th><th className="l"><T>Source</T></th><th className="l"><T>Note</T></th><th /></tr></thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id}>
                  <td className="l fig">{fdate(a.record_date)}</td>
                  <td className="fig">{a.cash_per_share ? `৳${n2(a.cash_per_share)}${faceValue ? ` (${((a.cash_per_share / faceValue) * 100).toFixed(0)}%)` : ""}` : "—"}</td>
                  <td className="fig">{a.stock_pct ? `${a.stock_pct}%` : "—"}</td>
                  <td className="l">{a.source === "dse-news" ? "DSE announcement" : a.user_id ? "Your entry" : "Superuser"}</td>
                  <td className="l max-w-[24rem] truncate text-xs text-muted" title={a.note || ""}>{a.note || ""}</td>
                  <td>{(admin || a.user_id) && <button className="btn btn-ghost btn-icon btn-sm" title="Remove" onClick={() => del(a.id)}><Icon name="trash" size={14} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="p-4 text-sm text-muted">No dividends recorded yet. Stock Kini reads them from DSE announcements (open the News tab or ask the superuser to scan), or add one below.</p>
      )}
      <div className="grid gap-2 border-t border-line p-4 sm:grid-cols-6">
        <div className="sm:col-span-2"><label className="label">Record date</label><input type="date" className="input" value={f.recordDate} onChange={(e) => setF({ ...f, recordDate: e.target.value })} /></div>
        <div><label className="label">Cash % of face</label><input className="input fig" inputMode="decimal" placeholder="e.g. 35" value={f.cashPct} onChange={(e) => setF({ ...f, cashPct: e.target.value, cash: "" })} /></div>
        <div><label className="label">or ৳ per share</label><input className="input fig" inputMode="decimal" value={f.cash} onChange={(e) => setF({ ...f, cash: e.target.value, cashPct: "" })} /></div>
        <div><label className="label">Stock %</label><input className="input fig" inputMode="decimal" placeholder="e.g. 10" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></div>
        <div className="flex items-end"><button className="btn btn-primary w-full" disabled={!f.recordDate || (!f.cash && !f.cashPct && !f.stock)} onClick={add}>Add</button></div>
        <div className="sm:col-span-6 flex flex-wrap items-center gap-3">
          <input className="input flex-1" placeholder="Note (optional), e.g. Final dividend for FY2026" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          {admin ? (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={f.forEveryone} onChange={(e) => setF({ ...f, forEveryone: e.target.checked })} />Apply to every account</label>
          ) : (
            <span className="hint">Your entry applies to your account only.</span>
          )}
        </div>
      </div>
    </section>
  );
}
