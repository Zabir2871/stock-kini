import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const GET = route(async (req) => {
  await requireUser();
  const from = new URL(req.url).searchParams.get("from") || "1990-01-01";
  const history = await q("SELECT date::text AS date, dsex, dses, ds30, dgen, trades, volume, value_mn, market_cap_mn FROM index_daily WHERE date >= $1 ORDER BY date", [from]);
  const intraday = await q(
    `SELECT symbol AS code, ts, price FROM intraday_ticks WHERE symbol IN ('DSEX','DSES','DS30')
     AND ts >= (SELECT COALESCE(max(ts), now()) - interval '10 hours' FROM intraday_ticks WHERE symbol = 'DSEX') ORDER BY ts`
  );
  return { history, intraday };
});
