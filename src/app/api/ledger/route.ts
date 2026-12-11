import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q } from "@/lib/db";

export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const entries = await q(
    `SELECT l.id, l.kind, l.symbol, l.quantity, l.price, l.gross, l.fees, l.cash, l.trade_date::text AS trade_date, l.created_at, l.order_id,
            l.rationale, l.tags, l.context, l.note, o.order_type, c.name AS company, COALESCE(c.logo_override, c.logo_url) AS logo, c.website
     FROM ledger l LEFT JOIN orders o ON o.id = l.order_id LEFT JOIN companies c ON c.symbol = l.symbol
     WHERE l.user_id = $1 ORDER BY l.trade_date DESC, l.id DESC`,
    [userId]
  );
  return { entries };
});
