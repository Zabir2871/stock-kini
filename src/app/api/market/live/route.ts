import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { refreshLive, liveState } from "@/lib/market";
import { processOpenOrders } from "@/lib/trading";
import { liveBoard, storedDays } from "@/lib/queries";
import { q1 } from "@/lib/db";

export const maxDuration = 60;

export const GET = route(async (req) => {
  await requireUser();
  const force = new URL(req.url).searchParams.get("force") === "1";
  const r = await refreshLive(force);
  if (r.refreshed) await processOpenOrders().catch((e) => console.error(e));
  const [state, board, days, listed] = await Promise.all([liveState(), liveBoard(), storedDays(), q1<{ n: number }>("SELECT count(*)::int AS n FROM companies WHERE listed IS TRUE")]);
  return { state, board, days, listed: listed?.n ?? null, refreshError: r.error ?? null };
});
