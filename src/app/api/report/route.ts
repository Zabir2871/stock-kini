import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { computePortfolio } from "@/lib/portfolio";
import { getRules } from "@/lib/market";

export const maxDuration = 60;
export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  const [user, portfolio, ledger, orders, notes, forecasts, rules] = await Promise.all([
    q1("SELECT id, username, display_name, student_id, course, created_at FROM users WHERE id = $1", [userId]),
    computePortfolio(userId),
    q(`SELECT l.id, l.kind, l.symbol, l.quantity, l.price, l.gross, l.fees, l.cash, l.trade_date::text AS trade_date, l.created_at, l.rationale, l.tags, l.context, l.note, o.order_type, c.name AS company
       FROM ledger l LEFT JOIN orders o ON o.id = l.order_id LEFT JOIN companies c ON c.symbol = l.symbol WHERE l.user_id = $1 ORDER BY l.trade_date, l.id`, [userId]),
    q("SELECT id, symbol, side, order_type, quantity, limit_price, status, trade_date::text, placed_at, fill_price, status_note FROM orders WHERE user_id = $1 ORDER BY placed_at", [userId]),
    q("SELECT symbol, title, body, updated_at FROM notes WHERE user_id = $1 ORDER BY updated_at", [userId]),
    q("SELECT symbol, model, base_date::text AS base_date, horizon, backtest, note, created_at FROM forecasts WHERE user_id = $1 ORDER BY created_at", [userId]),
    getRules(),
  ]);
  // Automatic record-date dividends become part of the transaction list.
  for (const e of portfolio.autoDividends || []) (ledger as any[]).push({ ...e, order_type: null, company: null, created_at: null });
  (ledger as any[]).sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : (a.id < 0 ? 1e9 : a.id) - (b.id < 0 ? 1e9 : b.id)));
  return { generatedAt: new Date().toISOString(), user, portfolio, ledger, orders, notes, forecasts, rules: { dividendTaxPct: rules.dividendTaxPct, autoDividends: rules.autoDividends, commissionPct: rules.commissionPct, settlementDays: rules.settlementDays, circuitTiers: rules.circuitTiers, riskFreePct: rules.riskFreePct } };
});
