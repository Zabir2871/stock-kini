import bcrypt from "bcryptjs";
import { z } from "zod";
import { route, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/auth";

export const POST = route(async (req) => {
  const me = await requireUser();
  const b = z.object({ current: z.string().min(1), next: z.string().min(6, "at least 6 characters") }).parse(await body(req));
  const u = await q1<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [me.id]);
  if (!u || !(await bcrypt.compare(b.current, u.password_hash))) throw new HttpError(400, "Your current password is wrong.");
  await q("UPDATE users SET password_hash = $1 WHERE id = $2", [await bcrypt.hash(b.next, 10), me.id]);
  await q("DELETE FROM device_tokens WHERE user_id = $1", [me.id]);
  return { ok: true };
});
