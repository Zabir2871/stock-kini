import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser, HttpError } from "@/lib/auth";
import { q } from "@/lib/db";

export const PATCH = route(async (req) => {
  const me = await requireUser();
  const { avatar } = z.object({ avatar: z.string().max(300_000).nullable() }).parse(await body(req));
  if (avatar && !/^(auto:[a-z0-9]{1,32}|data:image\/(png|jpeg|webp|gif|svg\+xml);base64,)/i.test(avatar)) throw new HttpError(400, "Use an automatic avatar or an image file.");
  await q("UPDATE users SET avatar = $1 WHERE id = $2", [avatar, me.id]);
  return { ok: true };
});
