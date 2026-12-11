import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { groupIndex } from "@/lib/queries";

const cache = new Map<string, { at: number; data: unknown }>();

export const GET = route(async (req) => {
  await requireUser();
  const u = new URL(req.url);
  const level = u.searchParams.get("level") === "industry" ? "industry" : "sector";
  const from = u.searchParams.get("from") || new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const key = `${level}:${from}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.data;
  const data = { level, from, groups: await groupIndex(level, from) };
  cache.set(key, { at: Date.now(), data });
  return data;
});
