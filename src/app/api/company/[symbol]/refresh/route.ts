import { route } from "@/lib/api";
import { requireUser, HttpError } from "@/lib/auth";
import { syncCompany } from "@/lib/market";
import { q1 } from "@/lib/db";

export const maxDuration = 30;

export const POST = route(async (_req, ctx) => {
  const me = await requireUser();
  const symbol = decodeURIComponent((await ctx.params).symbol).toUpperCase();
  const c = await q1<{ fresh: boolean }>("SELECT details_updated_at > now() - interval '1 hour' AS fresh FROM companies WHERE symbol = $1", [symbol]);
  if (c?.fresh && me.role !== "admin") throw new HttpError(429, "This profile was refreshed less than an hour ago.");
  const ok = await syncCompany(symbol);
  if (!ok) throw new HttpError(502, "DSE did not return a profile for this company right now. Try again later.");
  return { ok: true };
});
