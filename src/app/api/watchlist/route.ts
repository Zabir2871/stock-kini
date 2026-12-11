import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const GET = route(async () => {
  const me = await requireUser();
  return {
    items: await q(
      `SELECT w.symbol, c.name, COALESCE(c.logo_override, c.logo_url) AS logo, c.website, l.ltp, l.close, l.change_pct, l.volume
       FROM watchlist w LEFT JOIN companies c USING (symbol) LEFT JOIN live_quotes l USING (symbol) WHERE w.user_id = $1 ORDER BY w.added_at`,
      [me.id]
    ),
  };
});
export const POST = route(async (req) => {
  const me = await requireUser();
  const { symbol } = z.object({ symbol: z.string().min(1) }).parse(await body(req));
  await q("INSERT INTO watchlist (user_id, symbol) VALUES ($1,$2) ON CONFLICT DO NOTHING", [me.id, symbol.toUpperCase()]);
  return { ok: true };
});
export const DELETE = route(async (req) => {
  const me = await requireUser();
  const symbol = new URL(req.url).searchParams.get("symbol") || "";
  await q("DELETE FROM watchlist WHERE user_id = $1 AND symbol = $2", [me.id, symbol.toUpperCase()]);
  return { ok: true };
});
