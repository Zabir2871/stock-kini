import { route } from "@/lib/api";
import { requireUser, HttpError } from "@/lib/auth";
import { q1, q } from "@/lib/db";
import { getRules, syncCompany } from "@/lib/market";
import { priceBand, settlementFor, CATEGORY_INFO } from "@/lib/shared/rules";

export const maxDuration = 30;

export const GET = route(async (_req, ctx) => {
  const me = await requireUser();
  const symbol = decodeURIComponent((await ctx.params).symbol).toUpperCase();
  let c = await q1<any>("SELECT *, COALESCE(logo_override, logo_url) AS logo FROM companies WHERE symbol = $1", [symbol]);
  if (!c) throw new HttpError(404, `${symbol} is not in the database. Load market data first.`);
  if (!c.details_updated_at) {
    // First visit: fetch the profile now so the page has fundamentals.
    await syncCompany(symbol).catch(() => false);
    c = await q1<any>("SELECT *, COALESCE(logo_override, logo_url) AS logo FROM companies WHERE symbol = $1", [symbol]);
  }
  const quote = await q1<any>("SELECT *, trade_date::text AS trade_date FROM live_quotes WHERE symbol = $1", [symbol]);
  const rules = await getRules();
  const watch = await q1("SELECT 1 FROM watchlist WHERE user_id = $1 AND symbol = $2", [me.id, symbol]);
  const peers = c.industry
    ? await q("SELECT c.symbol, c.name, c.pe, COALESCE(c.logo_override, c.logo_url) AS logo, l.ltp, l.change_pct, c.total_shares FROM companies c LEFT JOIN live_quotes l USING (symbol) WHERE c.industry = $1 AND c.symbol <> $2 ORDER BY l.value_mn DESC NULLS LAST LIMIT 12", [c.industry, symbol])
    : [];
  return {
    company: c,
    quote,
    band: priceBand(rules, quote?.ycp),
    settlement: settlementFor(rules, c.category),
    categoryInfo: c.category ? CATEGORY_INFO[c.category] ?? null : null,
    watching: !!watch,
    peers,
    rules: { dividendTaxPct: rules.dividendTaxPct, minCommission: rules.minCommission, commissionPct: rules.commissionPct, tickSize: rules.tickSize, marketLot: rules.marketLot, allowBackdated: rules.allowBackdated, requireRationale: rules.requireRationale, minRationaleChars: rules.minRationaleChars, enforceHours: rules.enforceHours, sessionOpen: rules.sessionOpen, sessionClose: rules.sessionClose },
  };
});
