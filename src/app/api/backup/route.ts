import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { exportUser, importUser } from "@/lib/backup";

export const maxDuration = 60;
export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  return exportUser(userId);
});
export const POST = route(async (req) => {
  const { me, userId } = await targetUser(req);
  const b = z.object({ mode: z.enum(["replace", "merge"]), data: z.any() }).parse(await body(req));
  return importUser(userId, me.id, b.data, b.mode);
});
