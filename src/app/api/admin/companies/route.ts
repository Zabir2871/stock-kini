import { route } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { q } from "@/lib/db";

// Every company in the database (not only those traded today), for the superuser's company editor.
export const GET = route(async () => {
  await requireAdmin();
  const companies = await q(
    `SELECT c.symbol, c.name, c.industry, c.sector, c.industry_source, c.category, c.instrument_type, c.board, c.listed, c.face_value, c.total_shares,
            c.eps, c.nav, c.pe, c.dividend_yield, c.website, c.logo_url, c.logo_override IS NOT NULL AS has_logo_override,
            CASE WHEN c.logo_override LIKE 'data:%' THEN '(uploaded)' ELSE c.logo_override END AS logo_override,
            c.details_updated_at, c.details_error, c.indices, l.ltp, l.close
     FROM companies c LEFT JOIN live_quotes l USING (symbol) ORDER BY c.symbol`
  );
  return { companies };
});
