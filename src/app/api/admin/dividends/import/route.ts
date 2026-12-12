import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin, HttpError } from "@/lib/auth";
import { q, audit } from "@/lib/db";
import { parseCsv, csvDate } from "@/lib/csv";
import { num } from "@/lib/dse/source";

/** Dividends from a CSV (see public/templates/dividends.csv); they apply to every account. */
export const POST = route(async (req) => {
  const me = await requireAdmin();
  const { csv } = z.object({ csv: z.string().min(5) }).parse(await body(req));
  const rows = parseCsv(csv);
  if (!rows.length || !("symbol" in rows[0]) || !("record_date" in rows[0])) throw new HttpError(400, 'The CSV needs "symbol" and "record_date" columns.');
  let n = 0;
  for (const r of rows) {
    const symbol = (r.symbol || "").trim().toUpperCase();
    const d = csvDate(r.record_date || "");
    if (!symbol || !d) continue;
    let cash = num(r.cash_per_share) ?? 0;
    if (!cash && num(r.cash_pct)) cash = ((num(r.cash_pct) as number) / 100) * (num(r.face_value) ?? 10);
    const stock = num(r.stock_pct) ?? 0;
    if (!cash && !stock) continue;
    await q(
      `INSERT INTO corporate_actions (symbol, record_date, cash_per_share, stock_pct, source, note, created_by) VALUES ($1,$2,$3,$4,'manual',$5,$6)
       ON CONFLICT (symbol, record_date, COALESCE(user_id, 0)) DO UPDATE SET cash_per_share = EXCLUDED.cash_per_share, stock_pct = EXCLUDED.stock_pct, note = EXCLUDED.note, source = 'manual'`,
      [symbol, d, cash, stock, r.note || null, me.id]
    );
    n++;
  }
  await audit(me.id, "dividends.import", null, { rows: n });
  return { rows: n };
});
