import { route } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { checkTable, exportRows } from "@/lib/admin-db";

export const maxDuration = 60;
export const GET = route(async (req) => {
  await requireAdmin();
  const u = new URL(req.url).searchParams;
  return exportRows(checkTable(u.get("table") || ""), Number(u.get("offset") || 0), Number(u.get("limit") || 5000));
});
