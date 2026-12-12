import "server-only";
import { q, q1 } from "./db";

import type { BoardRow } from "./queries-types";
export type { BoardRow };

const COMPANY_COLS = `c.name, c.industry, c.sector, c.category, c.instrument_type AS type, COALESCE(c.logo_override, c.logo_url) AS logo, c.website, c.indices, c.total_shares, c.pe`;

export async function liveBoard(): Promise<BoardRow[]> {
  // Every listed security, with today's quote where DSE has one (bonds and untraded shares have none).
  const rows = await q<any>(
    `SELECT COALESCE(l.symbol, c.symbol) AS symbol, ${COMPANY_COLS}, COALESCE(l.board, c.board) AS board, l.ltp, l.open, l.high, l.low, l.close, l.ycp, l.change, l.change_pct, l.trades, l.value_mn, l.volume
     FROM companies c FULL OUTER JOIN live_quotes l ON c.symbol = l.symbol
     WHERE l.symbol IS NOT NULL OR c.listed IS TRUE
     ORDER BY 1`
  );
  return rows.map(toBoard);
}

export async function dayBoard(date: string): Promise<BoardRow[]> {
  const rows = await q<any>(
    `SELECT p.symbol, ${COMPANY_COLS}, p.ltp, p.open, p.high, p.low, p.close, p.ycp,
            CASE WHEN p.ycp > 0 THEN round((p.close - p.ycp)::numeric, 2)::float8 END AS change,
            CASE WHEN p.ycp > 0 THEN round(((p.close / p.ycp - 1) * 100)::numeric, 2)::float8 END AS change_pct,
            p.trades, p.value_mn, p.volume
     FROM daily_prices p LEFT JOIN companies c ON c.symbol = p.symbol WHERE p.date = $1 ORDER BY p.symbol`,
    [date]
  );
  return rows.map(toBoard);
}

function toBoard(r: any): BoardRow {
  const px = r.ltp && r.ltp > 0 ? r.ltp : r.close;
  return {
    symbol: r.symbol,
    name: r.name,
    industry: r.industry,
    sector: r.sector,
    category: r.category,
    type: r.type,
    logo: r.logo,
    website: r.website,
    indices: r.indices || [],
    ltp: r.ltp,
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    ycp: r.ycp,
    change: r.change,
    changePct: r.change_pct,
    trades: r.trades,
    valueMn: r.value_mn,
    volume: r.volume,
    mcapMn: r.total_shares && px ? (r.total_shares * px) / 1e6 : null,
    board: r.board ?? null,
    pe: r.pe,
  };
}

export async function storedDays() {
  const r = await q1<{ first: string | null; last: string | null; n: number }>(
    "SELECT min(date)::text AS first, max(date)::text AS last, count(DISTINCT date)::int AS n FROM daily_prices"
  );
  return r || { first: null, last: null, n: 0 };
}

export async function neighbourDays(date: string) {
  const prev = await q1<{ d: string }>("SELECT max(date)::text AS d FROM daily_prices WHERE date < $1", [date]);
  const next = await q1<{ d: string }>("SELECT min(date)::text AS d FROM daily_prices WHERE date > $1", [date]);
  return { prev: prev?.d ?? null, next: next?.d ?? null };
}

/** Sector or industry index, built from stored closes: market-cap weighted where share counts are known. */
export async function groupIndex(level: "sector" | "industry", from: string) {
  const col = level === "sector" ? "c.sector" : "c.industry";
  const rows = await q<{ date: string; grp: string; w_base: number | null; w_now: number | null; eq_ret: number; n: number; value: number; adv: number; dec: number; mcap: number | null }>(
    `SELECT p.date::text AS date, COALESCE(${col}, 'Unclassified') AS grp,
            sum(CASE WHEN c.total_shares > 0 THEN c.total_shares * p.ycp END) AS w_base,
            sum(CASE WHEN c.total_shares > 0 THEN c.total_shares * p.close END) AS w_now,
            avg(p.close / p.ycp - 1) AS eq_ret, count(*)::int AS n, COALESCE(sum(p.value_mn), 0) AS value,
            sum(CASE WHEN p.close > p.ycp THEN 1 ELSE 0 END)::int AS adv, sum(CASE WHEN p.close < p.ycp THEN 1 ELSE 0 END)::int AS dec,
            sum(c.total_shares * p.close) / 1e6 AS mcap
     FROM daily_prices p JOIN companies c ON c.symbol = p.symbol
     WHERE p.date >= $1 AND p.close > 0 AND p.ycp > 0 AND COALESCE(c.instrument_type, 'equity') = 'equity'
     GROUP BY 1, 2 ORDER BY 1`,
    [from]
  );
  const groups = new Map<string, { date: string; value: number; ret: number; turnover: number; adv: number; dec: number; n: number; mcap: number | null }[]>();
  for (const r of rows) {
    if (!groups.has(r.grp)) groups.set(r.grp, []);
    const s = groups.get(r.grp)!;
    let ret = r.w_base && r.w_now ? r.w_now / r.w_base - 1 : r.eq_ret;
    if (!Number.isFinite(ret) || Math.abs(ret) > 0.5) ret = r.eq_ret; // guard against odd data
    const prev = s.length ? s[s.length - 1].value : 1000;
    s.push({ date: r.date, value: s.length ? prev * (1 + ret) : 1000 * (1 + ret), ret: ret * 100, turnover: r.value, adv: r.adv, dec: r.dec, n: r.n, mcap: r.mcap });
  }
  return [...groups.entries()]
    .map(([name, series]) => ({ name, series, last: series[series.length - 1] }))
    .sort((a, b) => (b.last?.turnover || 0) - (a.last?.turnover || 0));
}
