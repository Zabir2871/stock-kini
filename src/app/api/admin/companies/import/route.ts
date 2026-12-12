import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin, HttpError } from "@/lib/auth";
import { q, audit } from "@/lib/db";
import { parseCsv } from "@/lib/csv";
import { normalizeIndustry, sectorOf, instrumentType } from "@/lib/shared/sectors";
import { num } from "@/lib/dse/source";

export const maxDuration = 60;

/** Companies from a CSV (see public/templates/companies.csv). Industries set here are treated as manual and kept. */
export const POST = route(async (req) => {
  const me = await requireAdmin();
  const { csv } = z.object({ csv: z.string().min(5) }).parse(await body(req));
  const rows = parseCsv(csv);
  if (!rows.length || !("symbol" in rows[0])) throw new HttpError(400, 'The CSV needs a header row with at least a "symbol" column.');
  let n = 0;
  for (const r of rows) {
    const symbol = (r.symbol || "").trim().toUpperCase();
    if (!symbol) continue;
    const ind = normalizeIndustry(r.industry);
    await q("INSERT INTO companies (symbol) VALUES ($1) ON CONFLICT DO NOTHING", [symbol]);
    await q(
      `UPDATE companies SET
         name = COALESCE(NULLIF($2, ''), name),
         industry = COALESCE($3, industry), sector = COALESCE($4, sector),
         industry_source = CASE WHEN $3::text IS NOT NULL THEN 'manual' ELSE industry_source END,
         instrument_type = COALESCE(NULLIF($5, ''), CASE WHEN $3::text IS NOT NULL THEN $6 END, instrument_type),
         category = COALESCE(NULLIF(upper(left($7, 1)), ''), category),
         face_value = COALESCE($8, face_value), total_shares = COALESCE($9, total_shares),
         eps = COALESCE($10, eps), nav = COALESCE($11, nav), pe = COALESCE($12, pe), dividend_yield = COALESCE($13, dividend_yield),
         website = COALESCE(NULLIF(regexp_replace(regexp_replace($14, '^https?://', ''), '/.*$', ''), ''), website),
         logo_override = COALESCE(NULLIF($15, ''), logo_override),
         board = COALESCE(NULLIF(upper($16), ''), board), listed = COALESCE($17, listed), updated_at = now()
       WHERE symbol = $1`,
      [
        symbol,
        r.name || "",
        ind,
        ind ? sectorOf(ind) : null,
        r.instrument_type || "",
        instrumentType(symbol, ind),
        r.category || "",
        num(r.face_value),
        num(r.total_shares),
        num(r.eps),
        num(r.nav),
        num(r.pe),
        num(r.dividend_yield),
        r.website || "",
        r.logo_url || "",
        r.board || "",
        r.listed ? /^(1|true|yes|y)$/i.test(r.listed) : null,
      ]
    );
    n++;
  }
  await audit(me.id, "companies.import", null, { rows: n });
  return { rows: n };
});
