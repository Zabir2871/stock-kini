import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { corporateAction } from "@/lib/trading";

export const POST = route(async (req) => {
  const { me, userId } = await targetUser(req);
  const b = z.object({ kind: z.enum(["dividend", "bonus"]), symbol: z.string(), amount: z.number(), date: z.string(), note: z.string().max(500).optional().default("") }).parse(await body(req));
  await corporateAction(userId, me.id, b);
  return { ok: true };
});
