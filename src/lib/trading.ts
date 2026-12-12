import "server-only";
import type { PoolClient } from "pg";
import { q, q1, tx, audit } from "./db";
import { HttpError } from "./auth";
import { getRules, tradingDays, liveState } from "./market";
import { replay, type LedgerEntry, type CorpAction, tradingDaysBetween } from "./shared/ledger";
import { priceBand, commission, settlementFor, sessionPhase, dhakaToday, roundTick, type Rules } from "./shared/rules";
import { sma, rsi } from "./shared/indicators";

export interface OrderInput {
  symbol: string;
  side: "buy" | "sell";
  orderType: "market" | "limit" | "historical";
  quantity: number;
  limitPrice?: number | null;
  date?: string | null; // for historical
  rationale?: string;
  tags?: string[];
  context?: Record<string, unknown>;
}

const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export async function loadLedger(userId: number, c?: PoolClient): Promise<LedgerEntry[]> {
  const sql = `SELECT id, kind, symbol, quantity, price, gross, fees, cash, trade_date::text AS trade_date, created_at, rationale, tags, context, note, order_id
               FROM ledger WHERE user_id = $1 ORDER BY trade_date, id`;
  if (c) return (await c.query(sql, [userId])).rows;
  return q<LedgerEntry>(sql, [userId]);
}

async function categories(symbols: string[]) {
  if (!symbols.length) return new Map<string, string>();
  const rows = await q<{ symbol: string; category: string | null }>("SELECT symbol, category FROM companies WHERE symbol = ANY($1)", [symbols]);
  return new Map(rows.map((r) => [r.symbol, r.category || ""]));
}

/** Dividends and bonus issues that apply to a user: everyone's (DSE / superuser) plus the user's own entries. */
export async function loadActions(userId: number | null): Promise<CorpAction[]> {
  return q<CorpAction>(
    `SELECT id, symbol, record_date::text AS record_date, cash_per_share, stock_pct, note, source FROM corporate_actions
     WHERE user_id IS NULL ${userId ? "OR user_id = $1" : ""} ORDER BY record_date, id`,
    userId ? [userId] : []
  );
}

/** Validate a whole ledger (used after every change, inside the same transaction). */
export async function validateLedger(entries: LedgerEntry[], rules: Rules, userId: number | null = null, upTo?: string) {
  const cal = await tradingDays();
  const actions = rules.autoDividends ? await loadActions(userId) : [];
  const syms = new Set([...(entries.map((e) => e.symbol).filter(Boolean) as string[])]);
  const cats = await categories([...syms]);
  return replay(entries, {
    calendar: cal,
    settlementOf: (s) => settlementFor(rules, cats.get(s)),
    checkSettlement: rules.enforceSettlement,
    actions: actions.filter((a) => syms.has(a.symbol)),
    dividendTaxPct: rules.dividendTaxPct,
    today: dhakaToday(),
    upTo,
  });
}

async function snapshotContext(symbol: string, date: string) {
  const rows = await q<{ date: string; close: number; high: number; low: number; volume: number }>(
    `SELECT date::text, close, high, low, volume FROM daily_prices WHERE symbol = $1 AND date <= $2 AND close > 0 ORDER BY date DESC LIMIT 260`,
    [symbol, date]
  );
  const asc = rows.reverse();
  const closes = asc.map((r) => r.close);
  const last = (a: (number | null)[]) => a[a.length - 1] ?? null;
  const company = await q1(`SELECT name, industry, category, pe, eps, nav FROM companies WHERE symbol = $1`, [symbol]);
  return {
    asOf: date,
    sma20: last(sma(closes, 20)),
    sma50: last(sma(closes, 50)),
    rsi14: last(rsi(closes, 14)),
    high52w: asc.length ? Math.max(...asc.map((r) => r.high || r.close)) : null,
    low52w: asc.length ? Math.min(...asc.map((r) => r.low || r.close)) : null,
    avgVolume20: asc.length ? Math.round(asc.slice(-20).reduce((a, r) => a + (r.volume || 0), 0) / Math.min(20, asc.length)) : null,
    pe: company?.pe ?? null,
    eps: company?.eps ?? null,
    nav: company?.nav ?? null,
    category: company?.category ?? null,
    industry: company?.industry ?? null,
  };
}

function checkRationale(rules: Rules, input: OrderInput) {
  const r = (input.rationale || "").trim();
  if (rules.requireRationale && r.length < rules.minRationaleChars) {
    throw new HttpError(400, `Write at least ${rules.minRationaleChars} characters explaining why you are making this trade. Your instructor sees this.`);
  }
}

async function equityNow(userId: number, entries: LedgerEntry[], rules: Rules) {
  const r = await validateLedger(entries, rules, userId);
  let value = r.cash;
  const syms = [...r.positions.values()].filter((p) => p.qty > 0).map((p) => p.symbol);
  if (syms.length) {
    const prices = await q<{ symbol: string; p: number }>(
      `SELECT symbol, COALESCE(NULLIF(ltp, 0), close) AS p FROM live_quotes WHERE symbol = ANY($1)`,
      [syms]
    );
    const pm = new Map(prices.map((x) => [x.symbol, x.p]));
    for (const p of r.positions.values()) value += p.qty * (pm.get(p.symbol) || 0);
  }
  return { equity: value, replay: r };
}

/** Money and shares tied up by open orders. */
async function reserved(userId: number, rules: Rules, c?: PoolClient) {
  const sql = `SELECT symbol, side, quantity, limit_price FROM orders WHERE user_id = $1 AND status = 'open'`;
  const rows = c ? (await c.query(sql, [userId])).rows : await q(sql, [userId]);
  let cash = 0;
  const shares = new Map<string, number>();
  for (const o of rows) {
    if (o.side === "buy") {
      const g = o.quantity * (o.limit_price || 0);
      cash += g + commission(rules, g);
    } else shares.set(o.symbol, (shares.get(o.symbol) || 0) + o.quantity);
  }
  return { cash, shares };
}

export async function placeOrder(userId: number, input: OrderInput, actorId = userId) {
  const rules = await getRules();
  const symbol = input.symbol.trim().toUpperCase();
  const qty = Math.floor(Number(input.quantity));
  if (!qty || qty <= 0) throw new HttpError(400, "Quantity must be a whole number above zero.");
  if (qty % rules.marketLot !== 0) throw new HttpError(400, `Quantity must be a multiple of the market lot (${rules.marketLot}).`);
  checkRationale(rules, input);

  const company = await q1<{ symbol: string; category: string | null; instrument_type: string }>(
    "SELECT symbol, category, instrument_type FROM companies WHERE symbol = $1",
    [symbol]
  );
  if (!company) throw new HttpError(404, `${symbol} is not a listed instrument we have data for.`);
  if (rules.blockZCategory && input.side === "buy" && company.category === "Z") {
    throw new HttpError(400, `${symbol} is in the Z category, which this course does not allow buying.`);
  }

  const today = dhakaToday();
  const ph = sessionPhase(rules);
  let fillPrice: number | null = null;
  let tradeDate = today;
  let status: "filled" | "open" = "filled";
  let dayVolume = 0;
  let ycp: number | null = null;

  if (input.orderType === "historical") {
    if (!rules.allowBackdated) throw new HttpError(400, "Trading at past prices is turned off by the superuser.");
    const d = String(input.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new HttpError(400, "Pick the past date to trade on.");
    if (d > today || (d === today && (ph.phase === "open" || ph.phase === "pre"))) {
      throw new HttpError(400, "Past-price trades must be dated before today's session. Use a market or limit order for today.");
    }
    if (rules.backdatedMaxDays != null) {
      const age = (Date.parse(today) - Date.parse(d)) / 86400000;
      if (age > rules.backdatedMaxDays) throw new HttpError(400, `Trades can be dated at most ${rules.backdatedMaxDays} days back.`);
    }
    const day = await q1<{ close: number; volume: number; ycp: number }>(
      "SELECT close, volume, ycp FROM daily_prices WHERE symbol = $1 AND date = $2",
      [symbol, d]
    );
    if (!day || !day.close) throw new HttpError(400, `There is no stored closing price for ${symbol} on ${d}. The market may have been closed, or that day's data has not been loaded yet.`);
    if (!day.volume) throw new HttpError(400, `${symbol} did not trade on ${d}, so no shares could have changed hands.`);
    fillPrice = day.close;
    tradeDate = d;
    dayVolume = day.volume;
    ycp = day.ycp;
  } else {
    const live = await liveState();
    const quote = await q1<{ ltp: number; close: number; ycp: number; volume: number; high: number; low: number; trade_date: string | null }>(
      "SELECT ltp, close, ycp, volume, high, low, trade_date::text FROM live_quotes WHERE symbol = $1",
      [symbol]
    );
    if (!quote) throw new HttpError(400, `No live quote for ${symbol} yet. Open the market board to load prices.`);
    ycp = quote.ycp;
    const band = priceBand(rules, quote.ycp);
    const marketOpen = ph.phase === "open" || ph.phase === "post";
    if (rules.enforceHours && marketOpen && !quote.trade_date) {
      throw new HttpError(400, "DSE has not published prices for today's session (it may be a holiday). Try again once trading starts.");
    }
    if (input.orderType === "market") {
      if (rules.enforceHours && !marketOpen) {
        throw new HttpError(
          400,
          `The market is ${ph.phase === "weekend" ? "closed for the weekend" : ph.phase === "pre" ? "not open yet" : "closed"}. DSE trades ${rules.sessionOpen} to ${rules.sessionClose}, Sunday to Thursday. You can place a limit order for the next session, or trade at a past closing price.`
        );
      }
      const p = ph.phase === "post" ? quote.close || quote.ltp : quote.ltp || quote.close;
      if (!p || p <= 0) throw new HttpError(400, `${symbol} has not traded yet today, so there is no market price to fill at. Place a limit order instead.`);
      fillPrice = p;
      dayVolume = Math.max(quote.volume || 0, (await q1<{ v: number }>("SELECT volume AS v FROM daily_prices WHERE symbol = $1 ORDER BY date DESC LIMIT 1", [symbol]))?.v || 0);
    } else {
      if (ph.phase === "post" && rules.enforceHours) throw new HttpError(400, "During the post-close session DSE only accepts trades at the closing price. Use a market order.");
      const lp = Number(input.limitPrice);
      if (!lp || lp <= 0) throw new HttpError(400, "Enter a limit price.");
      if (Math.abs(roundTick(lp, rules.tickSize) - lp) > 1e-6) throw new HttpError(400, `Prices move in steps of ৳${rules.tickSize}. Try ৳${roundTick(lp, rules.tickSize)}.`);
      const refYcp = marketOpen ? quote.ycp : quote.close || quote.ltp;
      const nextBand = priceBand(rules, refYcp);
      const b = marketOpen ? band : nextBand;
      if (rules.enforceCircuit && b && (lp < b.low || lp > b.high)) {
        throw new HttpError(400, `৳${lp} is outside today's circuit breaker range of ৳${b.low} to ৳${b.high} (±${b.pct}% of ৳${marketOpen ? quote.ycp : refYcp}).`);
      }
      status = "open";
      if (!marketOpen) tradeDate = nextSession(rules, today, ph.phase);
      // Fill straight away if the market is already at or through the limit.
      if (marketOpen && quote.ltp > 0 && ((input.side === "buy" && quote.ltp <= lp) || (input.side === "sell" && quote.ltp >= lp))) {
        status = "filled";
        fillPrice = quote.ltp;
        dayVolume = quote.volume || 0;
      }
    }
    if (fillPrice != null && rules.enforceCircuit && band && (fillPrice < band.low - 1e-6 || fillPrice > band.high + 1e-6)) {
      throw new HttpError(400, `The live price ৳${fillPrice} is outside the circuit breaker range, so the order cannot fill.`);
    }
  }

  if (status === "filled" && rules.liquidityCheck && dayVolume && qty > dayVolume) {
    throw new HttpError(400, `Only ${fmt(dayVolume)} ${symbol} shares traded in the whole session, so an order for ${fmt(qty)} could not have filled.`);
  }
  const priceForLimits = fillPrice ?? Number(input.limitPrice);
  const gross = Math.round(qty * priceForLimits * 100) / 100;
  if (rules.maxOrderValue && gross > rules.maxOrderValue) throw new HttpError(400, `Single orders are limited to ৳${fmt(rules.maxOrderValue)}.`);

  // Daily per-company limits
  if (rules.maxOrdersPerSymbolPerDay || rules.maxQtyPerSymbolPerDay) {
    const used = await q1<{ n: number; qty: number }>(
      `SELECT count(*)::int AS n, COALESCE(sum(quantity),0)::int AS qty FROM orders
       WHERE user_id = $1 AND symbol = $2 AND trade_date = $3 AND status IN ('open','filled')`,
      [userId, symbol, tradeDate]
    );
    if (rules.maxOrdersPerSymbolPerDay && (used?.n || 0) >= rules.maxOrdersPerSymbolPerDay)
      throw new HttpError(400, `You have reached the limit of ${rules.maxOrdersPerSymbolPerDay} orders in ${symbol} for ${tradeDate}.`);
    if (rules.maxQtyPerSymbolPerDay && (used?.qty || 0) + qty > rules.maxQtyPerSymbolPerDay)
      throw new HttpError(400, `The daily limit is ${fmt(rules.maxQtyPerSymbolPerDay)} ${symbol} shares; you have ${fmt(rules.maxQtyPerSymbolPerDay - (used?.qty || 0))} left for ${tradeDate}.`);
  }

  const fees = commission(rules, gross);
  const ctx = { ...(await snapshotContext(symbol, tradeDate)), ...(input.context || {}), ycp, price: priceForLimits, band: priceBand(rules, ycp) };

  return tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock($1)", [userId]);
    const entries = await loadLedger(userId, c);
    const res = await reserved(userId, rules, c);

    if (input.side === "sell") {
      const r = await validateLedger(entries, rules, userId);
      const held = r.positions.get(symbol)?.qty || 0;
      const open = res.shares.get(symbol) || 0;
      if (qty > held - open) {
        throw new HttpError(400, held <= 0 ? `You do not own any ${symbol}. Short selling is not allowed on DSE.` : `You hold ${fmt(held)} ${symbol}${open ? ` (${fmt(open)} already in open sell orders)` : ""}, so you can sell at most ${fmt(Math.max(0, held - open))}.`);
      }
    } else {
      const r = await validateLedger(entries, rules, userId);
      const avail = r.cash - res.cash;
      if (gross + fees > avail + 0.005) {
        throw new HttpError(400, `This needs ৳${fmt(gross + fees)} (incl. ৳${fmt(fees)} commission) but you have ৳${fmt(Math.max(0, avail))} available${res.cash ? ` after ৳${fmt(res.cash)} held for open orders` : ""}.`);
      }
      if (rules.maxPositionPct) {
        const { equity } = await equityNow(userId, entries, rules);
        const curr = (r.positions.get(symbol)?.qty || 0) * priceForLimits;
        if (equity > 0 && ((curr + gross) / equity) * 100 > rules.maxPositionPct + 1e-9) {
          throw new HttpError(400, `After this buy ${symbol} would be ${(((curr + gross) / equity) * 100).toFixed(1)}% of your portfolio; the limit is ${rules.maxPositionPct}%.`);
        }
      }
    }

    const o = await c.query(
      `INSERT INTO orders (user_id, symbol, side, order_type, quantity, limit_price, status, trade_date, fill_price, rationale, tags, context, closed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $7 = 'filled' THEN now() END) RETURNING id`,
      [userId, symbol, input.side, input.orderType, qty, input.limitPrice ?? null, status, tradeDate, fillPrice, input.rationale?.trim() || null, input.tags || [], JSON.stringify(ctx)]
    );
    const orderId = o.rows[0].id as number;
    let ledgerId: number | null = null;
    if (status === "filled" && fillPrice != null) {
      ledgerId = await writeFill(c, userId, orderId, symbol, input.side, qty, fillPrice, tradeDate, rules, input.rationale?.trim() || null, input.tags || [], ctx, actorId);
      const after = await validateLedger(await loadLedger(userId, c), rules, userId);
      if (!after.ok) throw new HttpError(400, after.errors[0]);
    }
    return { orderId, status, fillPrice, tradeDate, ledgerId, fees: status === "filled" ? fees : 0 };
  });
}

async function writeFill(
  c: PoolClient,
  userId: number,
  orderId: number,
  symbol: string,
  side: "buy" | "sell",
  qty: number,
  price: number,
  date: string,
  rules: Rules,
  rationale: string | null,
  tags: string[],
  ctx: unknown,
  actorId: number
) {
  const gross = Math.round(qty * price * 100) / 100;
  const fees = commission(rules, gross);
  const cash = side === "buy" ? -(gross + fees) : gross - fees;
  const l = await c.query(
    `INSERT INTO ledger (user_id, kind, symbol, quantity, price, gross, fees, cash, trade_date, order_id, rationale, tags, context, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [userId, side, symbol, qty, price, gross, fees, Math.round(cash * 100) / 100, date, orderId, rationale, tags, JSON.stringify(ctx), actorId]
  );
  await c.query("UPDATE orders SET ledger_id = $1, fill_price = $2, status = 'filled', closed_at = now() WHERE id = $3", [l.rows[0].id, price, orderId]);
  return l.rows[0].id as number;
}

function nextSession(rules: Rules, today: string, phase: string) {
  const d = new Date(today + "T00:00:00Z");
  const isTradingDay = rules.tradingDays.includes(d.getUTCDay());
  if (phase === "pre" && isTradingDay) return today;
  do d.setUTCDate(d.getUTCDate() + 1);
  while (!rules.tradingDays.includes(d.getUTCDay()));
  return d.toISOString().slice(0, 10);
}

export async function cancelOrder(userId: number, orderId: number) {
  const r = await q("UPDATE orders SET status = 'cancelled', closed_at = now(), status_note = 'Cancelled by you' WHERE id = $1 AND user_id = $2 AND status = 'open' RETURNING id", [orderId, userId]);
  if (!r.length) throw new HttpError(404, "That order is no longer open.");
}

/**
 * Fill or expire open limit orders. Runs after every live refresh and in the daily job.
 * - While the session is running: fill when the last price reaches the limit (or the day's range passed through it).
 * - Once a session's closing data is stored: a last check against that day's high/low, then expire.
 */
export async function processOpenOrders() {
  const rules = await getRules();
  const live = await liveState();
  const open = await q<{ id: number; user_id: number; symbol: string; side: "buy" | "sell"; quantity: number; limit_price: number; trade_date: string; rationale: string; tags: string[]; context: any }>(
    "SELECT id, user_id, symbol, side, quantity, limit_price, trade_date::text, rationale, tags, context FROM orders WHERE status = 'open' ORDER BY placed_at LIMIT 500"
  );
  let filled = 0,
    expired = 0;
  for (const o of open) {
    try {
      let price: number | null = null;
      let date = o.trade_date;
      let volume = 0;
      let done = false;
      const stored = await q1<{ high: number; low: number; close: number; volume: number }>(
        "SELECT high, low, close, volume FROM daily_prices WHERE symbol = $1 AND date = $2",
        [o.symbol, o.trade_date]
      );
      if (live.tradeDate === o.trade_date && (live.phase === "open" || live.phase === "post")) {
        const lq = await q1<{ ltp: number; high: number; low: number; volume: number }>("SELECT ltp, high, low, volume FROM live_quotes WHERE symbol = $1", [o.symbol]);
        if (lq && lq.ltp > 0) {
          volume = lq.volume || 0;
          if (o.side === "buy" && lq.ltp <= o.limit_price) price = lq.ltp;
          else if (o.side === "sell" && lq.ltp >= o.limit_price) price = lq.ltp;
          else if (o.side === "buy" && lq.low > 0 && lq.low <= o.limit_price) price = o.limit_price;
          else if (o.side === "sell" && lq.high >= o.limit_price) price = o.limit_price;
        }
      } else if (stored) {
        volume = stored.volume || 0;
        if (o.side === "buy" && stored.low > 0 && stored.low <= o.limit_price) price = Math.min(o.limit_price, stored.high || o.limit_price);
        else if (o.side === "sell" && stored.high >= o.limit_price) price = Math.max(o.limit_price, stored.low || o.limit_price);
        done = true;
      } else {
        // Session date passed with no data for this stock (holiday or no trading): expire once a later session exists.
        const later = await q1<{ d: string }>("SELECT max(date)::text AS d FROM daily_prices");
        if (later?.d && later.d > o.trade_date) done = true;
      }
      if (price != null && rules.liquidityCheck && volume && o.quantity > volume) price = null;
      if (price != null) {
        await tx(async (c) => {
          await c.query("SELECT pg_advisory_xact_lock($1)", [o.user_id]);
          const still = await c.query("SELECT id FROM orders WHERE id = $1 AND status = 'open' FOR UPDATE", [o.id]);
          if (!still.rowCount) return;
          await writeFill(c, o.user_id, o.id, o.symbol, o.side, o.quantity, price!, date, rules, o.rationale, o.tags, o.context, o.user_id);
          const after = await validateLedger(await loadLedger(o.user_id, c), rules, o.user_id);
          if (!after.ok) throw new HttpError(400, after.errors[0]);
        }).then(
          () => filled++,
          async (e) => {
            await q("UPDATE orders SET status = 'rejected', closed_at = now(), status_note = $2 WHERE id = $1 AND status = 'open'", [o.id, `Could not fill: ${(e as Error).message}`]);
          }
        );
      } else if (done) {
        await q("UPDATE orders SET status = 'expired', closed_at = now(), status_note = 'The price never reached your limit during the session.' WHERE id = $1 AND status = 'open'", [o.id]);
        expired++;
      }
    } catch (e) {
      console.error("order", o.id, e);
    }
  }
  return { filled, expired };
}

/* ---------------- balance & corporate actions ---------------- */

export async function adjustBalance(userId: number, actorId: number, amount: number, date: string, note: string) {
  const rules = await getRules();
  if (!amount || !Number.isFinite(amount)) throw new HttpError(400, "Enter an amount other than zero.");
  if (!note || note.trim().length < 3) throw new HttpError(400, "Add a short note saying why the balance changed. It appears in your report.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "Pick a valid date.");
  return tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock($1)", [userId]);
    const kind = amount > 0 ? "deposit" : "withdraw";
    const r = await c.query(
      `INSERT INTO ledger (user_id, kind, gross, cash, trade_date, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [userId, kind, Math.abs(amount), Math.round(amount * 100) / 100, date, note.trim() + (actorId !== userId ? " (by superuser)" : ""), actorId]
    );
    const after = await validateLedger(await loadLedger(userId, c), rules, userId);
    if (!after.ok) throw new HttpError(400, after.errors[0]);
    await audit(actorId, "balance.adjust", userId, { amount, date, note });
    return { id: r.rows[0].id };
  });
}

export async function corporateAction(userId: number, actorId: number, input: { kind: "dividend" | "bonus"; symbol: string; amount: number; date: string; note: string }) {
  const rules = await getRules();
  const symbol = input.symbol.toUpperCase();
  return tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock($1)", [userId]);
    const entries = await loadLedger(userId, c);
    const before = await validateLedger(entries, rules, userId, input.date);
    const held = before.positions.get(symbol)?.qty || 0;
    if (held <= 0) throw new HttpError(400, `You did not hold ${symbol} on ${input.date}.`);
    if (input.kind === "dividend") {
      if (!(input.amount > 0)) throw new HttpError(400, "Enter the cash dividend per share in Taka.");
      const cash = Math.round(held * input.amount * 100) / 100;
      await c.query(
        `INSERT INTO ledger (user_id, kind, symbol, quantity, price, gross, cash, trade_date, note, created_by) VALUES ($1,'dividend',$2,$3,$4,$5,$5,$6,$7,$8)`,
        [userId, symbol, held, input.amount, cash, input.date, input.note || `Cash dividend ৳${input.amount}/share`, actorId]
      );
    } else {
      if (!(input.amount > 0)) throw new HttpError(400, "Enter the bonus ratio in percent, e.g. 10 for 10% stock dividend.");
      const shares = Math.floor((held * input.amount) / 100);
      if (shares < 1) throw new HttpError(400, "That bonus gives less than one share.");
      await c.query(
        `INSERT INTO ledger (user_id, kind, symbol, quantity, price, gross, cash, trade_date, note, created_by) VALUES ($1,'bonus',$2,$3,0,0,0,$4,$5,$6)`,
        [userId, symbol, shares, input.date, input.note || `${input.amount}% stock dividend`, actorId]
      );
    }
    const after = await validateLedger(await loadLedger(userId, c), rules, userId);
    if (!after.ok) throw new HttpError(400, after.errors[0]);
  });
}

export { tradingDaysBetween };
