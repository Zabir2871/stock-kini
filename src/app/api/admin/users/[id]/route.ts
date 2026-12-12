import bcrypt from "bcryptjs";
import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin, HttpError } from "@/lib/auth";
import { q, audit } from "@/lib/db";

export const PATCH = route(async (req, ctx) => {
  const me = await requireAdmin();
  const id = Number((await ctx.params).id);
  const b = z.object({ displayName: z.string().min(2).optional(), role: z.enum(["user", "admin"]).optional(), disabled: z.boolean().optional(), password: z.string().min(6).optional(), avatar: z.string().max(300_000).nullable().optional() }).parse(await body(req));
  if (id === me.id && (b.disabled || b.role === "user")) throw new HttpError(400, "You cannot disable or demote your own superuser account.");
  if (b.displayName) await q("UPDATE users SET display_name = $1 WHERE id = $2", [b.displayName, id]);
  if (b.role) await q("UPDATE users SET role = $1 WHERE id = $2", [b.role, id]);
  if (b.disabled !== undefined) await q("UPDATE users SET disabled = $1 WHERE id = $2", [b.disabled, id]);
  if (b.avatar && !/^(auto:[a-z0-9]{1,32}|data:image\/(png|jpeg|webp|gif|svg\+xml);base64,)/i.test(b.avatar)) throw new HttpError(400, "Use an automatic avatar or an image file.");
  if (b.avatar !== undefined) await q("UPDATE users SET avatar = $1 WHERE id = $2", [b.avatar, id]);
  if (b.password) {
    await q("UPDATE users SET password_hash = $1 WHERE id = $2", [await bcrypt.hash(b.password, 10), id]);
    await q("DELETE FROM device_tokens WHERE user_id = $1", [id]);
  }
  await audit(me.id, "user.update", id, { ...b, password: b.password ? "(changed)" : undefined, avatar: b.avatar !== undefined ? "(changed)" : undefined });
  return { ok: true };
});

export const DELETE = route(async (req, ctx) => {
  const me = await requireAdmin();
  const id = Number((await ctx.params).id);
  if (id === me.id) throw new HttpError(400, "You cannot delete your own account.");
  const reset = new URL(req.url).searchParams.get("reset") === "1";
  if (reset) {
    // Keep the account, wipe trading history (starting deposit kept).
    await q("DELETE FROM ledger WHERE user_id = $1 AND kind NOT IN ('deposit')", [id]);
    await q("DELETE FROM orders WHERE user_id = $1", [id]);
    await audit(me.id, "user.reset", id, null);
  } else {
    await q("DELETE FROM users WHERE id = $1", [id]);
    await audit(me.id, "user.delete", id, null);
  }
  return { ok: true };
});
