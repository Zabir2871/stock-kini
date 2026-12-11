import { z } from "zod";
import { route, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { createSession, hashToken, HttpError } from "@/lib/auth";

export const POST = route(async (req) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(await body(req));
  const row = await q1<{ id: number; user_id: number; username: string; display_name: string; role: string; disabled: boolean }>(
    `SELECT d.id, u.id AS user_id, u.username, u.display_name, u.role, u.disabled FROM device_tokens d JOIN users u ON u.id = d.user_id WHERE d.token_hash = $1`,
    [hashToken(token)]
  );
  if (!row) throw new HttpError(401, "This saved login has expired or was removed. Sign in with your password.");
  if (row.disabled) throw new HttpError(403, "This account has been disabled by the superuser.");
  await q("UPDATE device_tokens SET last_used_at = now() WHERE id = $1", [row.id]);
  await q("UPDATE users SET last_login_at = now() WHERE id = $1", [row.user_id]);
  await createSession({ id: row.user_id, username: row.username, displayName: row.display_name, role: row.role === "admin" ? "admin" : "user" }, true);
  return { ok: true };
});
