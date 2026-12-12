import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/db";
import { checkTable, importRows } from "@/lib/admin-db";

export const maxDuration = 60;
export const POST = route(async (req) => {
  const me = await requireAdmin();
  const b = z.object({ table: z.string(), rows: z.array(z.record(z.string(), z.any())).max(5000), replace: z.boolean().optional() }).parse(await body(req));
  const t = checkTable(b.table);
  const out = await importRows(t, b.rows, !!b.replace);
  await audit(me.id, "db.import", null, { table: t, rows: b.rows.length, replace: !!b.replace });
  return out;
});
