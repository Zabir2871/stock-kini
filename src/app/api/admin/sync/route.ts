import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { refreshLive, syncRange, syncMembers, syncCompanies, dailyJob, syncCompany, syncPE, syncCompanyList, scanDividends, saveDividendNotices } from "@/lib/market";
import { fetchNews } from "@/lib/dse/source";
import { processOpenOrders } from "@/lib/trading";

export const maxDuration = 60;

export const POST = route(async (req) => {
  await requireAdmin();
  const b = z
    .object({
      job: z.enum(["live", "range", "members", "companies", "company", "daily", "orders", "pe", "industries", "companyList", "dividends", "marketNews"]),
      from: z.string().optional(),
      to: z.string().optional(),
      symbol: z.string().optional(),
      limit: z.number().optional(),
    })
    .parse(await body(req));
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
      return syncCompanies(b.limit ?? 4);
    case "company":
      // Test a single company and report exactly what happened.
      try {
        return { ok: await syncCompany(b.symbol!.toUpperCase()) };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    case "pe":
      return syncPE();
    case "industries":
    case "companyList":
      return syncCompanyList();
    case "dividends":
      return scanDividends(b.limit ?? 8);
    case "marketNews":
      return { found: await saveDividendNotices(await fetchNews()) };
    case "orders":
      return processOpenOrders();
    case "daily":
      return { ...(await dailyJob()), orders: await processOpenOrders() };
  }
});
