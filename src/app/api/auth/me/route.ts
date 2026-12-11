import { route } from "@/lib/api";
import { getUser } from "@/lib/auth";
import { q1 } from "@/lib/db";
export const GET = route(async () => {
  const u = await getUser();
  if (!u) return { user: null };
  const extra = await q1("SELECT student_id, course, created_at FROM users WHERE id = $1", [u.id]);
  return { user: { ...u, studentId: extra?.student_id ?? null, course: extra?.course ?? null, createdAt: extra?.created_at } };
});
