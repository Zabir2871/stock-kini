import bcrypt from "bcryptjs";
import { z } from "zod";
import { route, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { createSession, newDeviceToken, HttpError } from "@/lib/auth";
import { getRules } from "@/lib/market";
import { dhakaToday } from "@/lib/shared/rules";
import { randomAvatar } from "@/lib/shared/avatar";

const Schema = z.object({
  username: z.string().trim().min(3, "at least 3 characters").max(32).regex(/^[A-Za-z0-9_.-]+$/, "letters, numbers, dot, dash or underscore only"),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(6, "at least 6 characters").max(200),
  studentId: z.string().trim().max(40).optional().nullable(),
  course: z.string().trim().max(80).optional().nullable(),
  startingBalance: z.number().positive().max(1e12).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  remember: z.boolean().optional(),
  rememberDevice: z.boolean().optional(),
});

export const POST = route(async (req) => {
  const b = Schema.parse(await body(req));
  const exists = await q1("SELECT 1 FROM users WHERE lower(username) = lower($1)", [b.username]);
  if (exists) throw new HttpError(409, "That username is taken. Try another.");
  const rules = await getRules();
  const hash = await bcrypt.hash(b.password, 10);
  const u = await q1<{ id: number; avatar: string }>(
    "INSERT INTO users (username, display_name, password_hash, student_id, course, avatar) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, avatar",
    [b.username, b.displayName, hash, b.studentId || null, b.course || null, randomAvatar()]
  );
  const amount = b.startingBalance ?? rules.defaultStartingBalance;
  const date = b.startDate && b.startDate <= dhakaToday() ? b.startDate : dhakaToday();
  await q("INSERT INTO ledger (user_id, kind, gross, cash, trade_date, note, created_by) VALUES ($1,'deposit',$2,$2,$3,'Starting balance (fictional)',$1)", [u!.id, amount, date]);
  await createSession({ id: u!.id, username: b.username, displayName: b.displayName, role: "user" }, !!b.remember);
  let deviceToken: string | null = null;
  if (b.rememberDevice) {
    const t = newDeviceToken();
    await q("INSERT INTO device_tokens (user_id, token_hash, label) VALUES ($1,$2,$3)", [u!.id, t.hash, req.headers.get("user-agent")?.slice(0, 120) || null]);
    deviceToken = t.raw;
  }
  return { ok: true, deviceToken, user: { id: u!.id, username: b.username, displayName: b.displayName, avatar: u!.avatar } };
});
