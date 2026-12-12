import bcrypt from "bcryptjs";
import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin, HttpError } from "@/lib/auth";
import { q, q1, audit } from "@/lib/db";
import { dhakaToday } from "@/lib/shared/rules";
import { randomAvatar } from "@/lib/shared/avatar";

export const GET = route(async () => {
  await requireAdmin();
  const users = await q(
    `SELECT u.id, u.username, u.display_name, u.role, u.avatar, u.student_id, u.course, u.disabled, u.created_at, u.last_login_at,
       COALESCE((SELECT sum(cash) FROM ledger WHERE user_id = u.id), 0) AS cash,
       COALESCE((SELECT sum(cash) FROM ledger WHERE user_id = u.id AND kind IN ('deposit','withdraw')), 0) AS contributions,
       (SELECT count(*)::int FROM ledger WHERE user_id = u.id AND kind IN ('buy','sell')) AS trades
     FROM users u ORDER BY u.role DESC, u.created_at`
  );
  return { users };
});

export const POST = route(async (req) => {
  const me = await requireAdmin();
  const b = z.object({ username: z.string().trim().min(3).max(32), displayName: z.string().trim().min(2), password: z.string().min(6), startingBalance: z.number().positive().optional(), role: z.enum(["user", "admin"]).default("user") }).parse(await body(req));
  if (await q1("SELECT 1 FROM users WHERE lower(username) = lower($1)", [b.username])) throw new HttpError(409, "That username is taken.");
  const u = await q1<{ id: number }>("INSERT INTO users (username, display_name, password_hash, role, avatar) VALUES ($1,$2,$3,$4,$5) RETURNING id", [b.username, b.displayName, await bcrypt.hash(b.password, 10), b.role, randomAvatar()]);
  if (b.startingBalance) await q("INSERT INTO ledger (user_id, kind, gross, cash, trade_date, note, created_by) VALUES ($1,'deposit',$2,$2,$3,'Starting balance (fictional)',$4)", [u!.id, b.startingBalance, dhakaToday(), me.id]);
  await audit(me.id, "user.create", u!.id, { username: b.username });
  return { id: u!.id };
});
