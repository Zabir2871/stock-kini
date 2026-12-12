import "server-only";
import { q } from "./db";
import { getRules, liveState } from "./market";
import { loadLedger, validateLedger } from "./trading";
import { sortLedger, tradingDaysBetween, type LedgerEntry } from "./shared/ledger";
import { settlementFor, dhakaToday } from "./shared/rules";
import { stdev, beta as betaOf, drawdown } from "./shared/indicators";

export interface Holding {
  symbol: string;
  name: string | null;
  industry: string | null;
  sector: string | null;
  category: string | null;
  logo: string | null;
  website: string | null;
  qty: number;
  sellable: number;
  avgCost: number;
  cost: number;
  price: number;
  dayChangePct: number | null;
  value: number;
  unrealized: number;
  unrealizedPct: number;
  realized: number;
  dividends: number;
  weight: number;
  firstBuy: string | null;
}

export interface CurvePoint {
  date: string;
  equity: number;
  cash: number;
  invested: number; // market value of shares
  contributions: number;
  dsex: number | null;
}

export async function computePortfolio(userId: number) {
  const rules = await getRules();
  const entries = await loadLedger(userId);
  const rep = await validateLedger(entries, rules, userId);
  const live = await liveState();
  const today = dhakaToday();

  const syms = [...rep.positions.keys()];
  const companies = syms.length
    ? await q<any>("SELECT symbol, name, industry, sector, category, COALESCE(logo_override, logo_url) AS logo, website FROM companies WHERE symbol = ANY($1)", [syms])
    : [];
  const cmap = new Map(companies.map((c) => [c.symbol, c]));
  const quotes = syms.length
    ? await q<{ symbol: string; ltp: number; close: number; change_pct: number }>("SELECT symbol, ltp, close, change_pct FROM live_quotes WHERE symbol = ANY($1)", [syms])
    : [];
  const qmap = new Map(quotes.map((x) => [x.symbol, x]));
  const lastClose = syms.length
    ? await q<{ symbol: string; close: number }>(
        `SELECT DISTINCT ON (symbol) symbol, close FROM daily_prices WHERE symbol = ANY($1) AND close > 0 ORDER BY symbol, date DESC`,
        [syms]
      )
    : [];
  const lmap = new Map(lastClose.map((x) => [x.symbol, x.close]));

  const cal = (await q<{ d: string }>("SELECT DISTINCT date::text AS d FROM daily_prices ORDER BY d")).map((r) => r.d);

  let invested = 0;
  const holdings: Holding[] = [];
  for (const p of rep.positions.values()) {
    if (p.qty <= 0 && !p.realized && !p.dividends) continue;
    const qt = qmap.get(p.symbol);
    const price = (qt?.ltp && qt.ltp > 0 ? qt.ltp : qt?.close) || lmap.get(p.symbol) || 0;
    const c = cmap.get(p.symbol) || {};
    const t = settlementFor(rules, c.category);
    const sellable = p.lots.reduce((a, l) => a + (tradingDaysBetween(cal, l.date, today) >= t ? l.qty : 0), 0);
    const value = p.qty * price;
    invested += value;
    holdings.push({
      symbol: p.symbol,
      name: c.name ?? null,
      industry: c.industry ?? null,
      sector: c.sector ?? null,
      category: c.category ?? null,
      logo: c.logo ?? null,
      website: c.website ?? null,
      qty: p.qty,
      sellable: rules.enforceSettlement ? sellable : p.qty,
      avgCost: p.qty ? p.cost / p.qty : 0,
      cost: p.cost,
      price,
      dayChangePct: qt?.change_pct ?? null,
      value,
      unrealized: value - p.cost,
      unrealizedPct: p.cost ? ((value - p.cost) / p.cost) * 100 : 0,
      realized: p.realized,
      dividends: p.dividends,
      weight: 0,
      firstBuy: p.firstBuy,
    });
  }
  const equity = rep.cash + invested;
  holdings.forEach((h) => (h.weight = equity ? (h.value / equity) * 100 : 0));
  holdings.sort((a, b) => b.value - a.value);

  const curve = await equityCurve([...entries, ...rep.autoEntries], today, live.tradeDate ? { date: live.tradeDate, equity, cash: rep.cash, invested } : null);
  const metrics = performance(curve, rules.riskFreePct);
  const unrealized = holdings.reduce((a, h) => a + h.unrealized, 0);

  const openOrders = await q(
    `SELECT id, symbol, side, order_type, quantity, limit_price, trade_date::text, placed_at, rationale FROM orders WHERE user_id = $1 AND status = 'open' ORDER BY placed_at DESC`,
    [userId]
  );

  return {
    asOf: new Date().toISOString(),
    cash: rep.cash,
    invested,
    equity,
    contributions: rep.contributions,
    profit: equity - rep.contributions,
    returnPct: rep.contributions ? ((equity - rep.contributions) / rep.contributions) * 100 : 0,
    realized: rep.realized,
    unrealized,
    dividends: rep.dividends,
    feesPaid: rep.feesPaid,
    holdings,
    closed: rep.closed,
    curve,
    metrics,
    openOrders,
    ledgerErrors: rep.errors,
    autoDividends: rep.autoEntries,
    entries: entries.length,
  };
}

async function equityCurve(entries: LedgerEntry[], today: string, livePoint: { date: string; equity: number; cash: number; invested: number } | null): Promise<CurvePoint[]> {
  const sorted = sortLedger(entries);
  if (!sorted.length) return [];
  const start = sorted[0].trade_date;
  const symbols = [...new Set(sorted.map((e) => e.symbol).filter(Boolean))] as string[];
  const days = (await q<{ d: string }>("SELECT DISTINCT date::text AS d FROM daily_prices WHERE date >= $1 ORDER BY d", [start])).map((r) => r.d);
  if (!days.includes(start)) days.unshift(start);
  days.sort();
  const prices = symbols.length
    ? await q<{ symbol: string; date: string; close: number }>(
        "SELECT symbol, date::text, close FROM daily_prices WHERE symbol = ANY($1) AND date >= ($2::date - 30) AND close > 0 ORDER BY date",
        [symbols, start]
      )
    : [];
  const idx = await q<{ date: string; dsex: number }>("SELECT date::text, dsex FROM index_daily WHERE date >= ($1::date - 30) AND dsex > 0 ORDER BY date", [start]);

  const byDay = new Map<string, Map<string, number>>();
  for (const p of prices) {
    if (!byDay.has(p.date)) byDay.set(p.date, new Map());
    byDay.get(p.date)!.set(p.symbol, p.close);
  }
  const allDates = [...new Set([...byDay.keys(), ...days])].sort();
  const lastPx = new Map<string, number>();
  const pxAt = new Map<string, Map<string, number>>();
  for (const d of allDates) {
    byDay.get(d)?.forEach((v, k) => lastPx.set(k, v));
    pxAt.set(d, new Map(lastPx));
  }
  let lastDsex: number | null = null;
  const dsexAt = new Map<string, number | null>();
  let ii = 0;
  for (const d of allDates) {
    while (ii < idx.length && idx[ii].date <= d) lastDsex = idx[ii++].dsex;
    dsexAt.set(d, lastDsex);
  }

  const out: CurvePoint[] = [];
  let cash = 0,
    contributions = 0,
    k = 0;
  const qty = new Map<string, number>();
  for (const d of days) {
    while (k < sorted.length && sorted[k].trade_date <= d) {
      const e = sorted[k++];
      cash += e.cash;
      if (e.kind === "deposit" || e.kind === "withdraw") contributions += e.cash;
      if (e.symbol && e.quantity) {
        if (e.kind === "buy" || e.kind === "bonus") qty.set(e.symbol, (qty.get(e.symbol) || 0) + e.quantity);
        if (e.kind === "sell") qty.set(e.symbol, (qty.get(e.symbol) || 0) - e.quantity);
      }
    }
    const px = pxAt.get(d) || new Map();
    let inv = 0;
    qty.forEach((q2, s) => (inv += q2 * (px.get(s) || 0)));
    out.push({ date: d, equity: cash + inv, cash, invested: inv, contributions, dsex: dsexAt.get(d) ?? null });
  }
  // Ledger entries dated after the last stored session (e.g. today's trades)
  while (k < sorted.length) {
    const e = sorted[k++];
    cash += e.cash;
    if (e.kind === "deposit" || e.kind === "withdraw") contributions += e.cash;
  }
  if (livePoint && (!out.length || out[out.length - 1].date < livePoint.date)) {
    out.push({ date: livePoint.date, equity: livePoint.equity, cash: livePoint.cash, invested: livePoint.invested, contributions, dsex: out[out.length - 1]?.dsex ?? null });
  } else if (livePoint && out.length && out[out.length - 1].date === livePoint.date) {
    Object.assign(out[out.length - 1], { equity: livePoint.equity, cash: livePoint.cash, invested: livePoint.invested });
  }
  return out;
}

/** Time-weighted return and risk figures from the daily equity curve (deposits and withdrawals removed). */
function performance(curve: CurvePoint[], rfPct: number) {
  const rets: number[] = [];
  const mkt: number[] = [];
  const twrSeries: { date: string; twr: number; dsex: number | null }[] = [];
  let twr = 1;
  let dsexBase: number | null = null;
  for (let i = 0; i < curve.length; i++) {
    const p = curve[i];
    if (i > 0) {
      const prev = curve[i - 1];
      const flow = p.contributions - prev.contributions;
      if (prev.equity > 0) {
        const r = (p.equity - flow) / prev.equity - 1;
        rets.push(r);
        twr *= 1 + r;
        if (p.dsex && prev.dsex) mkt.push(p.dsex / prev.dsex - 1);
        else mkt.push(0);
      }
    }
    if (dsexBase == null && p.dsex) dsexBase = p.dsex;
    twrSeries.push({ date: p.date, twr: (twr - 1) * 100, dsex: p.dsex && dsexBase ? (p.dsex / dsexBase - 1) * 100 : null });
  }
  const n = rets.length;
  const mean = n ? rets.reduce((a, b) => a + b, 0) / n : 0;
  const vol = stdev(rets) * Math.sqrt(245);
  const rfDaily = rfPct / 100 / 245;
  const sharpe = n > 5 && stdev(rets) > 0 ? ((mean - rfDaily) / stdev(rets)) * Math.sqrt(245) : null;
  const downside = stdev(rets.filter((r) => r < 0));
  const sortino = n > 5 && downside > 0 ? ((mean - rfDaily) / downside) * Math.sqrt(245) : null;
  const dd = drawdown(curve.map((p, i) => (i === 0 ? 1 : 1 + twrSeries[i].twr / 100)));
  const b = betaOf(rets, mkt);
  const mktTotal = twrSeries.length ? twrSeries[twrSeries.length - 1].dsex : null;
  const days = curve.length > 1 ? (Date.parse(curve[curve.length - 1].date) - Date.parse(curve[0].date)) / 86400000 : 0;
  const annual = days > 30 ? (Math.pow(twr, 365 / days) - 1) * 100 : null;
  return {
    twrPct: (twr - 1) * 100,
    annualizedPct: annual,
    volatilityPct: vol * 100,
    sharpe,
    sortino,
    maxDrawdownPct: dd.length ? Math.min(...dd) : 0,
    beta: b,
    dsexPct: mktTotal,
    alphaPct: mktTotal != null ? (twr - 1) * 100 - mktTotal : null,
    bestDayPct: n ? Math.max(...rets) * 100 : null,
    worstDayPct: n ? Math.min(...rets) * 100 : null,
    positiveDays: rets.filter((r) => r > 0).length,
    sessions: n,
    series: twrSeries,
    drawdown: curve.map((p, i) => ({ date: p.date, dd: dd[i] })),
    dailyReturns: rets.map((r, i) => ({ date: curve[i + 1].date, r: r * 100 })),
  };
}


/** Holdings as they stood at the close of `date`, valued at that day's price: "what if I had sold that day". */
export async function positionsAsOf(userId: number, date: string | null) {
  const rules = await getRules();
  const entries = await loadLedger(userId);
  const rep = await validateLedger(entries, rules, userId, date || undefined);
  const out: Record<string, { qty: number; cost: number; avgCost: number; dividends: number; realized: number }> = {};
  for (const p of rep.positions.values()) {
    if (p.qty <= 0) continue;
    out[p.symbol] = { qty: p.qty, cost: p.cost, avgCost: p.cost / p.qty, dividends: p.dividends, realized: p.realized };
  }
  return { date, positions: out, commissionPct: rules.commissionPct, minCommission: rules.minCommission };
}
