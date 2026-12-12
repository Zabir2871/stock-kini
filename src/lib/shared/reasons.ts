// Turns a reasoning tag into a sentence built from the company's real numbers at the moment of the trade.
import { sma, ema, rsi, macd, bollinger, stdev, linearTrend, supportResistance, beta } from "./indicators";
import { runModel } from "./forecast";

export interface ReasonFacts {
  symbol: string;
  side: "buy" | "sell";
  price: number;
  date: string; // trade date (for past-close trades, the bars are cut at this date)
  bars: { d: string; c: number; h: number | null; l: number | null; v: number | null }[];
  dsex: { d: string; dsex: number }[];
  company: { pe?: number | null; eps?: number | null; nav?: number | null; industry?: string | null; category?: string | null; dividend_yield?: number | null; total_shares?: number | null };
  peers: { symbol: string; pe: number | null }[];
  holding?: { qty: number; avgCost: number; value: number } | null;
  portfolio?: { equity: number; cash: number; holdings: { symbol: string; industry: string | null; value: number }[] } | null;
  dividends: { record_date: string; cash_per_share: number; stock_pct: number }[];
  news: { title: string; date: string }[];
  forecast?: { model: string; horizon: number; end: number; low: number; high: number } | null;
  band?: { low: number; high: number; pct: number } | null;
  settlement: number;
}

export const REASON_TAGS: { tag: string; group: string; hint: string }[] = [
  { tag: "Technical", group: "Quick", hint: "Moving averages and RSI together" },
  { tag: "Fundamental", group: "Quick", hint: "P/E against peers and price to NAV" },
  { tag: "Value", group: "Quick", hint: "52-week range and price to NAV" },
  { tag: "Diversify", group: "Quick", hint: "Industry weight in your portfolio" },
  { tag: "Moving averages", group: "Chart", hint: "Price against SMA 20 and SMA 50" },
  { tag: "Momentum", group: "Chart", hint: "1-month and 3-month change" },
  { tag: "Trend", group: "Chart", hint: "Slope and fit of the 60-day trend line" },
  { tag: "Breakout", group: "Chart", hint: "Price against the 20-day high and low" },
  { tag: "Support/resistance", group: "Chart", hint: "Nearest support and resistance" },
  { tag: "RSI", group: "Chart", hint: "Overbought or oversold" },
  { tag: "MACD", group: "Chart", hint: "MACD against its signal line" },
  { tag: "Bollinger bands", group: "Chart", hint: "Where the price sits in the bands" },
  { tag: "Volume", group: "Chart", hint: "Today's volume against the 20-day average" },
  { tag: "Valuation (P/E)", group: "Company", hint: "P/E against industry peers" },
  { tag: "Book value", group: "Company", hint: "Price to NAV" },
  { tag: "52-week range", group: "Company", hint: "Distance from the year's high and low" },
  { tag: "Dividend", group: "Company", hint: "Recent dividends and yield" },
  { tag: "News", group: "Company", hint: "Latest DSE announcement" },
  { tag: "Category", group: "Company", hint: "DSE category and settlement" },
  { tag: "Forecast", group: "Outlook", hint: "Model forecast for the coming sessions" },
  { tag: "Market trend", group: "Outlook", hint: "Where DSEX has been heading" },
  { tag: "Relative strength", group: "Outlook", hint: "Stock against DSEX over 3 months" },
  { tag: "Risk", group: "Outlook", hint: "Volatility and beta" },
  { tag: "Liquidity", group: "Outlook", hint: "Average daily turnover" },
  { tag: "Diversification", group: "My portfolio", hint: "Industry weight in your portfolio" },
  { tag: "Position size", group: "My portfolio", hint: "Share of your portfolio after this trade" },
  { tag: "Take profit", group: "My portfolio", hint: "Gain on your average cost" },
  { tag: "Cut loss", group: "My portfolio", hint: "Loss on your average cost" },
];

const tk = (v: number) => `৳${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pc = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)}%`;
const last = <T,>(a: (T | null)[]) => {
  for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i] as T;
  return null;
};

export function buildReason(tag: string, f: ReasonFacts): string {
  const bars = f.bars.filter((b) => b.d <= f.date && b.c > 0);
  const c = bars.map((b) => b.c);
  const px = f.price || c[c.length - 1] || 0;
  const ago = (n: number) => (c.length > n ? c[c.length - 1 - n] : null);
  const buying = f.side === "buy";
  const S = f.symbol;
  if (!px) return `${S}: no price data.`;

  const combo = (...t: string[]) => t.map((x) => buildReason(x, f)).filter(Boolean).join(" ");
  switch (tag) {
    case "Technical":
      return combo("Moving averages", "RSI");
    case "Fundamental":
      return combo("Valuation (P/E)", "Book value");
    case "Value":
      return combo("52-week range", "Book value");
    case "Diversify":
      return buildReason("Diversification", f);
    case "Moving averages": {
      const s20 = last(sma(c, 20)), s50 = last(sma(c, 50));
      if (!s20) return `${S} has too little history for moving averages.`;
      const pos = (m: number) => `${px >= m ? "above" : "below"} its ${m === s20 ? "20" : "50"}-day average (${tk(m)}, ${pc(((px - m) / m) * 100)})`;
      const cross = s50 ? (s20 > s50 ? "The 20-day average is above the 50-day, a short-term uptrend." : "The 20-day average is below the 50-day, a short-term downtrend.") : "";
      return `At ${tk(px)}, ${S} trades ${pos(s20)}${s50 ? ` and ${pos(s50)}` : ""}. ${cross}`.trim();
    }
    case "Momentum": {
      const m1 = ago(21), m3 = ago(63);
      return `${S} has moved ${m1 ? pc(((px - m1) / m1) * 100) : "n/a"} over the last month and ${m3 ? pc(((px - m3) / m3) * 100) : "n/a"} over three months${buying ? (m1 && px > m1 ? ", so the momentum is positive." : ", so I am buying against recent weakness.") : m1 && px < m1 ? ", and the momentum has turned negative." : "."}`;
    }
    case "Trend": {
      const w = c.slice(-60);
      if (w.length < 20) return `${S} has too little history for a trend line.`;
      const t = linearTrend(w);
      const perMonth = (t.slope * 21 * 100) / (w.reduce((a, b) => a + b, 0) / w.length);
      return `The 60-session trend line rises ${pc(perMonth)} a month with R² ${t.r2.toFixed(2)} (${t.r2 > 0.6 ? "a clear trend" : t.r2 > 0.3 ? "a loose trend" : "mostly sideways"}).`.replace("rises -", "falls -").replace("rises +", "rises ");
    }
    case "Breakout": {
      const prior = bars.slice(-21, -1);
      if (prior.length < 10) return `${S} has too little history to judge a breakout.`;
      const hi = Math.max(...prior.map((b) => b.h || b.c)), lo = Math.min(...prior.map((b) => b.l || b.c));
      if (px > hi) return `${S} at ${tk(px)} broke above its 20-day high of ${tk(hi)}, a breakout signal.`;
      if (px < lo) return `${S} at ${tk(px)} fell below its 20-day low of ${tk(lo)}, a breakdown signal.`;
      return `${S} is still inside its 20-day range of ${tk(lo)} to ${tk(hi)}; no breakout yet.`;
    }
    case "Support/resistance": {
      const sr = supportResistance(bars.map((b) => b.h || b.c), bars.map((b) => b.l || b.c), 90);
      const sup = sr.support.filter((x) => x < px).sort((a, b) => b - a)[0];
      const res = sr.resistance.filter((x) => x > px).sort((a, b) => a - b)[0];
      return `Nearest support is ${sup ? `${tk(sup)} (${pc(((sup - px) / px) * 100)})` : "not visible in 90 sessions"} and resistance ${res ? `${tk(res)} (${pc(((res - px) / px) * 100)})` : "not visible in 90 sessions"}.${sup && res ? ` Reward-to-risk from here is about ${((res - px) / Math.max(0.01, px - sup)).toFixed(1)} to 1.` : ""}`;
    }
    case "RSI": {
      const r = last(rsi(c, 14));
      if (r == null) return `${S} has too little history for RSI.`;
      return `RSI(14) is ${r.toFixed(1)}: ${r >= 70 ? "overbought, a pull-back is common from here" : r <= 30 ? "oversold, a rebound is common from here" : "neutral"}.`;
    }
    case "MACD": {
      const m = macd(c);
      const l = last(m.line), s = last(m.signal), h = last(m.hist);
      if (l == null || s == null) return `${S} has too little history for MACD.`;
      return `MACD (${l.toFixed(2)}) is ${l > s ? "above" : "below"} its signal line (${s.toFixed(2)}), ${l > s ? "bullish" : "bearish"} momentum${h != null ? `, histogram ${h > 0 ? "positive" : "negative"}` : ""}.`;
    }
    case "Bollinger bands": {
      const b = bollinger(c);
      const u = last(b.upper), lo = last(b.lower);
      if (u == null || lo == null) return `${S} has too little history for Bollinger bands.`;
      const p = ((px - lo) / (u - lo || 1)) * 100;
      return `Price is at ${p.toFixed(0)}% of its Bollinger band (${tk(lo)} to ${tk(u)}); ${p > 90 ? "stretched near the top" : p < 10 ? "stretched near the bottom" : "inside the normal range"}.`;
    }
    case "Volume": {
      const v = bars.map((b) => b.v || 0);
      const avg = v.slice(-21, -1).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(20, v.length - 1));
      const today = v[v.length - 1] || 0;
      return `Latest volume ${today.toLocaleString("en-IN")} shares is ${avg ? (today / avg).toFixed(1) : "—"}× the 20-day average of ${Math.round(avg).toLocaleString("en-IN")}${avg && today > 1.5 * avg ? ", showing strong interest." : "."}`;
    }
    case "Valuation (P/E)": {
      const pes = f.peers.map((p) => p.pe).filter((x): x is number => x != null && x > 0).sort((a, b) => a - b);
      const med = pes.length ? pes[Math.floor(pes.length / 2)] : null;
      const pe = f.company.pe;
      if (!pe) return `${S}'s P/E is not available.`;
      return `${S} trades at a P/E of ${pe.toFixed(1)}${med ? ` against a median of ${med.toFixed(1)} for ${pes.length} ${f.company.industry || "industry"} peers, ${pe < med ? "cheaper" : "more expensive"} than the group` : ""}${f.company.eps ? ` (EPS ${tk(f.company.eps)})` : ""}.`;
    }
    case "Book value": {
      if (!f.company.nav) return `${S}'s NAV per share is not available.`;
      const r = px / f.company.nav;
      return `Price is ${r.toFixed(2)}× NAV per share (${tk(f.company.nav)})${r < 1 ? ", below book value" : ""}.`;
    }
    case "52-week range": {
      const y = bars.slice(-250);
      const hi = Math.max(...y.map((b) => b.h || b.c)), lo = Math.min(...y.map((b) => b.l || b.c));
      return `${S} is ${pc(((px - hi) / hi) * 100)} from its 52-week high of ${tk(hi)} and ${pc(((px - lo) / lo) * 100)} above its low of ${tk(lo)}.`;
    }
    case "Dividend": {
      const ds = [...f.dividends].sort((a, b) => b.record_date.localeCompare(a.record_date));
      const yearAgo = new Date(Date.parse(f.date) - 365 * 86400000).toISOString().slice(0, 10);
      const yearCash = ds.filter((d) => d.record_date > yearAgo && d.record_date <= f.date).reduce((a, d) => a + d.cash_per_share, 0);
      const upcoming = ds.find((d) => d.record_date > f.date);
      const parts = [];
      if (yearCash) parts.push(`paid ${tk(yearCash)} per share in cash over the last year, a ${((yearCash / px) * 100).toFixed(1)}% yield at this price`);
      else if (f.company.dividend_yield) parts.push(`has a dividend yield of ${f.company.dividend_yield.toFixed(1)}%`);
      if (upcoming) parts.push(`has a record date on ${upcoming.record_date} (${upcoming.cash_per_share ? `${tk(upcoming.cash_per_share)} cash` : ""}${upcoming.cash_per_share && upcoming.stock_pct ? " + " : ""}${upcoming.stock_pct ? `${upcoming.stock_pct}% stock` : ""}); shares must be bought ${f.settlement} trading days before to qualify`);
      return parts.length ? `${S} ${parts.join(" and ")}.` : `No dividend for ${S} is recorded in Stock Kini yet.`;
    }
    case "News": {
      const n = f.news[0];
      return n ? `Latest DSE announcement (${n.date.slice(0, 10)}): “${n.title.slice(0, 160)}”.` : `No recent DSE announcement for ${S}.`;
    }
    case "Category": {
      const cat = f.company.category;
      return cat ? `${S} is in DSE category ${cat}; bought shares settle in T+${f.settlement}${cat === "Z" ? ", and Z shares carry extra risk" : ""}.` : `${S}'s DSE category is not loaded.`;
    }
    case "Forecast": {
      if (f.forecast) return `My ${f.forecast.model} forecast puts ${S} at ${tk(f.forecast.end)} in ${f.forecast.horizon} sessions (${pc(((f.forecast.end - px) / px) * 100)}), 95% range ${tk(f.forecast.low)} to ${tk(f.forecast.high)}.`;
      if (c.length < 40) return `${S} has too little history to forecast.`;
      const o = runModel("holt", c, 10);
      const e = o.values[9];
      return `Holt's trend model forecasts ${tk(e)} in 10 sessions (${pc(((e - px) / px) * 100)}), 95% range ${tk(o.lo[9])} to ${tk(o.hi[9])}.`;
    }
    case "Market trend": {
      const d = f.dsex.filter((x) => x.d <= f.date);
      if (d.length < 22) return "DSEX history is too short to judge the market trend.";
      const n = d[d.length - 1].dsex, m1 = d[d.length - 22].dsex, m3 = d[Math.max(0, d.length - 64)].dsex;
      return `DSEX is at ${n.toFixed(0)}, ${pc(((n - m1) / m1) * 100)} over one month and ${pc(((n - m3) / m3) * 100)} over three; the broad market is ${n > m1 ? "rising" : "falling"}.`;
    }
    case "Relative strength": {
      const dm = new Map(f.dsex.map((x) => [x.d, x.dsex]));
      const w = bars.slice(-64).filter((b) => dm.has(b.d));
      if (w.length < 20) return "Not enough overlapping data to compare with DSEX.";
      const sr = (w[w.length - 1].c / w[0].c - 1) * 100, mr = (dm.get(w[w.length - 1].d)! / dm.get(w[0].d)! - 1) * 100;
      return `Over three months ${S} moved ${pc(sr)} against ${pc(mr)} for DSEX, ${sr > mr ? "outperforming" : "underperforming"} the market by ${Math.abs(sr - mr).toFixed(1)} points.`;
    }
    case "Risk": {
      const r: number[] = [];
      for (let i = Math.max(1, c.length - 250); i < c.length; i++) r.push(c[i] / c[i - 1] - 1);
      const dm = new Map(f.dsex.map((x) => [x.d, x.dsex]));
      const pairs: [number, number][] = [];
      for (let i = Math.max(1, bars.length - 250); i < bars.length; i++) {
        const a = dm.get(bars[i - 1].d), b = dm.get(bars[i].d);
        if (a && b) pairs.push([bars[i].c / bars[i - 1].c - 1, b / a - 1]);
      }
      const be = beta(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
      return `Annual volatility is ${(stdev(r) * Math.sqrt(245) * 100).toFixed(1)}%${be != null ? ` and beta against DSEX is ${be.toFixed(2)} (${be > 1.1 ? "swings more than the market" : be < 0.9 ? "steadier than the market" : "moves with the market"})` : ""}.`;
    }
    case "Liquidity": {
      const v = bars.slice(-20);
      const tv = v.reduce((a, b) => a + (b.v || 0) * b.c, 0) / Math.max(1, v.length);
      return `${S} trades about ৳${(tv / 1e5).toFixed(1)} lakh a day on average over 20 sessions, ${tv > 1e7 ? "easy to enter and exit" : tv > 1e6 ? "reasonably liquid" : "thin, so large orders may be hard to fill"}.`;
    }
    case "Diversification": {
      const p = f.portfolio;
      if (!p || !p.equity) return `This adds ${f.company.industry || "a new industry"} to my portfolio.`;
      const ind = f.company.industry;
      const w = p.holdings.filter((h) => h.industry && h.industry === ind).reduce((a, h) => a + h.value, 0);
      const inds = new Set(p.holdings.map((h) => h.industry).filter(Boolean)).size;
      return `${ind || "This industry"} is ${((w / p.equity) * 100).toFixed(1)}% of my portfolio today across ${inds} industries; ${buying ? (w ? "this adds to it" : "this adds a new industry") : "selling reduces that exposure"}.`;
    }
    case "Position size": {
      const p = f.portfolio;
      if (!p || !p.equity) return "";
      const cur = f.holding?.value || 0;
      return `${S} is ${((cur / p.equity) * 100).toFixed(1)}% of my portfolio now; cash is ${((p.cash / p.equity) * 100).toFixed(1)}% of the total.`;
    }
    case "Take profit":
    case "Cut loss": {
      const h = f.holding;
      if (!h || !h.qty) return `I do not hold ${S} yet.`;
      const g = ((px - h.avgCost) / h.avgCost) * 100;
      return `I hold ${h.qty.toLocaleString("en-IN")} shares at an average cost of ${tk(h.avgCost)}; at ${tk(px)} that is ${pc(g)} (${g >= 0 ? "gain" : "loss"} of ${tk(Math.abs((px - h.avgCost) * h.qty))}).${tag === "Take profit" ? " Locking in the gain." : " Limiting the loss."}`;
    }
  }
  return "";
}
