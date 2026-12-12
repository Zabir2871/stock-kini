import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/db";
import { checkTable, listRows, saveRow, deleteRow } from "@/lib/admin-db";

export const GET = route(async (req) => {
  await requireAdmin();
  const u = new URL(req.url).searchParams;
  return listRows(checkTable(u.get("table") || ""), {
    offset: Number(u.get("offset") || 0),
    limit: Number(u.get("limit") || 50),
    search: u.get("q") || undefined,
    col: u.get("col") || undefined,
    val: u.get("val") ?? undefined,
    order: u.get("order") || undefined,
    desc: u.get("desc") === "1",
  });
});

const Save = z.object({ table: z.string(), key: z.record(z.string(), z.any()).nullable().optional(), values: z.record(z.string(), z.any()), recompute: z.boolean().optional(), force: z.boolean().optional() });

export const POST = route(async (req) => {
  const me = await requireAdmin();
  const b = Save.parse(await body(req));
  const t = checkTable(b.table);
  const out = await saveRow(t, null, b.values, { recompute: b.recompute, force: b.force });
  await audit(me.id, "db.insert", t === "ledger" ? Number(out.row.user_id) : null, { table: t, values: b.values });
  return out;
});

export const PATCH = route(async (req) => {
  const me = await requireAdmin();
  const b = Save.parse(await body(req));
  const t = checkTable(b.table);
  const out = await saveRow(t, b.key || null, b.values, { recompute: b.recompute, force: b.force });
  await audit(me.id, "db.update", t === "ledger" ? Number(out.row.user_id) : null, { table: t, key: b.key, values: b.values });
  return out;
});

export const DELETE = route(async (req) => {
  const me = await requireAdmin();
  const b = z.object({ table: z.string(), key: z.record(z.string(), z.any()), force: z.boolean().optional() }).parse(await body(req));
  const t = checkTable(b.table);
  const out = await deleteRow(t, b.key, b.force);
  await audit(me.id, "db.delete", null, { table: t, key: b.key });
  return out;
});
