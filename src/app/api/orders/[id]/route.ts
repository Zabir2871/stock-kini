import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { cancelOrder } from "@/lib/trading";

export const DELETE = route(async (req, ctx) => {
  const { userId } = await targetUser(req);
  await cancelOrder(userId, Number((await ctx.params).id));
  return { ok: true };
});
