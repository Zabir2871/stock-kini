"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, api, toast, downloadBlob } from "@/lib/client";
import { useLive } from "@/lib/live";
import { CompanyLogo } from "../CompanyLogo";
import { Icon } from "../Icon";
import { CategoryBadge, Seg, Skeleton, Empty, Stat } from "../ui";
import { PriceChart, type Bar } from "./PriceChart";
import { Analytics } from "./Analytics";
import { ForecastPanel } from "./ForecastPanel";
import { TradeTicket } from "./TradeTicket";
import { RecordTable, Shareholding, EpsChart } from "./Fundamentals";
import type { ChartHandle } from "../Chart";
import { n2, n0, pct, tone, mn, short, date as fdate, dateTime, tk } from "@/lib/shared/format";

type Tab = "chart" | "analysis" | "forecast" | "fundamentals" | "news" | "mine";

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

  const row = live?.board.find((r) => r.symbol === symbol);
  const quote = row ? { ltp: row.ltp, close: row.close, ycp: row.ycp, volume: row.volume, high: row.high, low: row.low, change: row.change, changePct: row.changePct, valueMn: row.valueMn, trades: row.trades, open: row.open } : data?.quote ? { ...data.quote, changePct: data.quote.change_pct, valueMn: data.quote.value_mn } : null;
  const bars = hist?.rows || [];
  const presetBar = presetDate ? bars.find((b) => b.d === presetDate) : null;

  const { data: led } = useApi<{ entries: any[] }>("/api/ledger");
  const myTrades = useMemo(() => (led?.entries || []).filter((e) => e.symbol === symbol), [led, symbol]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "b") setTicket("buy");
      else if (e.key === "s") setTicket("sell");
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
          <button className="btn btn-buy flex-1 sm:flex-none" onClick={() => setTicket("buy")}><Icon name="buy" size={16} />Buy <span className="kbd ml-1 hidden border-white/40 bg-transparent text-white lg:inline-grid">B</span></button>
          <button className="btn btn-sell flex-1 sm:flex-none" onClick={() => setTicket("sell")}><Icon name="sell" size={16} />Sell <span className="kbd ml-1 hidden border-white/40 bg-transparent text-white lg:inline-grid">S</span></button>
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
          { v: "fundamentals", label: <><Icon name="report" size={15} />Fundamentals</> },
          { v: "news", label: <><Icon name="note" size={15} />News</> },
          { v: "mine", label: <><Icon name="wallet" size={15} />My trades & notes</> },
        ]}
      />

      {!hist ? (
        <Skeleton h={480} />
      ) : tab === "chart" ? (
        bars.length ? (
          <section className="panel">
            <PriceChart
              ref={chartRef}
              bars={bars}
              dsex={hist.dsex}
              markDate={presetDate}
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
        <Analytics bars={bars} dsex={hist.dsex} />
      ) : tab === "forecast" ? (
        <ForecastPanel
          symbol={symbol}
          bars={bars}
          onUse={(f) => {
            setCtx((x) => ({ ...x, ...f }));
            setTicket("buy");
            toast("Forecast attached. It will be saved with your trade.", "info");
          }}
        />
      ) : tab === "fundamentals" ? (
        <Fundamentals c={c} d={d} peers={data.peers} price={price} onRefresh={async () => { try { await api(`/api/company/${encodeURIComponent(symbol)}/refresh`, { method: "POST" }); toast("Profile refreshed from DSE."); mutate(); } catch (e) { toast((e as Error).message, "error"); } }} />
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
        extraContext={ctx}
      />
    </div>
  );
}

function RangeBox({ label, lo, hi, at, accent }: { label: string; lo?: number | null; hi?: number | null; at?: number | null; accent?: boolean }) {
  const posn = lo != null && hi != null && at != null && hi > lo ? Math.max(0, Math.min(100, ((at - lo) / (hi - lo)) * 100)) : null;
  return (
    <div className="panel px-3 py-2.5">
      <div className="stat-label">{label}</div>
      <div className="relative my-2 h-1.5 rounded-full bg-surface-2">
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${posn ?? 0}%`, background: accent ? "var(--accent)" : "var(--line-strong)" }} />
        {posn != null && <div className="absolute -top-1 h-3.5 w-1 rounded bg-ink" style={{ left: `calc(${posn}% - 2px)` }} />}
      </div>
      <div className="fig flex justify-between text-sm"><span>{n2(lo)}</span><span>{n2(hi)}</span></div>
    </div>
  );
}

function Fundamentals({ c, d, peers, price, onRefresh }: { c: any; d: any; peers: any[]; price: number | null; onRefresh: () => void }) {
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
          <h2>Company facts</h2>
          <button className="btn btn-sm" onClick={onRefresh}><Icon name="refresh" size={15} />Refresh from DSE</button>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="stat-label">{k}</dt>
              <dd className="fig font-semibold">{k === "Website" && v !== "—" ? <a className="underline decoration-accent" href={`https://${v}`} target="_blank" rel="noreferrer">{v}</a> : v}</dd>
            </div>
          ))}
        </dl>
        {c.details_updated_at && <p className="hint px-4 pb-3">Profile from DSE, fetched {fdate(c.details_updated_at)}.</p>}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Who owns the shares</h2></div>
        <Shareholding pattern={d.sharePattern} />
      </section>
      <section className="panel lg:col-span-2">
        <div className="panel-head"><h2>Earnings per share by year</h2></div>
        <div className="p-2"><EpsChart rows={d.multiYearFinancials} /></div>
        <RecordTable rows={d.multiYearFinancials} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Dividend history</h2></div>
        <RecordTable rows={d.dividendHistory} max={12} />
      </section>
      <section className="panel lg:col-span-3">
        <div className="panel-head"><h2>Peers in {c.industry || "the same industry"}</h2></div>
        {peers?.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Company</th><th>Price</th><th>Change</th><th>P/E</th><th>Market cap</th></tr></thead>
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
        <div className="panel-head"><h2>Your trades in {symbol}</h2>{qty > 0 && price && <span className="fig text-sm">Holding {n0(qty)} · worth {tk(qty * price)}</span>}</div>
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
        <div className="panel-head"><h2>Research notes</h2></div>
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
