import bcrypt from "bcryptjs";
import { z } from "zod";
import { route, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { createSession, newDeviceToken, HttpError } from "@/lib/auth";

const Schema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
  remember: z.boolean().optional(),
  rememberDevice: z.boolean().optional(),
});

export const POST = route(async (req) => {
  const b = Schema.parse(await body(req));
  const u = await q1<{ id: number; username: string; display_name: string; password_hash: string; role: string; disabled: boolean; avatar: string | null }>(
    "SELECT id, username, display_name, password_hash, role, disabled, avatar FROM users WHERE lower(username) = lower($1)",
    [b.username]
  );
  if (!u || !(await bcrypt.compare(b.password, u.password_hash))) throw new HttpError(401, "Username or password is wrong.");
  if (u.disabled) throw new HttpError(403, "This account has been disabled by the superuser.");
  await q("UPDATE users SET last_login_at = now() WHERE id = $1", [u.id]);
  await createSession({ id: u.id, username: u.username, displayName: u.display_name, role: u.role === "admin" ? "admin" : "user" }, !!b.remember);
  let deviceToken: string | null = null;
  if (b.rememberDevice) {
    const t = newDeviceToken();
    await q("INSERT INTO device_tokens (user_id, token_hash, label) VALUES ($1,$2,$3)", [u.id, t.hash, req.headers.get("user-agent")?.slice(0, 120) || null]);
    deviceToken = t.raw;
  }
  return { ok: true, deviceToken, user: { id: u.id, username: u.username, displayName: u.display_name, role: u.role, avatar: u.avatar } };
});
