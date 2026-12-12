import "server-only";
import { parse, type HTMLElement } from "node-html-parser";

/*
 * Reads market data from the Dhaka Stock Exchange website.
 *
 * DSE runs two sites:
 *   - the current site (dse.com.bd) - a Next.js front end backed by a JSON API under /api/live/...
 *   - the legacy site (old.dsebd.org) - server-rendered HTML tables (latest_share_price_scroll_l.php etc.)
 * Every reader tries the JSON API first and falls back to the legacy HTML. The endpoint list follows the
 * open-source bdshare project (github.com/rochi88/bdshare). If DSE changes its site, Admin -> Data shows
 * the last error of each reader, and prices can still be imported from CSV.
 */

const NEW_BASES = (process.env.DSE_BASE_URL || "https://dse.com.bd,https://www.dse.com.bd").split(",").map((s) => s.trim().replace(/\/$/, ""));
const LEGACY_BASES = (process.env.DSE_LEGACY_URL || "https://old.dsebd.org,https://www.dsebd.org").split(",").map((s) => s.trim().replace(/\/$/, ""));

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

export const sourceStatus: Record<string, { ok: boolean; at: string; via?: string; error?: string }> = {};

function mark(name: string, ok: boolean, via?: string, error?: string) {
  sourceStatus[name] = { ok, at: new Date().toISOString(), via, error };
}

async function get(url: string, init: RequestInit = {}, timeout = 15000, retries = 2): Promise<Response> {
  let last: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(url, { ...init, headers: { ...HEADERS, ...(init.headers || {}) }, signal: AbortSignal.timeout(timeout), cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status} from ${url}`);
      return r;
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 300 * (i + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

async function getJson(path: string, params: Record<string, string | number | undefined> = {}, timeout = 15000) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  let last: unknown;
  for (const base of NEW_BASES) {
    try {
      const r = await get(`${base}/${path}${qs.size ? `?${qs}` : ""}`, { headers: { Accept: "application/json" } }, timeout, 1);
      return { data: await r.json(), via: base };
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

async function getLegacyHtml(path: string, init: RequestInit = {}) {
  let last: unknown;
  for (const base of LEGACY_BASES) {
    try {
      const r = await get(`${base}/${path}`, init, 25000, 1);
      const text = await r.text();
      return { html: text, via: base };
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/* ---------------- helpers ---------------- */

export function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/,/g, "").trim();
  if (!s || /^-+$/.test(s) || /^(n\/a|nan)$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const norm = (s: string) => s.toUpperCase().replace(/\*/g, "").replace(/\s+/g, " ").trim();

/** Find the first table whose header row contains all `need` labels; return rows keyed by header label. */
function tableRows(html: string, need: string[]): Record<string, string>[] {
  const root = parse(html);
  for (const table of root.querySelectorAll("table")) {
    const trs = table.querySelectorAll("tr");
    if (trs.length < 2) continue;
    const headCells = trs[0].querySelectorAll("th,td").map((c: HTMLElement) => norm(c.text));
    if (!need.every((n) => headCells.some((h) => h.startsWith(n)))) continue;
    const out: Record<string, string>[] = [];
    for (const tr of trs.slice(1)) {
      const cells = tr.querySelectorAll("td").map((c: HTMLElement) => c.text.trim());
      if (cells.length < headCells.length - 1) continue;
      const row: Record<string, string> = {};
      headCells.forEach((h, i) => (row[h] = cells[i] ?? ""));
      out.push(row);
    }
    if (out.length) return out;
  }
  return [];
}

const pick = (row: Record<string, string>, ...keys: string[]) => {
  for (const k of keys) {
    const hit = Object.keys(row).find((h) => h.startsWith(k));
    if (hit) return row[hit];
  }
  return undefined;
};

function colsToObjects(data: any): any[] {
  if (Array.isArray(data?.rows) && Array.isArray(data?.cols)) {
    return data.rows.map((vals: unknown[]) => Object.fromEntries(data.cols.map((c: string, i: number) => [c, vals[i]])));
  }
  if (Array.isArray(data?.rows)) return data.rows;
  if (Array.isArray(data)) return data;
  return [];
}

/** If values look like Taka instead of million Taka, scale them. */
function toMillions(values: (number | null)[]) {
  const s = values.filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
  const med = s.length ? s[Math.floor(s.length / 2)] : 0;
  return med > 100_000 ? 1e-6 : 1;
}

/* ---------------- live prices ---------------- */

export interface LiveRow {
  symbol: string;
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  ycp: number | null;
  change: number | null;
  changePct: number | null;
  trades: number | null;
  valueMn: number | null;
  volume: number | null;
  board?: string | null;
}

function finishLive(r: LiveRow): LiveRow {
  const ref = r.ltp && r.ltp > 0 ? r.ltp : r.close;
  if (r.change == null && ref != null && r.ycp) r.change = Math.round((ref - r.ycp) * 100) / 100;
  if (r.changePct == null && r.change != null && r.ycp) r.changePct = Math.round((r.change / r.ycp) * 10000) / 100;
  return r;
}

export async function fetchLivePrices(): Promise<{ rows: LiveRow[]; via: string }> {
  try {
    const { data, via } = await getJson("api/live/prices");
    let objs = colsToObjects(data);
    if (objs.some((o) => "board" in o)) {
      // One row per trading code: the main (PUBLIC) board when it exists, otherwise the board it trades on
      // (treasury and corporate bonds trade on DEBT / YIELD boards and would otherwise be missing).
      const best = new Map<string, any>();
      for (const o of objs) {
        const code = String(o.code ?? o.tradingCode ?? o.symbol ?? "").trim();
        if (!code) continue;
        const cur = best.get(code);
        const pub = String(o.board).toUpperCase() === "PUBLIC";
        if (!cur || (pub && String(cur.board).toUpperCase() !== "PUBLIC") || (!pub && String(cur.board).toUpperCase() !== "PUBLIC" && (num(o.volume) || 0) > (num(cur.volume) || 0))) best.set(code, o);
      }
      objs = [...best.values()];
    }
    const scale = toMillions(objs.map((o) => num(o.value)));
    const rows = objs
      .map((o) =>
        finishLive({
          symbol: String(o.code ?? o.tradingCode ?? o.symbol ?? "").trim(),
          ltp: num(o.ltp),
          open: num(o.open ?? o.openp),
          high: num(o.high),
          low: num(o.low),
          close: num(o.close ?? o.closep),
          ycp: num(o.ycp),
          change: num(o.change),
          changePct: num(o.percent ?? o.changePct),
          trades: num(o.trades ?? o.trade),
          valueMn: num(o.value) == null ? null : (num(o.value) as number) * scale,
          volume: num(o.volume),
          board: o.board ? String(o.board).toUpperCase() : null,
        })
      )
      .filter((r) => r.symbol);
    if (!rows.length) throw new Error("JSON price list was empty");
    mark("livePrices", true, via);
    return { rows, via };
  } catch (e1) {
    try {
      const { html, via } = await getLegacyHtml("latest_share_price_scroll_l.php");
      const rows = tableRows(html, ["TRADING CODE", "LTP"]).map((r) =>
        finishLive({
          symbol: (pick(r, "TRADING CODE") || "").trim(),
          ltp: num(pick(r, "LTP")),
          open: null,
          high: num(pick(r, "HIGH")),
          low: num(pick(r, "LOW")),
          close: num(pick(r, "CLOSEP", "CLOSE")),
          ycp: num(pick(r, "YCP")),
          change: num(pick(r, "CHANGE")),
          changePct: null,
          trades: num(pick(r, "TRADE")),
          valueMn: num(pick(r, "VALUE")),
          volume: num(pick(r, "VOLUME")),
        })
      ).filter((r) => r.symbol);
      if (!rows.length) throw new Error("legacy price table not found");
      mark("livePrices", true, via);
      return { rows, via };
    } catch (e2) {
      const msg = `JSON: ${(e1 as Error).message}; HTML: ${(e2 as Error).message}`;
      mark("livePrices", false, undefined, msg);
      throw new Error(msg);
    }
  }
}

/* ---------------- market status & indices ---------------- */

export interface IndexValue {
  code: string;
  value: number;
  change: number | null;
  changePct: number | null;
}

export interface MarketSnapshot {
  phase: string | null;
  indices: IndexValue[];
  totals: { trades?: number | null; volume?: number | null; valueMn?: number | null; marketCapMn?: number | null };
}

const INDEX_CODES = ["DSEX", "DSES", "DS30", "DGEN", "CDSET", "DSMEX"];

function deepIndices(node: any, out: Map<string, IndexValue>, depth = 0) {
  if (!node || depth > 8) return;
  if (Array.isArray(node)) {
    node.forEach((n) => deepIndices(n, out, depth + 1));
    return;
  }
  if (typeof node !== "object") return;
  const code = String(node.code ?? node.name ?? node.index ?? node.symbol ?? "").toUpperCase().replace(/\s|INDEX/g, "");
  if (INDEX_CODES.includes(code)) {
    const value = num(node.value ?? node.capitalValue ?? node.close ?? node.current ?? node.indexValue ?? node.ltp);
    if (value && value > 100) {
      out.set(code, {
        code,
        value,
        change: num(node.change ?? node.pointChange ?? node.changePoint),
        changePct: num(node.changePct ?? node.percent ?? node.percentChange ?? node.pctChange),
      });
    }
  }
  // Shapes like { dsex: 5200.1, dsexChange: -3.2 }
  for (const c of ["dsex", "dses", "ds30", "dgen"]) {
    const v = num(node[c]);
    if (v && v > 100 && !out.has(c.toUpperCase())) {
      out.set(c.toUpperCase(), { code: c.toUpperCase(), value: v, change: num(node[`${c}Change`]), changePct: num(node[`${c}ChangePct`] ?? node[`${c}Percent`]) });
    }
  }
  for (const v of Object.values(node)) if (v && typeof v === "object") deepIndices(v, out, depth + 1);
}

export async function fetchMarketSnapshot(): Promise<MarketSnapshot> {
  const snap: MarketSnapshot = { phase: null, indices: [], totals: {} };
  try {
    const { data, via } = await getJson("api/live/market");
    snap.phase = data?.session?.phase ?? data?.phase ?? data?.marketStatus ?? null;
    const found = new Map<string, IndexValue>();
    deepIndices(data, found);
    snap.indices = [...found.values()];
    const t = data?.summary ?? data?.totals ?? data?.market ?? data;
    snap.totals = {
      trades: num(t?.trades ?? t?.totalTrade),
      volume: num(t?.volume ?? t?.totalVolume),
      valueMn: num(t?.value ?? t?.totalValue),
      marketCapMn: num(t?.marketCap) != null ? (num(t?.marketCap) as number) / (num(t?.marketCap)! > 1e9 ? 1e6 : 1) : null,
    };
    mark("market", true, via);
  } catch (e) {
    mark("market", false, undefined, (e as Error).message);
  }
  if (snap.indices.length < 3) {
    // Fallback: read the index values printed on the legacy home page.
    try {
      const { html, via } = await getLegacyHtml("");
      const text = parse(html).text.replace(/\s+/g, " ");
      for (const code of ["DSEX", "DSES", "DS30"]) {
        if (snap.indices.some((i) => i.code === code)) continue;
        const m = text.match(new RegExp(`${code}[^0-9-]{0,40}([0-9,]{3,}\\.[0-9]+)\\s*(-?[0-9.]+)?\\s*(-?[0-9.]+)?%?`));
        if (m) snap.indices.push({ code, value: num(m[1])!, change: num(m[2]), changePct: num(m[3]) });
      }
      if (!snap.phase) {
        const s = text.match(/Market Status\s*:?\s*([A-Za-z ]{3,12})/);
        if (s) snap.phase = s[1].trim();
      }
      mark("marketLegacy", true, via);
    } catch (e) {
      mark("marketLegacy", false, undefined, (e as Error).message);
    }
  }
  return snap;
}

/* ---------------- day-end archive ---------------- */

export interface DayRow {
  date: string;
  symbol: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  ltp: number | null;
  ycp: number | null;
  trades: number | null;
  valueMn: number | null;
  volume: number | null;
}

function isoDate(s: string): string | null {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const d = new Date(t);
  return isNaN(+d) ? null : d.toISOString().slice(0, 10);
}

export async function fetchDayEnd(from: string, to: string, inst?: string): Promise<{ rows: DayRow[]; via: string }> {
  try {
    const params = { from, to, inst };
    const first = await getJson("api/live/data-archive/day-end", params, 30000);
    let objs = colsToObjects(first.data);
    const size = first.data?.pageSize || objs.length;
    const pages = size ? Math.ceil((first.data?.total || 0) / size) : 1;
    for (let p = 2; p <= pages; p += 4) {
      const batch = await Promise.all(
        [p, p + 1, p + 2, p + 3].filter((x) => x <= pages).map((page) => getJson("api/live/data-archive/day-end", { ...params, page }, 30000))
      );
      for (const b of batch) objs = objs.concat(colsToObjects(b.data));
    }
    const scale = toMillions(objs.map((o) => num(o.value)));
    const rows: DayRow[] = objs
      .map((o) => ({
        date: isoDate(String(o.date ?? "")) || "",
        symbol: String(o.tradingCode ?? o.code ?? o.symbol ?? "").trim(),
        open: num(o.openp ?? o.open),
        high: num(o.high),
        low: num(o.low),
        close: num(o.closep ?? o.close),
        ltp: num(o.ltp),
        ycp: num(o.ycp),
        trades: num(o.trade ?? o.trades),
        valueMn: num(o.value) == null ? null : (num(o.value) as number) * scale,
        volume: num(o.volume),
      }))
      .filter((r) => r.date && r.symbol);
    if (!rows.length) throw new Error("JSON archive returned no rows");
    mark("dayEnd", true, first.via);
    return { rows, via: first.via };
  } catch (e1) {
    try {
      const qs = new URLSearchParams({ startDate: from, endDate: to, inst: inst || "All Instrument", archive: "data" });
      const { html, via } = await getLegacyHtml(`day_end_archive.php?${qs}`);
      const rows: DayRow[] = tableRows(html, ["DATE", "TRADING CODE"]).map((r) => ({
        date: isoDate(pick(r, "DATE") || "") || "",
        symbol: (pick(r, "TRADING CODE") || "").trim(),
        open: num(pick(r, "OPENP", "OPEN")),
        high: num(pick(r, "HIGH")),
        low: num(pick(r, "LOW")),
        close: num(pick(r, "CLOSEP", "CLOSE")),
        ltp: num(pick(r, "LTP")),
        ycp: num(pick(r, "YCP")),
        trades: num(pick(r, "TRADE")),
        valueMn: num(pick(r, "VALUE")),
        volume: num(pick(r, "VOLUME")),
      })).filter((r) => r.date && r.symbol);
      mark("dayEnd", true, via);
      return { rows, via };
    } catch (e2) {
      const msg = `JSON: ${(e1 as Error).message}; HTML: ${(e2 as Error).message}`;
      mark("dayEnd", false, undefined, msg);
      throw new Error(msg);
    }
  }
}

/* ---------------- daily market summary (index history) ---------------- */

export interface MarketDay {
  date: string;
  dsex: number | null;
  dses: number | null;
  ds30: number | null;
  dgen: number | null;
  trades: number | null;
  volume: number | null;
  valueMn: number | null;
  marketCapMn: number | null;
}

export async function fetchMarketHistory(from: string, to: string): Promise<MarketDay[]> {
  const mapJson = (o: any): MarketDay => ({
    date: isoDate(String(o.date ?? "")) || "",
    dsex: num(o.dsex),
    dses: num(o.dses),
    ds30: num(o.ds30),
    dgen: num(o.dgen),
    trades: num(o.trades ?? o.totalTrade),
    volume: num(o.volume ?? o.totalVolume),
    valueMn: num(o.value),
    marketCapMn: num(o.marketCap) == null ? null : (num(o.marketCap) as number) / 1e6,
  });
  try {
    // The endpoint caps each answer, so long ranges are split in halves until every part fits.
    const done: MarketDay[] = [];
    let pending: [string, string][] = [[from, to]];
    let via = "";
    let guard = 0;
    while (pending.length && guard++ < 12) {
      const next: [string, string][] = [];
      const results = await Promise.all(pending.map(([a, b]) => getJson("api/live/recent-market-info", { from: a, to: b }, 30000)));
      results.forEach((res, i) => {
        via = res.via;
        const rows = colsToObjects(res.data);
        const capped = !!res.data?.truncated || (res.data?.total || 0) > rows.length || rows.length >= 400;
        const [a, b] = pending[i];
        if (capped && a < b) {
          const mid = new Date((Date.parse(a) + Date.parse(b)) / 2).toISOString().slice(0, 10);
          const after = new Date(Date.parse(mid) + 86400000).toISOString().slice(0, 10);
          next.push([a, mid], [after, b]);
        } else done.push(...rows.map(mapJson));
      });
      pending = next;
    }
    const rows = done.filter((r) => r.date);
    if (!rows.length) throw new Error("no rows");
    mark("marketHistory", true, via);
    return rows;
  } catch (e1) {
    try {
      const body = new URLSearchParams({ startDate: from, endDate: to, searchRecentMarket: "Search Recent Market" });
      const { html, via } = await getLegacyHtml("recent_market_information_more.php", {
        method: "POST",
        body,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });
      const rows = tableRows(html, ["DATE", "TOTAL TRADE"]).map((r) => ({
        date: isoDate(pick(r, "DATE") || "") || "",
        trades: num(pick(r, "TOTAL TRADE")),
        volume: num(pick(r, "TOTAL VOLUME")),
        valueMn: num(pick(r, "TOTAL VALUE")),
        marketCapMn: num(pick(r, "TOTAL MARKET")),
        dsex: num(pick(r, "DSEX")),
        dses: num(pick(r, "DSES")),
        ds30: num(pick(r, "DS30")),
        dgen: num(pick(r, "DGEN")),
      })).filter((r) => r.date);
      mark("marketHistory", true, via);
      return rows;
    } catch (e2) {
      const msg = `JSON: ${(e1 as Error).message}; HTML: ${(e2 as Error).message}`;
      mark("marketHistory", false, undefined, msg);
      throw new Error(msg);
    }
  }
}

/* ---------------- index constituents ---------------- */

export async function fetchIndexMembers(code: "DSEX" | "DSES" | "DS30"): Promise<string[]> {
  try {
    const { data, via } = await getJson("api/live/index-constituents", { code });
    const list = colsToObjects(data).map((r) => String(r.code ?? r.tradingCode ?? "").trim()).filter(Boolean);
    mark(`members${code}`, true, via);
    return list;
  } catch (e) {
    mark(`members${code}`, false, undefined, (e as Error).message);
    return [];
  }
}

/* ---------------- company profile ---------------- */

const RSC_CHUNK = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;

function rscRows(html: string): Map<string, any> {
  let joined = "";
  for (const m of html.matchAll(RSC_CHUNK)) {
    try {
      joined += JSON.parse(`"${m[1]}"`);
    } catch {
      /* skip */
    }
  }
  const data = Buffer.from(joined, "utf8");
  const rows = new Map<string, any>();
  let i = 0;
  while (i < data.length) {
    const colon = data.indexOf(0x3a, i);
    if (colon < 0) break;
    const id = data.subarray(i, colon).toString();
    let j = colon + 1;
    if (data[j] === 0x54 /* T */) {
      const comma = data.indexOf(0x2c, j);
      const len = parseInt(data.subarray(j + 1, comma).toString(), 16);
      rows.set(id, data.subarray(comma + 1, comma + 1 + len).toString());
      i = comma + 1 + len;
      continue;
    }
    const nl = data.indexOf(0x0a, j);
    const end = nl < 0 ? data.length : nl;
    const raw = data.subarray(j, end).toString();
    try {
      rows.set(id, JSON.parse(raw));
    } catch {
      rows.set(id, raw);
    }
    i = end + 1;
  }
  return rows;
}

function rscResolve(v: any, rows: Map<string, any>, hops = 0): any {
  if (hops > 40) return v;
  if (Array.isArray(v)) return v.map((x) => rscResolve(x, rows, hops));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rscResolve(x, rows, hops)]));
  if (typeof v !== "string" || !v.startsWith("$")) return v;
  if (v === "$undefined") return null;
  if (v.startsWith("$$")) return v.slice(1);
  if (v.startsWith("$D")) return v.slice(2);
  if (v.startsWith("$n")) return Number(v.slice(2));
  const m = v.match(/^\$([0-9a-f]+)((?::[^:]+)*)$/);
  if (!m || !rows.has(m[1])) return v;
  let target = rows.get(m[1]);
  for (const key of m[2].split(":").filter(Boolean)) {
    if (target == null) break;
    target = Array.isArray(target) ? target[Number(key)] : target[key];
  }
  return rscResolve(target, rows, hops + 1);
}

function findDeep(v: any, test: (o: any) => boolean): any {
  const stack = [v];
  let n = 0;
  while (stack.length && n++ < 200000) {
    const cur = stack.pop();
    if (Array.isArray(cur)) stack.push(...cur);
    else if (cur && typeof cur === "object") {
      if (test(cur)) return cur;
      stack.push(...Object.values(cur));
    }
  }
  return null;
}

/** Company profile from the current site's page data (Next.js RSC payload). */
async function companyFromNewSite(code: string): Promise<Record<string, any>> {
  let last: unknown;
  for (const base of NEW_BASES) {
    try {
      const r = await get(`${base}/company/${encodeURIComponent(code)}`, {}, 20000, 0);
      const html = await r.text();
      const rows = rscRows(html);
      if (!rows.size) throw new Error(`company page for ${code} had no page data (${html.length} bytes; possibly a bot check)`);
      const company = findDeep([...rows.values()], (o) => String(o.code ?? o.tradingCode ?? "").toUpperCase() === code && ("authorizedCapital" in o || "sector" in o || "paidUpCapital" in o));
      if (!company) throw new Error(`company data for ${code} not found in the page`);
      return { ...rscResolve(company, rows), _source: base };
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/** Company profile from the legacy displayCompany.php page: label cells followed by value cells. */
export function parseLegacyCompany(html: string, code: string): Record<string, any> {
  const root = parse(html);
  const text = root.text.replace(/\s+/g, " ");
  if (!text.toUpperCase().includes(code)) throw new Error(`legacy page does not mention ${code}`);
  const map = new Map<string, string>();
  for (const tr of root.querySelectorAll("tr")) {
    const cs = tr.querySelectorAll("th,td").map((c: HTMLElement) => c.text.replace(/\s+/g, " ").trim());
    for (let i = 0; i + 1 < cs.length; i++) {
      const k = cs[i].replace(/[:*]/g, "").trim().toLowerCase();
      if (k && k.length < 60 && cs[i + 1] && !map.has(k)) map.set(k, cs[i + 1]);
    }
  }
  const get = (re: RegExp) => {
    for (const [k, v] of map) if (re.test(k)) return v;
    return null;
  };
  const nameM = text.match(/Company Name\s*:?\s*(.+?)\s*(?:Trading Code|Scrip Code)/i);
  const catM = text.match(/Market Category\s*:?\s*([ABGNZ])\b/i);
  const webM = text.match(/\b(?:https?:\/\/)?(www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
  const share = (label: string) => {
    const m = text.match(new RegExp(`${label}\\s*:?\\s*([0-9]+(?:\\.[0-9]+)?)`, "i"));
    return m ? Number(m[1]) : null;
  };
  const out: Record<string, any> = {
    code,
    name: nameM?.[1]?.trim() || null,
    sector: get(/^sector$/) || get(/^sector/),
    category: (get(/market category/) || catM?.[1] || "").trim().slice(0, 1).toUpperCase() || null,
    faceValue: num(get(/face.*value/)),
    marketLot: num(get(/market lot/)),
    paidUpCapital: num(get(/paid.?up capital/)),
    authorizedCapital: num(get(/authori[sz]ed capital/)),
    totalOutstandingSecurities: num(get(/total no\.? of outstanding|outstanding securities/)),
    listingYear: get(/listing year/),
    yearEnd: get(/year end/),
    webAddress: get(/web ?address|website/) || webM?.[1] || null,
    _source: "legacy",
  };
  const sp = { sponsorDirector: share("Sponsor\\/Director"), govt: share("Govt"), institute: share("Institute"), foreign: share("Foreign"), public: share("Public") };
  if (Object.values(sp).some((v) => v != null)) out.sharePattern = [sp];
  if (!out.sector && !out.paidUpCapital && !out.name) throw new Error(`legacy page for ${code} had no profile fields`);
  return out;
}

async function companyFromLegacy(code: string) {
  const { html, via } = await getLegacyHtml(`displayCompany.php?name=${encodeURIComponent(code)}`);
  return { ...parseLegacyCompany(html, code), _source: via };
}

/**
 * Company profile: the current site first, then the legacy site. Throws with both reasons if neither works,
 * so the superuser console can show what went wrong.
 */
export async function fetchCompanyDetails(symbol: string): Promise<Record<string, any>> {
  const code = symbol.trim().toUpperCase();
  try {
    const d = await companyFromNewSite(code);
    mark("company", true, d._source);
    return d;
  } catch (e1) {
    try {
      const d = await companyFromLegacy(code);
      mark("company", true, d._source);
      return d;
    } catch (e2) {
      const msg = `dse.com.bd: ${(e1 as Error).message}; old.dsebd.org: ${(e2 as Error).message}`;
      mark("company", false, undefined, msg);
      throw new Error(msg);
    }
  }
}

/* ---------------- P/E for all companies (one page) ---------------- */

export async function fetchAllPE(): Promise<Map<string, number>> {
  const parsePE = (html: string) => {
    const out = new Map<string, number>();
    for (const tr of parse(html).querySelectorAll("tr")) {
      const cs = tr.querySelectorAll("td").map((c: HTMLElement) => c.text.replace(/\s+/g, " ").trim());
      if (cs.length < 5) continue;
      const code = cs[1];
      if (!/^[A-Z0-9&.\-]{2,}$/.test(code) || num(cs[2]) == null) continue;
      const pe = num(cs[4]);
      if (pe != null) out.set(code, pe);
    }
    return out;
  };
  const tries: [string, () => Promise<string>][] = [
    ["dse.com.bd/pe", async () => (await get(`${NEW_BASES[0]}/pe`, {}, 25000, 1)).text()],
    ["legacy latest_PE.php", async () => (await getLegacyHtml("latest_PE.php")).html],
  ];
  const errs: string[] = [];
  for (const [name, f] of tries) {
    try {
      const m = parsePE(await f());
      if (m.size > 20) {
        mark("pe", true, name);
        return m;
      }
      errs.push(`${name}: only ${m.size} rows`);
    } catch (e) {
      errs.push(`${name}: ${(e as Error).message}`);
    }
  }
  mark("pe", false, undefined, errs.join("; "));
  throw new Error(errs.join("; "));
}

/* ---------------- every listed security (dse.com.bd/companies) ---------------- */

export interface ListedCompany {
  symbol: string;
  name: string | null;
  sector: string | null; // DSE's sector name as published
  category: string | null;
  board: string | null;
  pe: number | null;
  dividendYield: number | null;
  marketCap: number | null;
}

function toListed(o: any): ListedCompany | null {
  const pickKey = (re: RegExp) => {
    for (const [k, v] of Object.entries(o || {})) if (re.test(k) && v != null && typeof v !== "object") return v;
    return null;
  };
  const symbol = String(o.code ?? o.tradingCode ?? o.symbol ?? pickKey(/^(code|trading_?code|symbol)$/i) ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9&.\-]{2,}$/.test(symbol)) return null;
  const cat = o.category ?? o.marketCategory ?? pickKey(/categor/i);
  return {
    symbol,
    name: (o.name ?? o.companyName ?? pickKey(/^(full_?)?name$|company_?name/i) ?? null) as string | null,
    sector: (o.sector ?? o.sectorName ?? o.industry ?? pickKey(/sector|industry/i) ?? null) as string | null,
    category: cat ? String(cat).trim().slice(0, 1).toUpperCase() : null,
    board: (o.board ?? pickKey(/board/i) ?? null) as string | null,
    pe: num(o.pe ?? o.peRatio ?? pickKey(/^pe$|p_?e_?ratio/i)),
    dividendYield: num(o.dividendYield ?? pickKey(/dividend_?yield/i)),
    marketCap: num(o.marketCap ?? pickKey(/market_?cap/i)),
  };
}

/** Find the biggest list of company-like records in a page's data (code + sector). */
function largestCompanyArray(rows: Map<string, any>): any[] {
  let best: any[] = [];
  const seen = new Set<any>();
  const stack: any[] = [...rows.values()];
  let n = 0;
  while (stack.length && n++ < 300000) {
    const cur = stack.pop();
    if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
    seen.add(cur);
    if (Array.isArray(cur)) {
      if (cur.length > best.length && cur.length >= 50) {
        const sample = cur.slice(0, 20).filter((x) => x && typeof x === "object" && !Array.isArray(x));
        if (sample.length >= 10 && sample.filter((x) => ("code" in x || "tradingCode" in x || "symbol" in x) && ("sector" in x || "sectorName" in x || "industry" in x)).length >= 8) best = cur;
      }
      for (const x of cur) if (x && typeof x === "object") stack.push(x);
    } else for (const v of Object.values(cur)) if (v && typeof v === "object") stack.push(v);
  }
  return best;
}

/**
 * All securities listed on DSE (about 630: shares, mutual funds, bonds) with their sector and category.
 * Tries a JSON endpoint, then the data inside the dse.com.bd/companies page, then its HTML table,
 * and finally the legacy alphabetical list (codes only).
 */
export async function fetchCompanyList(): Promise<{ rows: ListedCompany[]; via: string; withSector: boolean }> {
  const errs: string[] = [];
  const done = (rows: ListedCompany[], via: string) => {
    const uniq = [...new Map(rows.map((r) => [r.symbol, r])).values()];
    const withSector = uniq.filter((r) => r.sector).length > uniq.length / 2;
    mark("companyList", true, via);
    return { rows: uniq, via, withSector };
  };
  try {
    const { data, via } = await getJson("api/live/companies", {}, 25000);
    const rows = colsToObjects(data).map(toListed).filter(Boolean) as ListedCompany[];
    if (rows.length > 100) return done(rows, `${via}/api/live/companies`);
    errs.push(`api/live/companies: ${rows.length} rows`);
  } catch (e) {
    errs.push(`api/live/companies: ${(e as Error).message}`);
  }
  for (const base of NEW_BASES) {
    try {
      const html = await (await get(`${base}/companies`, {}, 30000, 0)).text();
      const rows = rscRows(html);
      const arr = largestCompanyArray(rows);
      if (arr.length) {
        const list = arr.map((x) => toListed(rscResolve(x, rows))).filter(Boolean) as ListedCompany[];
        if (list.length > 100) return done(list, `${base}/companies`);
      }
      // Server-rendered table as a fallback
      const root = parse(html);
      for (const table of root.querySelectorAll("table")) {
        const trs = table.querySelectorAll("tr");
        if (trs.length < 50) continue;
        const head = trs[0].querySelectorAll("th,td").map((c: HTMLElement) => norm(c.text));
        const ci = head.findIndex((h) => /^(TRADING )?CODE|SYMBOL/.test(h));
        const si = head.findIndex((h) => /SECTOR|INDUSTRY/.test(h));
        if (ci < 0) continue;
        const ni = head.findIndex((h) => /NAME/.test(h));
        const ki = head.findIndex((h) => /CATEGORY/.test(h));
        const list = trs.slice(1).map((tr) => {
          const cs = tr.querySelectorAll("td").map((c: HTMLElement) => c.text.replace(/\s+/g, " ").trim());
          return toListed({ code: cs[ci], name: ni >= 0 ? cs[ni] : null, sector: si >= 0 ? cs[si] : null, category: ki >= 0 ? cs[ki] : null });
        }).filter(Boolean) as ListedCompany[];
        if (list.length > 100) return done(list, `${base}/companies (table)`);
      }
      errs.push(`${base}/companies: no company list found in the page (${html.length} bytes)`);
    } catch (e) {
      errs.push(`${base}/companies: ${(e as Error).message}`);
    }
  }
  try {
    const { html, via } = await getLegacyHtml("company_listing.php");
    const codes = new Set<string>();
    for (const a of parse(html).querySelectorAll("a")) {
      const m = (a.getAttribute("href") || "").match(/displayCompany\.php\?name=([^&"']+)/i);
      if (m) codes.add(decodeURIComponent(m[1]).trim().toUpperCase());
    }
    if (codes.size > 100) return done([...codes].map((symbol) => ({ symbol, name: null, sector: null, category: null, board: null, pe: null, dividendYield: null, marketCap: null })), `${via}/company_listing.php (codes only)`);
    errs.push(`company_listing.php: ${codes.size} codes`);
  } catch (e) {
    errs.push(`company_listing.php: ${(e as Error).message}`);
  }
  mark("companyList", false, undefined, errs.join("; "));
  throw new Error(errs.join("; "));
}

/* ---------------- news ---------------- */

export interface NewsItem {
  code: string;
  title: string;
  body: string;
  date: string;
  type: string;
}

export async function fetchNews(code?: string): Promise<NewsItem[]> {
  try {
    const { data, via } = await getJson("api/live/news", code ? { code } : {});
    mark("news", true, via);
    return colsToObjects(data)
      .slice(0, code ? 60 : 400)
      .map((r) => ({ code: r.code ?? r.tradingCode ?? code ?? "", title: r.summary ?? r.title ?? "", body: r.body ?? r.news ?? "", date: r.filedAt ?? r.date ?? "", type: r.type ?? "" }));
  } catch (e) {
    mark("news", false, undefined, (e as Error).message);
    return [];
  }
}

/* ---------------- dividends announced in news ---------------- */

export interface DividendNotice {
  symbol: string;
  recordDate: string;
  cashPerShare: number;
  stockPct: number;
  text: string;
}

/**
 * Reads a DSE announcement such as "The Board of Directors has recommended 35% Cash Dividend ... Record Date: 19.03.2026"
 * and returns the dividend per share (percent of face value) and the record date.
 */
export function parseDividendNews(item: { code: string; title: string; body: string }, faceValue = 10): DividendNotice | null {
  const t = `${item.title} ${item.body}`.replace(/\s+/g, " ");
  if (!/dividend/i.test(t) || /no dividend/i.test(t)) return null;
  const rec = t.match(/record\s*date\s*(?:is|:|-|for[^:]*:)?\s*(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})/i);
  if (!rec) return null;
  const year = rec[3].length === 2 ? `20${rec[3]}` : rec[3];
  const recordDate = `${year}-${rec[2].padStart(2, "0")}-${rec[1].padStart(2, "0")}`;
  if (isNaN(Date.parse(recordDate))) return null;
  const pctOf = (re: RegExp) => {
    const m = t.match(re);
    return m ? Number(m[1]) : 0;
  };
  let cashPct = pctOf(/(\d+(?:\.\d+)?)\s*%\s*(?:final\s+|interim\s+|special\s+)?cash/i) || pctOf(/cash\s+dividend\s+(?:of\s+|@\s*)?(\d+(?:\.\d+)?)\s*%/i);
  const stockPct = pctOf(/(\d+(?:\.\d+)?)\s*%\s*(?:final\s+|interim\s+)?(?:stock|bonus)/i) || pctOf(/(?:stock|bonus)\s+dividend\s+(?:of\s+|@\s*)?(\d+(?:\.\d+)?)\s*%/i);
  let cashPerShare = (cashPct / 100) * faceValue;
  const perUnit = t.match(/Tk\.?\s*(\d+(?:\.\d+)?)\s*per\s*(?:unit|share)/i);
  if (!cashPct && perUnit) cashPerShare = Number(perUnit[1]);
  if (!cashPerShare && !stockPct) return null;
  return { symbol: item.code, recordDate, cashPerShare: Math.round(cashPerShare * 10000) / 10000, stockPct, text: t.slice(0, 400) };
}
