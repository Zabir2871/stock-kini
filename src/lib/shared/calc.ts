// Profit of holding a share between two dates: commission on both sides, plus any cash dividend and bonus
// shares whose record date falls while the shares were held (and settled), the same rule the ledger uses.
import { tradingDaysBetween } from "./ledger";

export interface HoldInput {
  buyDate: string;
  sellDate: string;
  buyPrice: number;
  sellPrice: number;
  shares?: number; // either shares…
  amount?: number; // …or a Taka amount to invest (whole shares only)
  commissionPct: number;
  minCommission?: number;
  settlement: number;
  calendar: string[];
  actions: { record_date: string; cash_per_share: number; stock_pct: number }[];
  dividendTaxPct?: number;
}

export interface HoldResult {
  shares: number;
  finalShares: number;
  bonusShares: number;
  buyGross: number;
  buyFee: number;
  invested: number;
  dividends: number;
  divEvents: { date: string; cash: number; bonus: number; entitled: number }[];
  sellGross: number;
  sellFee: number;
  proceeds: number;
  pnl: number;
  returnPct: number;
  priceChangePct: number;
  dividendYieldPct: number;
  days: number;
  annualPct: number | null;
}

export function calcHold(i: HoldInput): HoldResult {
  const fee = (g: number) => Math.round(Math.max(i.minCommission || 0, (g * i.commissionPct) / 100) * 100) / 100;
  const shares = i.shares != null ? Math.max(0, Math.floor(i.shares)) : Math.max(0, Math.floor((i.amount || 0) / (i.buyPrice * (1 + i.commissionPct / 100))));
  const buyGross = shares * i.buyPrice;
  const buyFee = fee(buyGross);
  const invested = buyGross + buyFee;
  const lots: { date: string; qty: number }[] = [{ date: i.buyDate, qty: shares }];
  let dividends = 0;
  const divEvents: HoldResult["divEvents"] = [];
  for (const a of [...i.actions].sort((x, y) => x.record_date.localeCompare(y.record_date))) {
    if (a.record_date <= i.buyDate || a.record_date > i.sellDate) continue;
    const entitled = lots.reduce((n, l) => n + (tradingDaysBetween(i.calendar, l.date, a.record_date) >= i.settlement ? l.qty : 0), 0);
    if (!entitled) continue;
    const cash = Math.round(entitled * a.cash_per_share * (1 - (i.dividendTaxPct || 0) / 100) * 100) / 100;
    const bonus = Math.floor((entitled * a.stock_pct) / 100);
    if (bonus) lots.push({ date: a.record_date, qty: bonus });
    dividends += cash;
    divEvents.push({ date: a.record_date, cash, bonus, entitled });
  }
  const finalShares = lots.reduce((n, l) => n + l.qty, 0);
  const sellGross = finalShares * i.sellPrice;
  const sellFee = fee(sellGross);
  const proceeds = sellGross - sellFee;
  const pnl = proceeds + dividends - invested;
  const days = Math.max(0, Math.round((Date.parse(i.sellDate) - Date.parse(i.buyDate)) / 86400000));
  const returnPct = invested ? (pnl / invested) * 100 : 0;
  return {
    shares,
    finalShares,
    bonusShares: finalShares - shares,
    buyGross,
    buyFee,
    invested,
    dividends,
    divEvents,
    sellGross,
    sellFee,
    proceeds,
    pnl,
    returnPct,
    priceChangePct: i.buyPrice ? ((i.sellPrice - i.buyPrice) / i.buyPrice) * 100 : 0,
    dividendYieldPct: invested ? (dividends / invested) * 100 : 0,
    days,
    annualPct: days >= 7 && invested > 0 && 1 + returnPct / 100 > 0 ? (Math.pow(1 + returnPct / 100, 365 / days) - 1) * 100 : null,
  };
}
