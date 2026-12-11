import { z } from "zod";
import { route, body } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const symbol = new URL(req.url).searchParams.get("symbol");
  const rows = await q<any>(
    `SELECT id, symbol, model, params, base_date::text AS base_date, horizon, points, backtest, note, created_at FROM forecasts
     WHERE user_id = $1 AND ($2::text IS NULL OR symbol = $2) ORDER BY created_at DESC`,
    [userId, symbol]
  );
  // Attach what actually happened, so saved forecasts can be graded later.
  for (const f of rows) {
    const dates = (f.points as { date: string }[]).map((p) => p.date);
    f.actual = dates.length
      ? await q("SELECT date::text AS date, close FROM daily_prices WHERE symbol = $1 AND date > $2 AND date <= $3 ORDER BY date", [f.symbol, f.base_date, dates[dates.length - 1]])
      : [];
  }
  return { forecasts: rows };
});
export const POST = route(async (req) => {
  const { userId } = await targetUser(req);
  const b = z.object({
    symbol: z.string(), model: z.string(), params: z.record(z.string(), z.number()).optional(), baseDate: z.string(), horizon: z.number().int().positive(),
    points: z.array(z.object({ date: z.string(), value: z.number(), lo: z.number(), hi: z.number() })).max(400),
    backtest: z.any().optional(), note: z.string().max(2000).optional(),
  }).parse(await body(req));
  const r = await q("INSERT INTO forecasts (user_id, symbol, model, params, base_date, horizon, points, backtest, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", [
    userId, b.symbol.toUpperCase(), b.model, JSON.stringify(b.params || {}), b.baseDate, b.horizon, JSON.stringify(b.points), JSON.stringify(b.backtest ?? null), b.note || null,
  ]);
  return { id: r[0].id };
});
