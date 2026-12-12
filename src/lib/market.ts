import "server-only";
import { q, q1, pool, ensureReady } from "./db";
import {
  fetchLivePrices,
  fetchMarketSnapshot,
  fetchDayEnd,
  fetchMarketHistory,
  fetchIndexMembers,
  fetchCompanyDetails,
  fetchAllPE,
  fetchCompanyList,
  fetchNews,
  parseDividendNews,
  num,
  type DayRow,
  type MarketDay,
} from "./dse/source";
import { mergeRules, sessionPhase, dhakaToday, type Rules } from "./shared/rules";
import { sectorOf, instrumentType, normalizeIndustry } from "./shared/sectors";

/* ---------------- settings ---------------- */

let rulesCache: { at: number; rules: Rules } | null = null;
export async function getRules(fresh = false): Promise<Rules> {
  if (!fresh && rulesCache && Date.now() - rulesCache.at < 30_000) return rulesCache.rules;
  const row = await q1<{ value: Partial<Rules> }>("SELECT value FROM settings WHERE key = 'rules'");
  const rules = mergeRules(row?.value);
  rulesCache = { at: Date.now(), rules };
  return rules;
}
export function forgetRules() {
  rulesCache = null;
}

async function meta<T = any>(key: string): Promise<{ value: T; updated_at: string } | null> {
  return q1("SELECT value, updated_at FROM live_meta WHERE key = $1", [key]);
}
async function setMeta(key: string, value: unknown) {
  await q(
    `INSERT INTO live_meta (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)]
  );
}

async function logSync(job: string, ok: boolean, rows: number, message: string, started: Date) {
  await q("INSERT INTO sync_log (job, ok, rows, message, started_at, finished_at) VALUES ($1,$2,$3,$4,$5, now())", [
    job,
    ok,
    rows,
    message.slice(0, 1000),
    started,
  ]).catch(() => {});
}

/* ---------------- bulk writers ---------------- */

export async function upsertDaily(rows: DayRow[]) {
  if (!rows.length) return 0;
  await ensureReady();
  let n = 0;
  for (let i = 0; i < rows.length; i += 2000) {
    const part = rows.slice(i, i + 2000);
    const col = <K extends keyof DayRow>(k: K) => part.map((r) => r[k]);
    const r = await pool().query(
      `INSERT INTO daily_prices (symbol, date, open, high, low, close, ltp, ycp, trades, value_mn, volume)
       SELECT * FROM unnest($1::text[], $2::date[], $3::float8[], $4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::float8[], $9::int[], $10::float8[], $11::bigint[])
       ON CONFLICT (symbol, date) DO UPDATE SET
         open = COALESCE(EXCLUDED.open, daily_prices.open), high = EXCLUDED.high, low = EXCLUDED.low,
         close = EXCLUDED.close, ltp = EXCLUDED.ltp, ycp = COALESCE(EXCLUDED.ycp, daily_prices.ycp),
         trades = EXCLUDED.trades, value_mn = EXCLUDED.value_mn, volume = EXCLUDED.volume`,
      [
        col("symbol"),
        col("date"),
        col("open"),
        col("high"),
        col("low"),
        col("close"),
        col("ltp"),
        col("ycp"),
        part.map((r) => (r.trades == null ? null : Math.round(r.trades))),
        col("valueMn"),
        part.map((r) => (r.volume == null ? null : Math.round(r.volume))),
      ]
    );
    n += r.rowCount || 0;
  }
  return n;
}

export async function upsertIndexDays(rows: MarketDay[]) {
  let n = 0;
  for (const r of rows) {
    if (!r.date) continue;
    await q(
      `INSERT INTO index_daily (date, dsex, dses, ds30, dgen, trades, volume, value_mn, market_cap_mn)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (date) DO UPDATE SET
         dsex = COALESCE(EXCLUDED.dsex, index_daily.dsex), dses = COALESCE(EXCLUDED.dses, index_daily.dses),
         ds30 = COALESCE(EXCLUDED.ds30, index_daily.ds30), dgen = COALESCE(EXCLUDED.dgen, index_daily.dgen),
         trades = COALESCE(EXCLUDED.trades, index_daily.trades), volume = COALESCE(EXCLUDED.volume, index_daily.volume),
         value_mn = COALESCE(EXCLUDED.value_mn, index_daily.value_mn), market_cap_mn = COALESCE(EXCLUDED.market_cap_mn, index_daily.market_cap_mn)`,
      [r.date, r.dsex, r.dses, r.ds30, r.dgen, r.trades, r.volume, r.valueMn, r.marketCapMn]
    );
    n++;
  }
  return n;
}

async function ensureCompanies(symbols: string[]) {
  if (!symbols.length) return;
  await q(
    `INSERT INTO companies (symbol, instrument_type) SELECT s, 'equity' FROM unnest($1::text[]) AS s ON CONFLICT (symbol) DO NOTHING`,
    [symbols]
  );
}

/* ---------------- live refresh ---------------- */

export interface LiveState {
  updatedAt: string | null;
  phase: string;
  dsePhase: string | null;
  tradeDate: string | null;
  indices: { code: string; value: number; change: number | null; changePct: number | null }[];
  totals: Record<string, number | null>;
  source: string | null;
  error: string | null;
}

/**
 * Pull the live board from DSE if our copy is stale. Several visitors may call this at once, so the freshness
 * check uses the database clock and a row lock: only one request fetches, the rest read what it stored.
 */
export async function refreshLive(force = false): Promise<{ refreshed: boolean; error?: string }> {
  const rules = await getRules();
  const ph = sessionPhase(rules);
  const maxAge = ph.phase === "open" || ph.phase === "post" ? 30 : 15 * 60;
  const last = await meta("lastRefresh");
  const age = last ? (Date.now() - Date.parse(last.updated_at)) / 1000 : Infinity;
  if (!force && age < maxAge) return { refreshed: false };

  // Claim the refresh: bump the timestamp first so parallel requests skip.
  const claimed = await q(
    `INSERT INTO live_meta (key, value, updated_at) VALUES ('lastRefresh', '"claim"', now())
     ON CONFLICT (key) DO UPDATE SET value = '"claim"', updated_at = now()
     WHERE live_meta.updated_at < now() - make_interval(secs => $1)
     RETURNING key`,
    [force ? 0 : maxAge]
  );
  if (!claimed.length && !force) return { refreshed: false };

  const started = new Date();
  try {
    const [{ rows, via }, snap] = await Promise.all([fetchLivePrices(), fetchMarketSnapshot()]);
    const tradeDate = await liveTradeDate(rows, rules);
    await ensureReady();
    const col = (k: keyof (typeof rows)[number]) => rows.map((r) => r[k]);
    await pool().query(
      `INSERT INTO live_quotes (symbol, ltp, open, high, low, close, ycp, change, change_pct, trades, value_mn, volume, trade_date, board, updated_at)
       SELECT s, l, o, h, lo, c, y, ch, cp, t, v, vol, $13::date, b, now()
       FROM unnest($1::text[], $2::float8[], $3::float8[], $4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::float8[], $9::float8[], $10::int[], $11::float8[], $12::bigint[], $14::text[])
         AS x(s, l, o, h, lo, c, y, ch, cp, t, v, vol, b)
       ON CONFLICT (symbol) DO UPDATE SET ltp = EXCLUDED.ltp, open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low,
         close = EXCLUDED.close, ycp = EXCLUDED.ycp, change = EXCLUDED.change, change_pct = EXCLUDED.change_pct,
         trades = EXCLUDED.trades, value_mn = EXCLUDED.value_mn, volume = EXCLUDED.volume, trade_date = EXCLUDED.trade_date, board = EXCLUDED.board, updated_at = now()`,
      [
        col("symbol"),
        col("ltp"),
        col("open"),
        col("high"),
        col("low"),
        col("close"),
        col("ycp"),
        col("change"),
        col("changePct"),
        rows.map((r) => (r.trades == null ? null : Math.round(r.trades))),
        col("valueMn"),
        rows.map((r) => (r.volume == null ? null : Math.round(r.volume))),
        tradeDate,
        rows.map((r) => r.board ?? null),
      ]
    );
    await ensureCompanies(rows.map((r) => r.symbol));
    // Once a week, refresh the full list of listed securities (names, sectors, categories) from DSE.
    const listAt = await meta<string>("companyListAt");
    if (!listAt || Date.now() - Date.parse(listAt.updated_at) > 7 * 86400000) {
      await syncCompanyList().catch((e) => logSync("companyList", false, 0, (e as Error).message, started));
    }
    const totals = {
      trades: snap.totals.trades ?? rows.reduce((a, r) => a + (r.trades || 0), 0),
      volume: snap.totals.volume ?? rows.reduce((a, r) => a + (r.volume || 0), 0),
      valueMn: snap.totals.valueMn ?? Math.round(rows.reduce((a, r) => a + (r.valueMn || 0), 0) * 100) / 100,
      marketCapMn: snap.totals.marketCapMn ?? null,
    };
    await setMeta("live", { phase: ph.phase, dsePhase: snap.phase, tradeDate, indices: snap.indices, totals, source: via, error: null });
    await setMeta("lastRefresh", started.toISOString());

    if (ph.phase === "open" || ph.phase === "post") await recordTicks(rows, snap.indices);
    if (tradeDate && (ph.phase === "post" || ph.phase === "closed")) await persistSessionClose(tradeDate, rows, snap.indices, totals);
    return { refreshed: true };
  } catch (e) {
    const msg = (e as Error).message;
    const prev = await meta("live");
    await setMeta("live", { ...(prev?.value || {}), error: msg });
    await logSync("live", false, 0, msg, started);
    return { refreshed: false, error: msg };
  }
}

/**
 * Which session does the live board describe? On a trading day after the bell it is today. Before the bell,
 * on weekends and on holidays DSE keeps showing the last session, which we already hold, so null is returned.
 */
async function liveTradeDate(rows: { symbol: string; volume: number | null; close: number | null; ltp: number | null }[], rules: Rules) {
  const ph = sessionPhase(rules);
  if (ph.phase === "weekend" || ph.phase === "pre") return null;
  const lastDay = await q1<{ d: string }>("SELECT max(date)::text AS d FROM daily_prices WHERE date < $1", [ph.date]);
  if (lastDay?.d) {
    // Holiday check: if the board is identical to the last stored session, the market did not open today.
    const top = [...rows].sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, 15);
    const prev = await q<{ symbol: string; volume: number; close: number }>(
      "SELECT symbol, volume, close FROM daily_prices WHERE date = $1 AND symbol = ANY($2)",
      [lastDay.d, top.map((r) => r.symbol)]
    );
    const same = prev.length >= 10 && prev.every((p) => {
      const r = top.find((t) => t.symbol === p.symbol);
      return r && r.volume === p.volume && (r.close ?? r.ltp) === p.close;
    });
    if (same) return null;
  }
  return ph.date;
}

async function recordTicks(rows: { symbol: string; ltp: number | null; volume: number | null }[], indices: { code: string; value: number }[]) {
  const ts = new Date(Math.floor(Date.now() / 60000) * 60000).toISOString(); // one tick per minute at most
  const items = [
    ...rows.filter((r) => r.ltp && r.ltp > 0).map((r) => [r.symbol, r.ltp, r.volume] as const),
    ...indices.map((i) => [i.code, i.value, null] as const),
  ];
  if (!items.length) return;
  await pool().query(
    `INSERT INTO intraday_ticks (symbol, ts, price, volume)
     SELECT s, $4::timestamptz, p, v FROM unnest($1::text[], $2::float8[], $3::bigint[]) AS x(s, p, v)
     ON CONFLICT (symbol, ts) DO UPDATE SET price = EXCLUDED.price, volume = EXCLUDED.volume`,
    [items.map((i) => i[0]), items.map((i) => i[1]), items.map((i) => (i[2] == null ? null : Math.round(i[2]))), ts]
  );
}

/** Store today's closing board in the history tables (so it can be revisited later with the back arrow). */
async function persistSessionClose(
  date: string,
  rows: Awaited<ReturnType<typeof fetchLivePrices>>["rows"],
  indices: { code: string; value: number }[],
  totals: Record<string, number | null>
) {
  const already = await meta<string>("persistedDate");
  const day: DayRow[] = rows
    .filter((r) => (r.close ?? r.ltp) && (r.close ?? r.ltp)! > 0)
    .map((r) => ({
      date,
      symbol: r.symbol,
      open: r.open,
      high: r.high,
      low: r.low,
      close: r.close && r.close > 0 ? r.close : r.ltp,
      ltp: r.ltp,
      ycp: r.ycp,
      trades: r.trades,
      valueMn: r.valueMn,
      volume: r.volume,
    }));
  await upsertDaily(day);
  const get = (c: string) => indices.find((i) => i.code === c)?.value ?? null;
  await upsertIndexDays([
    {
      date,
      dsex: get("DSEX"),
      dses: get("DSES"),
      ds30: get("DS30"),
      dgen: get("DGEN"),
      trades: totals.trades ?? null,
      volume: totals.volume ?? null,
      valueMn: totals.valueMn ?? null,
      marketCapMn: totals.marketCapMn ?? null,
    },
  ]);
  if (already?.value !== date) {
    await setMeta("persistedDate", date);
    await logSync("close", true, day.length, `Stored closing prices for ${date}`, new Date());
  }
}

export async function liveState(): Promise<LiveState> {
  const m = await meta<any>("live");
  const last = await meta<string>("lastRefresh");
  const rules = await getRules();
  return {
    updatedAt: last?.value && last.value !== "claim" ? last.value : last?.updated_at ?? null,
    phase: sessionPhase(rules).phase,
    dsePhase: m?.value?.dsePhase ?? null,
    tradeDate: m?.value?.tradeDate ?? null,
    indices: m?.value?.indices ?? [],
    totals: m?.value?.totals ?? {},
    source: m?.value?.source ?? null,
    error: m?.value?.error ?? null,
  };
}

/* ---------------- history sync (used by the admin backfill and the daily job) ---------------- */

export async function syncRange(from: string, to: string) {
  const started = new Date();
  try {
    const { rows } = await fetchDayEnd(from, to);
    const n = await upsertDaily(rows);
    await ensureCompanies([...new Set(rows.map((r) => r.symbol))]);
    let idx = 0;
    try {
      idx = await upsertIndexDays(await fetchMarketHistory(from, to));
    } catch (e) {
      await logSync("indexHistory", false, 0, (e as Error).message, started);
    }
    await logSync("history", true, n, `${from} to ${to}: ${n} price rows, ${idx} index days`, started);
    return { prices: n, indexDays: idx };
  } catch (e) {
    await logSync("history", false, 0, `${from} to ${to}: ${(e as Error).message}`, started);
    throw e;
  }
}

export async function syncMembers() {
  const out: Record<string, number> = {};
  for (const code of ["DSEX", "DSES", "DS30"] as const) {
    const list = await fetchIndexMembers(code);
    out[code] = list.length;
    if (!list.length) continue;
    await ensureCompanies(list);
    await q(`UPDATE companies SET indices = array_remove(indices, $1) WHERE $1 = ANY(indices) AND NOT (symbol = ANY($2))`, [code, list]);
    await q(`UPDATE companies SET indices = array_append(indices, $1) WHERE symbol = ANY($2) AND NOT ($1 = ANY(indices))`, [code, list]);
  }
  return out;
}

function findKey(o: Record<string, any>, re: RegExp): any {
  for (const [k, v] of Object.entries(o || {})) if (re.test(k) && v != null && typeof v !== "object") return v;
  return null;
}

function domainOf(url: string | null): string | null {
  if (!url) return null;
  const s = String(url).trim();
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/i);
  return m ? m[1].toLowerCase() : null;
}

export async function syncCompany(symbol: string): Promise<boolean> {
  let d: Record<string, any>;
  try {
    d = await fetchCompanyDetails(symbol);
  } catch (e) {
    await q("UPDATE companies SET details_attempted_at = now(), details_error = $2 WHERE symbol = $1", [symbol, (e as Error).message.slice(0, 500)]);
    throw e;
  }
  const industry = normalizeIndustry(d.sector ?? d.industry ?? null);
  const face = num(d.faceValue);
  const paid = num(d.paidUpCapital);
  // DSE prints capital in million Taka.
  const paidTk = paid == null ? null : paid < 1e7 ? paid * 1e6 : paid;
  const totalShares = num(findKey(d, /^total.*(securit|share)|outstanding/i)) ?? (paidTk && face ? paidTk / face : null);
  const website = findKey(d, /web|site|url/i);
  const logo = findKey(d, /logo/i);
  const trimmed = { ...d };
  if (Array.isArray(trimmed.recentAnnouncements)) trimmed.recentAnnouncements = trimmed.recentAnnouncements.slice(0, 15);
  await q(
    `INSERT INTO companies (symbol) VALUES ($1) ON CONFLICT DO NOTHING`,
    [symbol]
  );
  await q(
    `UPDATE companies SET name = COALESCE($2, name),
       industry = CASE WHEN industry_source IN ('manual', 'dse-list') AND industry IS NOT NULL THEN industry ELSE COALESCE($3, industry) END,
       sector = CASE WHEN industry_source IN ('manual', 'dse-list') AND industry IS NOT NULL THEN sector ELSE COALESCE($4, sector) END,
       industry_source = CASE WHEN industry_source IN ('manual', 'dse-list') AND industry IS NOT NULL THEN industry_source WHEN $3::text IS NOT NULL THEN 'profile' ELSE industry_source END,
       category = COALESCE($5, category),
       instrument_type = CASE WHEN industry_source IN ('manual', 'dse-list') AND industry IS NOT NULL THEN instrument_type ELSE $6 END, face_value = $7, market_lot = $8, paid_up_capital = $9, authorized_capital = $10, total_shares = $11,
       eps = $12, nav = $13, pe = $14, dividend_yield = $15, year_end = $16, agm_date = $17, listing_year = $18,
       website = COALESCE($19, website), logo_url = COALESCE($20, logo_url), details = $21, details_updated_at = now(), details_attempted_at = now(), details_error = NULL, updated_at = now()
     WHERE symbol = $1`,
    [
      symbol,
      d.name ?? d.companyName ?? null,
      industry,
      industry ? sectorOf(industry) : null,
      d.category ? String(d.category).trim().toUpperCase().slice(0, 1) : null,
      instrumentType(symbol, industry),
      face,
      num(d.marketLot),
      paidTk,
      num(d.authorizedCapital) == null ? null : num(d.authorizedCapital)! < 1e7 ? num(d.authorizedCapital)! * 1e6 : num(d.authorizedCapital),
      totalShares,
      num(d.eps),
      num(d.nav),
      num(d.pe),
      num(d.dividendYield),
      d.yearEnd ?? null,
      d.agmDate ?? null,
      d.listingYear ?? findKey(d, /listing/i),
      domainOf(website),
      logo && /^https?:|^\//.test(String(logo)) ? String(logo).replace(/^\//, "https://dse.com.bd/") : null,
      JSON.stringify(trimmed),
    ]
  );
  return true;
}

/**
 * Fill in company profiles that are missing or older than 30 days, a few at a time. Companies that just failed
 * go to the back of the queue (retried after 2 hours), so one blocked page cannot stall the whole job.
 */
export async function syncCompanies(limit = 4) {
  const pending = `(details_updated_at IS NULL OR details_updated_at < now() - interval '30 days')`;
  const rows = await q<{ symbol: string }>(
    `SELECT symbol FROM companies WHERE ${pending} AND (details_attempted_at IS NULL OR details_attempted_at < now() - interval '2 hours')
     ORDER BY details_attempted_at NULLS FIRST, details_updated_at NULLS FIRST, symbol LIMIT $1`,
    [limit]
  );
  const errors: { symbol: string; error: string }[] = [];
  const results = await Promise.all(
    rows.map((r) =>
      syncCompany(r.symbol).catch((e) => {
        errors.push({ symbol: r.symbol, error: (e as Error).message });
        return false;
      })
    )
  );
  const left = await q1<{ n: number; retry: number }>(
    `SELECT count(*) FILTER (WHERE details_attempted_at IS NULL OR details_attempted_at < now() - interval '2 hours')::int AS n,
            count(*)::int AS retry FROM companies WHERE ${pending}`
  );
  const done = results.filter(Boolean).length;
  return { done, tried: rows.length, remaining: left?.n ?? 0, failedForNow: Math.max(0, (left?.retry ?? 0) - (left?.n ?? 0)), errors };
}

/** P/E of every company from DSE's P/E page; also fills EPS (price / P/E) where the profile has none. */
export async function syncPE() {
  const m = await fetchAllPE();
  const codes = [...m.keys()];
  await ensureCompanies(codes);
  await q(
    `UPDATE companies c SET pe = x.pe,
       eps = COALESCE(c.eps, CASE WHEN x.pe > 0 THEN (SELECT COALESCE(NULLIF(l.ltp,0), l.close) FROM live_quotes l WHERE l.symbol = c.symbol) / x.pe END),
       updated_at = now()
     FROM unnest($1::text[], $2::float8[]) AS x(symbol, pe) WHERE c.symbol = x.symbol`,
    [codes, codes.map((k) => m.get(k))]
  );
  return { companies: codes.length };
}

/**
 * Every security listed on DSE with its official sector and category (dse.com.bd/companies). This is the main
 * source for industries; an industry set by the superuser is never overwritten.
 */
export async function syncCompanyList() {
  const started = new Date();
  const { rows, via, withSector } = await fetchCompanyList();
  await ensureCompanies(rows.map((r) => r.symbol));
  let updated = 0;
  for (const r of rows) {
    const ind = normalizeIndustry(r.sector);
    const res = await q(
      `UPDATE companies SET
         name = COALESCE($2, name),
         industry = CASE WHEN industry_source = 'manual' THEN industry ELSE COALESCE($3, industry) END,
         sector = CASE WHEN industry_source = 'manual' THEN sector ELSE COALESCE($4, sector) END,
         industry_source = CASE WHEN industry_source = 'manual' THEN 'manual' WHEN $3::text IS NOT NULL THEN 'dse-list' ELSE industry_source END,
         instrument_type = CASE WHEN industry_source = 'manual' THEN instrument_type WHEN $3::text IS NOT NULL THEN $5 ELSE instrument_type END,
         category = COALESCE($6, category), board = COALESCE($7, board), pe = COALESCE($8, pe), dividend_yield = COALESCE($9, dividend_yield),
         listed = TRUE, updated_at = now()
       WHERE symbol = $1 RETURNING symbol`,
      [r.symbol, r.name, ind, ind ? sectorOf(ind) : null, instrumentType(r.symbol, ind), r.category, r.board, r.pe, r.dividendYield]
    );
    updated += res.length;
  }
  if (rows.length > 300) await q("UPDATE companies SET listed = FALSE WHERE NOT (symbol = ANY($1)) AND listed IS DISTINCT FROM FALSE", [rows.map((r) => r.symbol)]);
  await setMeta("companyListAt", new Date().toISOString());
  await logSync("companyList", true, updated, `${rows.length} securities from ${via}${withSector ? "" : " (no sectors on this source)"}`, started);
  return { listed: rows.length, updated, via, withSector };
}

/** Store dividends found in DSE announcements as record-date actions for everyone. */
export async function saveDividendNotices(items: { code: string; title: string; body: string }[]) {
  let saved = 0;
  const faces = new Map<string, number>();
  for (const it of items) {
    const code = String(it.code || "").toUpperCase();
    if (!code) continue;
    if (!faces.has(code)) faces.set(code, (await q1<{ f: number }>("SELECT face_value AS f FROM companies WHERE symbol = $1", [code]))?.f || 10);
    const d = parseDividendNews({ ...it, code }, faces.get(code));
    if (!d) continue;
    const r = await q(
      `INSERT INTO corporate_actions (symbol, record_date, cash_per_share, stock_pct, source, note)
       VALUES ($1,$2,$3,$4,'dse-news',$5)
       ON CONFLICT (symbol, record_date, COALESCE(user_id, 0)) DO UPDATE SET cash_per_share = EXCLUDED.cash_per_share, stock_pct = EXCLUDED.stock_pct, note = EXCLUDED.note
       WHERE corporate_actions.source = 'dse-news'
       RETURNING id`,
      [code, d.recordDate, d.cashPerShare, d.stockPct, d.text.slice(0, 300)]
    );
    saved += r.length;
  }
  return saved;
}

/** Read the announcements of a few companies at a time and record any dividends with a record date. */
export async function scanDividends(limit = 8) {
  const rows = await q<{ symbol: string }>(
    `SELECT symbol FROM companies WHERE COALESCE(instrument_type,'equity') <> 'bond' ORDER BY news_scanned_at NULLS FIRST, symbol LIMIT $1`,
    [limit]
  );
  let found = 0;
  await Promise.all(
    rows.map(async (r) => {
      const items = await fetchNews(r.symbol);
      found += await saveDividendNotices(items);
      await q("UPDATE companies SET news_scanned_at = now() WHERE symbol = $1", [r.symbol]);
    })
  );
  const left = await q1<{ n: number }>("SELECT count(*)::int AS n FROM companies WHERE news_scanned_at IS NULL OR news_scanned_at < now() - interval '12 hours'");
  return { scanned: rows.length, found, remaining: left?.n ?? 0 };
}

/** Daily job: store the close, fill any gap in history, expire stale orders, tidy up. */
export async function dailyJob() {
  const out: Record<string, unknown> = {};
  out.live = await refreshLive(true);
  const lastIdx = await q1<{ d: string | null }>("SELECT max(date)::text AS d FROM daily_prices");
  const today = dhakaToday();
  if (lastIdx?.d) {
    const from = new Date(Date.parse(lastIdx.d) + 86400000).toISOString().slice(0, 10);
    if (from <= today) {
      try {
        out.gap = await syncRange(from, today);
      } catch (e) {
        out.gap = (e as Error).message;
      }
    }
  }
  out.members = await syncMembers().catch((e) => (e as Error).message);
  out.companyList = await syncCompanyList().catch((e) => (e as Error).message);
  out.companies = await syncCompanies(6).catch((e) => (e as Error).message);
  // New dividend announcements across the market, then a rotating batch of company news pages.
  out.dividends = await fetchNews()
    .then((items) => saveDividendNotices(items))
    .catch((e) => (e as Error).message);
  out.dividendScan = await scanDividends(10).catch((e) => (e as Error).message);
  await q("DELETE FROM intraday_ticks WHERE ts < now() - interval '7 days'");
  return out;
}

/* ---------------- reads ---------------- */

export async function tradingDays(limit = 4000): Promise<string[]> {
  const rows = await q<{ d: string }>(
    `SELECT d::text FROM (SELECT DISTINCT date AS d FROM daily_prices) x ORDER BY d DESC LIMIT $1`,
    [limit]
  );
  return rows.map((r) => r.d).reverse();
}
