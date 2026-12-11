import { route } from "@/lib/api";
import { requireUser, HttpError } from "@/lib/auth";
import { dayBoard, neighbourDays, storedDays } from "@/lib/queries";
import { q1 } from "@/lib/db";

export const GET = route(async (req) => {
  await requireUser();
  let date = new URL(req.url).searchParams.get("date") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "Use a date like 2026-12-10.");
  // Snap to the nearest stored session on or before the date.
  const snap = await q1<{ d: string }>("SELECT max(date)::text AS d FROM daily_prices WHERE date <= $1", [date]);
  if (snap?.d) date = snap.d;
  const [board, nb, idx, prevIdx, days] = await Promise.all([
    dayBoard(date),
    neighbourDays(date),
    q1("SELECT dsex, dses, ds30, dgen, trades, volume, value_mn, market_cap_mn, date::text AS date FROM index_daily WHERE date = $1", [date]),
    q1("SELECT dsex, dses, ds30, dgen, i.date::text AS date FROM index_daily i WHERE i.date < $1 ORDER BY i.date DESC LIMIT 1", [date]),
    storedDays(),
  ]);
  return { date, board, ...nb, index: idx, prevIndex: prevIdx, days };
});
