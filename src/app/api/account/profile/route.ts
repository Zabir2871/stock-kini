import { z } from "zod";
import { route, body } from "@/lib/api";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const PATCH = route(async (req) => {
  const me = await requireUser();
  const b = z.object({ displayName: z.string().trim().min(2).max(80), studentId: z.string().trim().max(40).nullable().optional(), course: z.string().trim().max(80).nullable().optional() }).parse(await body(req));
  await q("UPDATE users SET display_name = $1, student_id = $2, course = $3 WHERE id = $4", [b.displayName, b.studentId || null, b.course || null, me.id]);
  return { ok: true };
});
