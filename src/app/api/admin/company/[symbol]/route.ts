import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { q, audit } from "@/lib/db";
import { sectorOf, instrumentType, normalizeIndustry } from "@/lib/shared/sectors";

export const PATCH = route(async (req, ctx) => {
  const me = await requireAdmin();
  const symbol = decodeURIComponent((await ctx.params).symbol).toUpperCase();
  const b = z.object({
    logoOverride: z.string().max(400_000).nullable().optional(),
    name: z.string().max(200).optional(), industry: z.string().max(100).optional(), category: z.string().max(1).optional(),
    website: z.string().max(200).optional(), totalShares: z.number().positive().optional(),
    instrumentType: z.enum(["equity", "mutual_fund", "bond"]).optional(), board: z.string().max(20).optional(),
    faceValue: z.number().nullable().optional(), eps: z.number().nullable().optional(), nav: z.number().nullable().optional(),
    pe: z.number().nullable().optional(), dividendYield: z.number().nullable().optional(), listed: z.boolean().optional(),
  }).parse(await body(req));
  const nums: [string, unknown][] = [["face_value", b.faceValue], ["eps", b.eps], ["nav", b.nav], ["pe", b.pe], ["dividend_yield", b.dividendYield]];
  for (const [col, v] of nums) if (v !== undefined) await q(`UPDATE companies SET ${col} = $1 WHERE symbol = $2`, [v, symbol]);
  if (b.instrumentType) await q("UPDATE companies SET instrument_type = $1 WHERE symbol = $2", [b.instrumentType, symbol]);
  if (b.board !== undefined) await q("UPDATE companies SET board = NULLIF(upper($1), '') WHERE symbol = $2", [b.board, symbol]);
  if (b.listed !== undefined) await q("UPDATE companies SET listed = $1 WHERE symbol = $2", [b.listed, symbol]);
  if (b.logoOverride !== undefined) await q("UPDATE companies SET logo_override = $1 WHERE symbol = $2", [b.logoOverride || null, symbol]);
  if (b.name) await q("UPDATE companies SET name = $1 WHERE symbol = $2", [b.name, symbol]);
  if (b.industry) {
    const ind = normalizeIndustry(b.industry)!;
    await q("UPDATE companies SET industry = $1, sector = $2, instrument_type = $3, industry_source = 'manual' WHERE symbol = $4", [ind, sectorOf(ind), instrumentType(symbol, ind), symbol]);
  }
  if (b.category) await q("UPDATE companies SET category = $1 WHERE symbol = $2", [b.category.toUpperCase(), symbol]);
  if (b.website) await q("UPDATE companies SET website = $1 WHERE symbol = $2", [b.website.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), symbol]);
  if (b.totalShares) await q("UPDATE companies SET total_shares = $1 WHERE symbol = $2", [b.totalShares, symbol]);
  await audit(me.id, "company.update", null, { symbol, ...b, logoOverride: b.logoOverride ? "(set)" : b.logoOverride });
  return { ok: true };
});
