import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser, HttpError } from "@/lib/auth";
import { q, audit } from "@/lib/db";

// Dividends and bonus issues by record date. The superuser's (and DSE's) apply to everyone;
// a student's own entries apply only to their account.
export const GET = route(async (req) => {
  const me = await requireUser();
  const symbol = new URL(req.url).searchParams.get("symbol");
  const items = await q(
    `SELECT a.id, a.symbol, a.record_date::text AS record_date, a.cash_per_share, a.stock_pct, a.source, a.note, a.user_id, a.created_at, c.name, c.face_value
     FROM corporate_actions a LEFT JOIN companies c ON c.symbol = a.symbol
     WHERE (a.user_id IS NULL OR a.user_id = $1) AND ($2::text IS NULL OR a.symbol = $2)
     ORDER BY a.record_date DESC LIMIT 500`,
    [me.id, symbol?.toUpperCase() || null]
  );
  return { items };
});

export const POST = route(async (req) => {
  const me = await requireUser();
  const b = z
    .object({
      symbol: z.string().min(1),
      recordDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      cashPerShare: z.number().min(0).default(0),
      stockPct: z.number().min(0).default(0),
      note: z.string().max(300).optional(),
      forEveryone: z.boolean().optional(),
    })
    .parse(await body(req));
  if (!b.cashPerShare && !b.stockPct) throw new HttpError(400, "Enter a cash dividend per share, a bonus percentage, or both.");
  const global = me.role === "admin" && b.forEveryone !== false;
  const r = await q(
    `INSERT INTO corporate_actions (symbol, record_date, cash_per_share, stock_pct, source, note, user_id, created_by)
     VALUES ($1,$2,$3,$4,'manual',$5,$6,$7)
     ON CONFLICT (symbol, record_date, COALESCE(user_id, 0)) DO UPDATE SET cash_per_share = EXCLUDED.cash_per_share, stock_pct = EXCLUDED.stock_pct, note = EXCLUDED.note, source = 'manual'
     RETURNING id`,
    [b.symbol.toUpperCase(), b.recordDate, b.cashPerShare, b.stockPct, b.note || null, global ? null : me.id, me.id]
  );
  await audit(me.id, "dividend.save", null, { ...b, global });
  return { id: r[0].id, global };
});
