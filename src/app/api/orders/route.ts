import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { placeOrder } from "@/lib/trading";

const Schema = z.object({
  symbol: z.string().min(1).max(30),
  side: z.enum(["buy", "sell"]),
  orderType: z.enum(["market", "limit", "historical"]),
  quantity: z.number().int().positive(),
  limitPrice: z.number().positive().nullable().optional(),
  date: z.string().nullable().optional(),
  rationale: z.string().max(5000).optional(),
  tags: z.array(z.string().max(30)).max(10).optional(),
  context: z.record(z.string(), z.any()).optional(),
});

export const POST = route(async (req) => {
  const { me, userId } = await targetUser(req);
  return placeOrder(userId, Schema.parse(await body(req)), me.id);
});

export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const status = new URL(req.url).searchParams.get("status");
  return {
    orders: await q(
      `SELECT id, symbol, side, order_type, quantity, limit_price, status, trade_date::text, placed_at, closed_at, fill_price, rationale, tags, status_note
       FROM orders WHERE user_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY placed_at DESC LIMIT 500`,
      [userId, status]
    ),
  };
});
