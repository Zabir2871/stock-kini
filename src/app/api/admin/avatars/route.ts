import { route } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { q, audit } from "@/lib/db";
import { randomAvatar } from "@/lib/shared/avatar";

// Give every account that has no avatar an automatic one.
export const POST = route(async () => {
  const me = await requireAdmin();
  const users = await q<{ id: number }>("SELECT id FROM users WHERE avatar IS NULL");
  for (const u of users) await q("UPDATE users SET avatar = $1 WHERE id = $2", [randomAvatar(), u.id]);
  await audit(me.id, "avatars.assign", null, { count: users.length });
  return { assigned: users.length };
});
