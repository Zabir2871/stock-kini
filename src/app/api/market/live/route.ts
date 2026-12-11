import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { refreshLive, liveState } from "@/lib/market";
import { processOpenOrders } from "@/lib/trading";
import { liveBoard, storedDays } from "@/lib/queries";

export const maxDuration = 60;

export const GET = route(async (req) => {
  await requireUser();
  const force = new URL(req.url).searchParams.get("force") === "1";
  const r = await refreshLive(force);
  if (r.refreshed) await processOpenOrders().catch((e) => console.error(e));
  const [state, board, days] = await Promise.all([liveState(), liveBoard(), storedDays()]);
  return { state, board, days, refreshError: r.error ?? null };
});
