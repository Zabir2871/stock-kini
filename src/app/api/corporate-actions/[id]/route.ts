import { route } from "@/lib/api";
import { requireUser, HttpError } from "@/lib/auth";
import { q, audit } from "@/lib/db";

export const DELETE = route(async (_req, ctx) => {
  const me = await requireUser();
  const id = Number((await ctx.params).id);
  const r = await q(
    me.role === "admin" ? "DELETE FROM corporate_actions WHERE id = $1 RETURNING id" : "DELETE FROM corporate_actions WHERE id = $1 AND user_id = $2 RETURNING id",
    me.role === "admin" ? [id] : [id, me.id]
  );
  if (!r.length) throw new HttpError(404, "You can only remove dividends you added yourself.");
  await audit(me.id, "dividend.delete", null, { id });
  return { ok: true };
});
