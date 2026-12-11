import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { q, audit } from "@/lib/db";
import { sectorOf, instrumentType } from "@/lib/shared/sectors";

export const PATCH = route(async (req, ctx) => {
  const me = await requireAdmin();
  const symbol = decodeURIComponent((await ctx.params).symbol).toUpperCase();
  const b = z.object({
    logoOverride: z.string().max(400_000).nullable().optional(),
    name: z.string().max(200).optional(), industry: z.string().max(100).optional(), category: z.string().max(1).optional(),
    website: z.string().max(200).optional(), totalShares: z.number().positive().optional(),
  }).parse(await body(req));
  if (b.logoOverride !== undefined) await q("UPDATE companies SET logo_override = $1 WHERE symbol = $2", [b.logoOverride || null, symbol]);
  if (b.name) await q("UPDATE companies SET name = $1 WHERE symbol = $2", [b.name, symbol]);
  if (b.industry) await q("UPDATE companies SET industry = $1, sector = $2, instrument_type = $3 WHERE symbol = $4", [b.industry, sectorOf(b.industry), instrumentType(symbol, b.industry), symbol]);
  if (b.category) await q("UPDATE companies SET category = $1 WHERE symbol = $2", [b.category.toUpperCase(), symbol]);
  if (b.website) await q("UPDATE companies SET website = $1 WHERE symbol = $2", [b.website.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), symbol]);
  if (b.totalShares) await q("UPDATE companies SET total_shares = $1 WHERE symbol = $2", [b.totalShares, symbol]);
  await audit(me.id, "company.update", null, { symbol, ...b, logoOverride: b.logoOverride ? "(set)" : b.logoOverride });
  return { ok: true };
});
