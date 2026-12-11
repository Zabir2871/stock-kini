import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const GET = route(async (req, ctx) => {
  await requireUser();
  const symbol = decodeURIComponent((await ctx.params).symbol).toUpperCase();
  const from = new URL(req.url).searchParams.get("from") || "1990-01-01";
  const rows = await q<any>(
    "SELECT date::text AS d, open AS o, high AS h, low AS l, close AS c, ycp AS y, volume AS v, value_mn AS val, trades AS t FROM daily_prices WHERE symbol = $1 AND date >= $2 AND close > 0 ORDER BY date",
    [symbol, from]
  );
  const intraday = await q(
    `SELECT ts, price, volume FROM intraday_ticks WHERE symbol = $1 AND ts >= (SELECT COALESCE(max(ts), now()) - interval '10 hours' FROM intraday_ticks WHERE symbol = $1) ORDER BY ts`,
    [symbol]
  );
  const dsex = await q("SELECT date::text AS d, dsex FROM index_daily WHERE date >= $1 AND dsex > 0 ORDER BY date", [rows[0]?.d || from]);
  return { symbol, rows, intraday, dsex };
});
