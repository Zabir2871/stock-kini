import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireAdmin, HttpError } from "@/lib/auth";
import { upsertDaily, upsertIndexDays } from "@/lib/market";
import { num } from "@/lib/dse/source";

export const maxDuration = 60;

/**
 * CSV import for when DSE's site is unreachable. Two shapes are accepted (header row required):
 *   prices:  date,symbol,open,high,low,close,volume[,ycp,value_mn,trades]
 *   indices: date,dsex,dses,ds30[,value_mn,volume,trades]
 */
export const POST = route(async (req) => {
  await requireAdmin();
  const { csv } = z.object({ csv: z.string().min(10) }).parse(await body(req));
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0].toLowerCase().split(",").map((h) => h.trim().replace(/"/g, ""));
  const at = (name: string) => head.findIndex((h) => h === name || h.replace(/[^a-z0-9]/g, "") === name.replace(/[^a-z0-9]/g, ""));
  const rows = lines.slice(1).map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
  const date = (s: string) => {
    const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s.slice(0, 10);
  };
  if (at("dsex") >= 0) {
    const n = await upsertIndexDays(rows.map((r) => ({
      date: date(r[at("date")]), dsex: num(r[at("dsex")]), dses: at("dses") >= 0 ? num(r[at("dses")]) : null, ds30: at("ds30") >= 0 ? num(r[at("ds30")]) : null, dgen: null,
      trades: at("trades") >= 0 ? num(r[at("trades")]) : null, volume: at("volume") >= 0 ? num(r[at("volume")]) : null, valueMn: at("value_mn") >= 0 ? num(r[at("value_mn")]) : null, marketCapMn: null,
    })));
    return { kind: "indices", rows: n };
  }
  for (const need of ["date", "symbol", "close"]) if (at(need) < 0) throw new HttpError(400, `The CSV needs a "${need}" column.`);
  const get = (r: string[], k: string) => (at(k) >= 0 ? num(r[at(k)]) : null);
  const n = await upsertDaily(rows.filter((r) => r.length >= head.length - 2).map((r) => ({
    date: date(r[at("date")]), symbol: r[at("symbol")].toUpperCase(), open: get(r, "open"), high: get(r, "high"), low: get(r, "low"), close: get(r, "close"),
    ltp: get(r, "close"), ycp: get(r, "ycp"), trades: get(r, "trades"), valueMn: get(r, "value_mn"), volume: get(r, "volume"),
  })));
  return { kind: "prices", rows: n };
});
