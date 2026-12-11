import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const PATCH = route(async (req, ctx) => {
  const { userId } = await targetUser(req);
  const b = z.object({ title: z.string().trim().min(1).max(200), body: z.string().max(20000) }).parse(await body(req));
  await q("UPDATE notes SET title = $1, body = $2, updated_at = now() WHERE id = $3 AND user_id = $4", [b.title, b.body, Number((await ctx.params).id), userId]);
  return { ok: true };
});
export const DELETE = route(async (req, ctx) => {
  const { userId } = await targetUser(req);
  await q("DELETE FROM notes WHERE id = $1 AND user_id = $2", [Number((await ctx.params).id), userId]);
  return { ok: true };
});
