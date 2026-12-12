// DSE trading rules used by the simulator. Shared by the server (enforcement) and the browser (previews).
// The superuser can change every value from Admin -> Trading rules.

export interface CircuitTier {
  upTo: number | null; // previous close (YCP) up to this price; null = no upper bound
  pct: number; // allowed move in percent, both directions
}

export interface Rules {
  timezone: string;
  tradingDays: number[]; // 0 = Sunday ... 6 = Saturday
  sessionOpen: string; // "10:00"
  sessionClose: string; // "14:00"
  postCloseUntil: string; // "14:10": trades only at the closing price
  enforceHours: boolean;
  circuitTiers: CircuitTier[];
  enforceCircuit: boolean;
  tickSize: number;
  marketLot: number;
  settlementDays: Record<string, number>; // per category: shares become sellable after T+n trading days
  enforceSettlement: boolean;
  commissionPct: number; // brokerage commission incl. laga & CDBL, per side
  minCommission: number;
  allowBackdated: boolean;
  backdatedMaxDays: number | null; // how far back a trade may be dated; null = any stored date
  liquidityCheck: boolean; // quantity may not exceed the volume the market actually traded
  maxOrdersPerSymbolPerDay: number | null;
  maxQtyPerSymbolPerDay: number | null;
  maxOrderValue: number | null;
  maxPositionPct: number | null; // a single company may not exceed this % of total equity after a buy
  blockZCategory: boolean;
  defaultStartingBalance: number;
  requireRationale: boolean;
  minRationaleChars: number;
  riskFreePct: number; // yearly, for Sharpe ratio (Bangladesh T-bill yield)
  autoDividends: boolean; // credit dividends and bonus shares by record date automatically
  dividendTaxPct: number; // tax withheld on cash dividends (AIT), % of the dividend
}

export const DEFAULT_RULES: Rules = {
  timezone: "Asia/Dhaka",
  tradingDays: [0, 1, 2, 3, 4],
  sessionOpen: "10:00",
  sessionClose: "14:00",
  postCloseUntil: "14:10",
  enforceHours: true,
  circuitTiers: [
    { upTo: 200, pct: 10 },
    { upTo: 500, pct: 8.75 },
    { upTo: 1000, pct: 7.5 },
    { upTo: 2000, pct: 6.25 },
    { upTo: 5000, pct: 5 },
    { upTo: null, pct: 3.75 },
  ],
  enforceCircuit: true,
  tickSize: 0.1,
  marketLot: 1,
  settlementDays: { A: 2, B: 2, G: 2, N: 2, Z: 3, default: 2 },
  enforceSettlement: true,
  commissionPct: 0.4,
  minCommission: 0,
  allowBackdated: true,
  backdatedMaxDays: null,
  liquidityCheck: true,
  maxOrdersPerSymbolPerDay: null,
  maxQtyPerSymbolPerDay: null,
  maxOrderValue: null,
  maxPositionPct: null,
  blockZCategory: false,
  defaultStartingBalance: 1_000_000,
  requireRationale: false,
  minRationaleChars: 20,
  riskFreePct: 10,
  autoDividends: true,
  dividendTaxPct: 0,
};

export function mergeRules(stored: Partial<Rules> | null | undefined): Rules {
  return { ...DEFAULT_RULES, ...(stored || {}), settlementDays: { ...DEFAULT_RULES.settlementDays, ...(stored?.settlementDays || {}) } };
}

export function circuitPct(rules: Rules, ycp: number): number {
  for (const t of rules.circuitTiers) if (t.upTo == null || ycp <= t.upTo) return t.pct;
  return rules.circuitTiers[rules.circuitTiers.length - 1]?.pct ?? 10;
}

export function roundTick(price: number, tick: number, mode: "floor" | "ceil" | "round" = "round") {
  const n = price / tick;
  const k = mode === "floor" ? Math.floor(n + 1e-9) : mode === "ceil" ? Math.ceil(n - 1e-9) : Math.round(n);
  return Math.round(k * tick * 100) / 100;
}

/** Lowest and highest price allowed today, given yesterday's close. */
export function priceBand(rules: Rules, ycp: number | null | undefined) {
  if (!ycp || ycp <= 0) return null;
  const pct = circuitPct(rules, ycp);
  return {
    pct,
    low: roundTick(ycp * (1 - pct / 100), rules.tickSize, "ceil"),
    high: roundTick(ycp * (1 + pct / 100), rules.tickSize, "floor"),
  };
}

export function commission(rules: Rules, gross: number) {
  return Math.round(Math.max(rules.minCommission, (gross * rules.commissionPct) / 100) * 100) / 100;
}

export function settlementFor(rules: Rules, category?: string | null) {
  const c = (category || "").toUpperCase();
  return rules.settlementDays[c] ?? rules.settlementDays.default ?? 2;
}

export const CATEGORY_INFO: Record<string, string> = {
  A: "Holds AGMs regularly and pays 10% or more dividend",
  B: "Holds AGMs but pays less than 10% dividend",
  G: "Greenfield company, not yet in commercial operation",
  N: "Newly listed, not yet completed its first AGM",
  Z: "Missed AGMs or dividends, or operations stopped. Slower settlement",
};

/* ---------------- Dhaka clock helpers ---------------- */

export function zonedParts(d: Date, tz = "Asia/Dhaka") {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const p of f.formatToParts(d)) parts[p.type] = p.value;
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(hour) * 60 + Number(parts.minute),
    weekday: wd,
    time: `${hour}:${parts.minute}`,
  };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

export type Phase = "pre" | "open" | "post" | "closed" | "weekend";

export function sessionPhase(rules: Rules, now = new Date()): { phase: Phase; date: string; time: string } {
  const z = zonedParts(now, rules.timezone);
  if (!rules.tradingDays.includes(z.weekday)) return { phase: "weekend", date: z.date, time: z.time };
  if (z.minutes < toMin(rules.sessionOpen)) return { phase: "pre", date: z.date, time: z.time };
  if (z.minutes < toMin(rules.sessionClose)) return { phase: "open", date: z.date, time: z.time };
  if (z.minutes < toMin(rules.postCloseUntil)) return { phase: "post", date: z.date, time: z.time };
  return { phase: "closed", date: z.date, time: z.time };
}

export const PHASE_LABEL: Record<Phase, string> = {
  pre: "Opens at",
  open: "Market open",
  post: "Post-close session",
  closed: "Market closed",
  weekend: "Weekend",
};

export function dhakaToday() {
  return zonedParts(new Date()).date;
}
