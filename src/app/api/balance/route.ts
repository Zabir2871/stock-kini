import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { adjustBalance } from "@/lib/trading";

export const POST = route(async (req) => {
  const { me, userId } = await targetUser(req);
  const b = z.object({ amount: z.number(), date: z.string(), note: z.string().min(1).max(500) }).parse(await body(req));
  return adjustBalance(userId, me.id, b.amount, b.date, b.note);
});
