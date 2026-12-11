import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const symbol = new URL(req.url).searchParams.get("symbol");
  return { notes: await q("SELECT id, symbol, title, body, created_at, updated_at FROM notes WHERE user_id = $1 AND ($2::text IS NULL OR symbol = $2) ORDER BY updated_at DESC", [userId, symbol]) };
});
export const POST = route(async (req) => {
  const { userId } = await targetUser(req);
  const b = z.object({ symbol: z.string().nullable().optional(), title: z.string().trim().min(1).max(200), body: z.string().max(20000).default("") }).parse(await body(req));
  const r = await q("INSERT INTO notes (user_id, symbol, title, body) VALUES ($1,$2,$3,$4) RETURNING id", [userId, b.symbol?.toUpperCase() || null, b.title, b.body]);
  return { id: r[0].id };
});
