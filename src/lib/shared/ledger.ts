// Replays a user's ledger in date order. Used to check every new transaction (no negative cash, no selling
// shares you do not own or that have not settled yet) and to work out holdings, cost and realised profit.

export interface LedgerEntry {
  id: number;
  kind: "deposit" | "withdraw" | "buy" | "sell" | "dividend" | "bonus" | "fee";
  symbol: string | null;
  quantity: number | null;
  price: number | null;
  gross: number | null;
  fees: number;
  cash: number;
  trade_date: string;
  created_at?: string;
  rationale?: string | null;
  tags?: string[];
  context?: any;
  note?: string | null;
  order_id?: number | null;
  auto?: boolean; // created by the replay from a record-date dividend, not stored in the ledger table
}

/** A dividend or bonus issue, keyed by its record date. */
export interface CorpAction {
  id: number;
  symbol: string;
  record_date: string;
  cash_per_share: number;
  stock_pct: number;
  note?: string | null;
  source?: string;
}

export interface Position {
  symbol: string;
  qty: number;
  cost: number; // total cost basis incl. buy fees
  realized: number;
  dividends: number;
  lots: { date: string; qty: number }[]; // for settlement checks
  firstBuy: string | null;
}

export interface ClosedTrade {
  id: number;
  date: string;
  symbol: string;
  qty: number;
  avgCost: number;
  price: number;
  proceeds: number;
  pnl: number;
  pnlPct: number;
}

export interface ReplayResult {
  ok: boolean;
  errors: string[];
  cash: number;
  contributions: number;
  feesPaid: number;
  realized: number;
  dividends: number;
  positions: Map<string, Position>;
  closed: ClosedTrade[];
  autoEntries: LedgerEntry[]; // dividends and bonus shares credited from record dates
}

export interface ReplayOptions {
  calendar: string[]; // sorted trading days
  settlementOf: (symbol: string) => number;
  checkSettlement: boolean;
  today?: string;
  actions?: CorpAction[]; // credited automatically when shares were held (and settled) on the record date
  dividendTaxPct?: number;
  upTo?: string; // ignore entries and actions after this date (position as of a day)
}

export function sortLedger(entries: LedgerEntry[]) {
  return [...entries].sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : a.id - b.id));
}

/** Number of calendar dates strictly before d. */
function lowerBound(cal: string[], d: string) {
  let lo = 0,
    hi = cal.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cal[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Trading days elapsed after `from` up to and including `to`. Dates past the stored calendar count Sun-Thu. */
export function tradingDaysBetween(cal: string[], from: string, to: string) {
  if (to <= from) return 0;
  const upperBound = (d: string) => {
    const i = lowerBound(cal, d);
    return cal[i] === d ? i + 1 : i;
  };
  const last = cal.length ? cal[cal.length - 1] : from;
  const upto = to < last ? to : last;
  let n = 0;
  if (upto > from) n += upperBound(upto) - upperBound(from);
  if (to > last) n += countWeekdays(last > from ? last : from, to);
  return Math.max(0, n);
}

function countWeekdays(after: string, upto: string) {
  let n = 0;
  const d = new Date(after + "T00:00:00Z");
  const end = new Date(upto + "T00:00:00Z");
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 5 && wd !== 6) n++;
  }
  return n;
}

export function replay(entries: LedgerEntry[], opts: ReplayOptions): ReplayResult {
  const res: ReplayResult = {
    ok: true,
    errors: [],
    cash: 0,
    contributions: 0,
    feesPaid: 0,
    realized: 0,
    dividends: 0,
    positions: new Map(),
    closed: [],
    autoEntries: [],
  };
  const pos = (s: string) => {
    let p = res.positions.get(s);
    if (!p) {
      p = { symbol: s, qty: 0, cost: 0, realized: 0, dividends: 0, lots: [], firstBuy: null };
      res.positions.set(s, p);
    }
    return p;
  };
  const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

  const upTo = opts.upTo;
  const sorted = sortLedger(upTo ? entries.filter((e) => e.trade_date <= upTo) : entries);
  // A manual dividend or bonus entry for the same company and date replaces the automatic one.
  const manual = new Set(sorted.filter((e) => e.kind === "dividend" || e.kind === "bonus").map((e) => `${e.symbol}|${e.trade_date}|${e.kind}`));
  const actions = [...(opts.actions || [])].filter((a) => !upTo || a.record_date <= upTo).sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : a.id - b.id));
  const queue: LedgerEntry[] = [];
  let ai = 0;
  const applyActionsBefore = (date: string | null) => {
    // Record-date actions run before that day's trades: DSE does not trade a share on its record date,
    // and shares bought on or after it carry no entitlement.
    while (ai < actions.length && (date === null || actions[ai].record_date <= date)) {
      const a = actions[ai++];
      const p = res.positions.get(a.symbol);
      if (!p || p.qty <= 0) continue;
      const t = opts.settlementOf(a.symbol);
      const entitled = p.lots.reduce((n, l) => n + (tradingDaysBetween(opts.calendar, l.date, a.record_date) >= t ? l.qty : 0), 0);
      if (entitled <= 0) continue;
      if (a.cash_per_share > 0 && !manual.has(`${a.symbol}|${a.record_date}|dividend`)) {
        const gross = Math.round(entitled * a.cash_per_share * 100) / 100;
        const tax = Math.round(((gross * (opts.dividendTaxPct || 0)) / 100) * 100) / 100;
        const e: LedgerEntry = {
          id: -(a.id * 10 + 1),
          kind: "dividend",
          symbol: a.symbol,
          quantity: entitled,
          price: a.cash_per_share,
          gross,
          fees: tax,
          cash: Math.round((gross - tax) * 100) / 100,
          trade_date: a.record_date,
          note: `Cash dividend ৳${a.cash_per_share}/share on ${entitled} shares held on the record date${tax ? ` (tax ${opts.dividendTaxPct}% withheld)` : ""}${a.note ? `. ${a.note}` : ""}`,
          auto: true,
        };
        queue.push(e);
        res.autoEntries.push(e);
      }
      if (a.stock_pct > 0 && !manual.has(`${a.symbol}|${a.record_date}|bonus`)) {
        const shares = Math.floor((entitled * a.stock_pct) / 100);
        if (shares > 0) {
          const e: LedgerEntry = {
            id: -(a.id * 10 + 2),
            kind: "bonus",
            symbol: a.symbol,
            quantity: shares,
            price: 0,
            gross: 0,
            fees: 0,
            cash: 0,
            trade_date: a.record_date,
            note: `${a.stock_pct}% stock dividend on ${entitled} shares held on the record date`,
            auto: true,
          };
          queue.push(e);
          res.autoEntries.push(e);
        }
      }
      while (queue.length) handle(queue.shift()!);
    }
  };

  const handle = (e: LedgerEntry) => {
    res.cash = Math.round((res.cash + e.cash) * 100) / 100;
    if (e.kind !== "dividend") res.feesPaid += e.fees || 0;
    if (e.kind === "deposit" || e.kind === "withdraw") res.contributions += e.cash;
    if (e.kind === "buy" && e.symbol && e.quantity) {
      const p = pos(e.symbol);
      p.qty += e.quantity;
      p.cost += (e.gross || 0) + (e.fees || 0);
      p.lots.push({ date: e.trade_date, qty: e.quantity });
      if (!p.firstBuy) p.firstBuy = e.trade_date;
    } else if (e.kind === "bonus" && e.symbol && e.quantity) {
      const p = pos(e.symbol);
      p.qty += e.quantity;
      p.lots.push({ date: e.trade_date, qty: e.quantity });
    } else if (e.kind === "dividend" && e.symbol) {
      const p = pos(e.symbol);
      p.dividends += e.cash;
      res.dividends += e.cash;
    } else if (e.kind === "sell" && e.symbol && e.quantity) {
      const p = pos(e.symbol);
      if (e.quantity > p.qty + 1e-9) {
        res.errors.push(`${e.trade_date}: selling ${e.quantity} ${e.symbol} but only ${p.qty} were held that day.`);
      } else if (opts.checkSettlement) {
        const t = opts.settlementOf(e.symbol);
        // Shares leave from the oldest lots first; the sold lots must all have settled.
        let need = e.quantity;
        let matured = 0;
        for (const lot of p.lots) {
          if (lot.qty <= 0) continue;
          if (tradingDaysBetween(opts.calendar, lot.date, e.trade_date) >= t) matured += lot.qty;
        }
        if (matured + 1e-9 < need) {
          res.errors.push(
            `${e.trade_date}: only ${matured} ${e.symbol} shares had settled (T+${t}); ${need} cannot be sold yet.`
          );
        }
      }
      // consume lots FIFO (for settlement tracking only; cost uses the average method)
      let left = e.quantity;
      for (const lot of p.lots) {
        if (left <= 0) break;
        const take = Math.min(lot.qty, left);
        lot.qty -= take;
        left -= take;
      }
      p.lots = p.lots.filter((l) => l.qty > 0);
      const avg = p.qty > 0 ? p.cost / p.qty : 0;
      const costOut = avg * e.quantity;
      const proceeds = (e.gross || 0) - (e.fees || 0);
      const pnl = proceeds - costOut;
      p.qty -= e.quantity;
      p.cost = p.qty > 0 ? p.cost - costOut : 0;
      p.realized += pnl;
      res.realized += pnl;
      res.closed.push({
        id: e.id,
        date: e.trade_date,
        symbol: e.symbol,
        qty: e.quantity,
        avgCost: avg,
        price: e.price || 0,
        proceeds,
        pnl,
        pnlPct: costOut > 0 ? (pnl / costOut) * 100 : 0,
      });
    }
    if (res.cash < -0.01) {
      res.errors.push(`${e.trade_date}: cash would fall to ৳${fmt(res.cash)} after this ${e.kind}.`);
    }
  };

  for (const e of sorted) {
    // actions dated strictly before this entry, or on the same date (they run first)
    applyActionsBefore(e.trade_date);
    handle(e);
  }
  applyActionsBefore(upTo || opts.today || null);
  res.ok = res.errors.length === 0;
  return res;
}
