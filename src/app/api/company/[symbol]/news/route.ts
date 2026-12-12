import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { fetchNews } from "@/lib/dse/source";
import { saveDividendNotices } from "@/lib/market";

const cache = new Map<string, { at: number; items: unknown }>();
export const maxDuration = 30;

export const GET = route(async (_req, ctx) => {
  await requireUser();
  const symbol = decodeURIComponent((await ctx.params).symbol).toUpperCase();
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 30 * 60_000) return { items: hit.items };
  const items = await fetchNews(symbol);
  // Any dividend with a record date in these announcements is recorded for everyone.
  await saveDividendNotices(items).catch(() => 0);
  cache.set(symbol, { at: Date.now(), items });
  return { items };
});
