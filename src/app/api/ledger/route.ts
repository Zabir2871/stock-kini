import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { getRules } from "@/lib/market";
import { validateLedger, loadLedger } from "@/lib/trading";

export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const entries = await q<any>(
    `SELECT l.id, l.kind, l.symbol, l.quantity, l.price, l.gross, l.fees, l.cash, l.trade_date::text AS trade_date, l.created_at, l.order_id,
            l.rationale, l.tags, l.context, l.note, o.order_type, c.name AS company, COALESCE(c.logo_override, c.logo_url) AS logo, c.website
     FROM ledger l LEFT JOIN orders o ON o.id = l.order_id LEFT JOIN companies c ON c.symbol = l.symbol
     WHERE l.user_id = $1 ORDER BY l.trade_date DESC, l.id DESC`,
    [userId]
  );
  // Dividends and bonus shares credited automatically from record dates.
  const rep = await validateLedger(await loadLedger(userId), await getRules(), userId);
  if (rep.autoEntries.length) {
    const syms = [...new Set(rep.autoEntries.map((e) => e.symbol))];
    const cos = await q<any>("SELECT symbol, name, COALESCE(logo_override, logo_url) AS logo, website FROM companies WHERE symbol = ANY($1)", [syms]);
    const m = new Map(cos.map((c) => [c.symbol, c]));
    for (const e of rep.autoEntries) entries.push({ ...e, company: m.get(e.symbol)?.name ?? null, logo: m.get(e.symbol)?.logo ?? null, website: m.get(e.symbol)?.website ?? null, tags: [], order_type: null });
    entries.sort((a, b) => (a.trade_date < b.trade_date ? 1 : a.trade_date > b.trade_date ? -1 : b.id - a.id));
  }
  return { entries };
});
