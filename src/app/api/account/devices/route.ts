import { route } from "@/lib/api";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const GET = route(async () => {
  const me = await requireUser();
  return { devices: await q("SELECT id, label, created_at, last_used_at FROM device_tokens WHERE user_id = $1 ORDER BY created_at DESC", [me.id]) };
});

export const DELETE = route(async (req) => {
  const me = await requireUser();
  const id = new URL(req.url).searchParams.get("id");
  if (id) await q("DELETE FROM device_tokens WHERE id = $1 AND user_id = $2", [Number(id), me.id]);
  else await q("DELETE FROM device_tokens WHERE user_id = $1", [me.id]);
  return { ok: true };
});
