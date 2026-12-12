import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { positionsAsOf } from "@/lib/portfolio";

export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const d = new URL(req.url).searchParams.get("date");
  return positionsAsOf(userId, d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
});
