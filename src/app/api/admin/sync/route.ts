import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { refreshLive, syncRange, syncMembers, syncCompanies, dailyJob, syncCompany } from "@/lib/market";
import { processOpenOrders } from "@/lib/trading";

export const maxDuration = 60;

export const POST = route(async (req) => {
  await requireAdmin();
  const b = z.object({ job: z.enum(["live", "range", "members", "companies", "company", "daily", "orders"]), from: z.string().optional(), to: z.string().optional(), symbol: z.string().optional(), limit: z.number().optional() }).parse(await body(req));
  switch (b.job) {
    case "live": {
      const r = await refreshLive(true);
      await processOpenOrders();
      return r;
    }
    case "range":
      return syncRange(b.from!, b.to!);
    case "members":
      return syncMembers();
    case "companies":
      return syncCompanies(b.limit ?? 6);
    case "company":
      return { ok: await syncCompany(b.symbol!.toUpperCase()) };
    case "orders":
      return processOpenOrders();
    case "daily":
      return { ...(await dailyJob()), orders: await processOpenOrders() };
  }
});
