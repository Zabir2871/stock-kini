import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";
export const DELETE = route(async (req, ctx) => {
  const { userId } = await targetUser(req);
  await q("DELETE FROM forecasts WHERE id = $1 AND user_id = $2", [Number((await ctx.params).id), userId]);
  return { ok: true };
});
