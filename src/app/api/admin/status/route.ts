import { route } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { sourceStatus } from "@/lib/dse/source";

export const GET = route(async () => {
  await requireAdmin();
  const [counts, log, auditRows, profiles, profileErrors] = await Promise.all([
    q1(`SELECT (SELECT count(*)::int FROM companies) AS companies, (SELECT count(*)::int FROM daily_prices) AS price_rows,
          (SELECT min(date)::text FROM daily_prices) AS first_day, (SELECT max(date)::text FROM daily_prices) AS last_day,
          (SELECT count(*)::int FROM index_daily) AS index_days, (SELECT count(*)::int FROM users) AS users,
          (SELECT count(*)::int FROM orders WHERE status = 'open') AS open_orders, (SELECT count(*)::int FROM corporate_actions WHERE user_id IS NULL) AS dividends,
          pg_size_pretty(pg_database_size(current_database())) AS db_size`),
    q("SELECT id, job, ok, rows, message, started_at, finished_at FROM sync_log ORDER BY id DESC LIMIT 40"),
    q("SELECT a.id, a.action, a.details, a.created_at, u.username AS actor, t.username AS target FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN users t ON t.id = a.target_user_id ORDER BY a.id DESC LIMIT 60"),
    q1("SELECT count(*) FILTER (WHERE details_updated_at IS NOT NULL)::int AS done, count(*)::int AS total FROM companies"),
    q("SELECT symbol, details_error FROM companies WHERE details_error IS NOT NULL ORDER BY details_attempted_at DESC LIMIT 30"),
  ]);
  return { counts, log, audit: auditRows, profiles, profileErrors, sources: sourceStatus };
});
