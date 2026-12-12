import { route } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { q } from "@/lib/db";
import { DB_TABLES, tableMeta } from "@/lib/admin-db";

export const GET = route(async () => {
  await requireAdmin();
  const meta = await tableMeta();
  const counts = await q<{ t: string; n: number }>(
    DB_TABLES.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM "${t}"`).join(" UNION ALL ")
  );
  const size = await q<{ t: string; s: string }>(
    `SELECT relname AS t, pg_size_pretty(pg_total_relation_size(c.oid)) AS s FROM pg_class c WHERE relname = ANY($1) AND relkind = 'r'`,
    [DB_TABLES as unknown as string[]]
  );
  return {
    tables: DB_TABLES.map((t) => ({ name: t, rows: counts.find((c) => c.t === t)?.n ?? 0, size: size.find((s) => s.t === t)?.s ?? "", pk: meta[t].pk, columns: meta[t].columns })),
  };
});
