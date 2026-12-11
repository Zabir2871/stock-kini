import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser, HttpError } from "@/lib/auth";
import { q } from "@/lib/db";

// Only the explanation can be edited later; amounts, prices and dates are fixed once a trade is made.
export const PATCH = route(async (req, ctx) => {
  const { userId } = await targetUser(req);
  const id = Number((await ctx.params).id);
  const b = z.object({ rationale: z.string().max(5000).optional(), tags: z.array(z.string().max(30)).max(10).optional(), note: z.string().max(2000).optional() }).parse(await body(req));
  const r = await q(
    `UPDATE ledger SET rationale = COALESCE($3, rationale), tags = COALESCE($4, tags), note = COALESCE($5, note),
       context = COALESCE(context, '{}'::jsonb) || jsonb_build_object('editedAt', now())
     WHERE id = $1 AND user_id = $2 RETURNING id`,
    [id, userId, b.rationale ?? null, b.tags ?? null, b.note ?? null]
  );
  if (!r.length) throw new HttpError(404, "Entry not found.");
  if (b.rationale !== undefined) await q("UPDATE orders SET rationale = $1 WHERE ledger_id = $2", [b.rationale, id]);
  return { ok: true };
});
