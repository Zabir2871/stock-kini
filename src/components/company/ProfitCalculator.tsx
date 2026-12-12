"use client";
import { useMemo, useState } from "react";
import { Chart, axis, cssVar } from "../Chart";
import { Seg, Stat } from "../ui";
import { Icon } from "../Icon";
import { MODELS, runModel, futureDates } from "@/lib/shared/forecast";
import { calcHold } from "@/lib/shared/calc";
import { n2, n0, tk, pct, tone, date as fdate, signed } from "@/lib/shared/format";
import type { Bar } from "./PriceChart";
import { SectionTitle } from "../Tip";

export interface CalcAction {
  record_date: string;
  cash_per_share: number;
  stock_pct: number;
}

/** Buy on one day, sell on another: what it would have made, or (past the last stored day) what a model expects. */
export function ProfitCalculator({
  symbol,
  bars,
  actions,
  commissionPct,
  minCommission = 0,
  settlement,
  dividendTaxPct = 0,
  buyDate,
  sellDate,
  onDates,
  onPick,
  onTrade,
}: {
  symbol: string;
  bars: Bar[];
  actions: CalcAction[];
  commissionPct: number;
  minCommission?: number;
  settlement: number;
  dividendTaxPct?: number;
  buyDate: string;
  sellDate: string;
  onDates: (buy: string, sell: string) => void;
  onPick?: (p: { date: string; price: number; x: number; y: number; future: boolean }) => void;
  onTrade?: (side: "buy" | "sell", date: string, price: number, future: boolean) => void;
}) {
  const [mode, setMode] = useState<"shares" | "amount">("amount");
  const [shares, setShares] = useState("1000");
  const [amount, setAmount] = useState("100000");
  const [model, setModel] = useState("holt");

  const cal = useMemo(() => bars.map((b) => b.d), [bars]);
  const last = bars[bars.length - 1];
  const at = (d: string) => {
    for (let i = bars.length - 1; i >= 0; i--) if (bars[i].d <= d) return bars[i];
    return bars[0];
  };
  const future = useMemo(() => (last ? futureDates(last.d, 250) : []), [last]);
  const sellFuture = !!last && sellDate > last.d;
  const fc = useMemo(() => {
    if (!last) return null;
    const h = sellFuture ? Math.max(1, future.findIndex((d) => d >= sellDate) + 1 || future.length) : 60;
    return { h, out: runModel(model, bars.map((b) => b.c), Math.min(250, Math.max(h, 60))) };
  }, [bars, model, sellDate, sellFuture, future, last]);

  const buy = at(buyDate);
  const sellBar = sellFuture ? null : at(sellDate);
  const fIdx = sellFuture && fc ? Math.min(fc.out.values.length - 1, fc.h - 1) : -1;
  const sellPrice = sellBar ? sellBar.c : fIdx >= 0 ? fc!.out.values[fIdx] : 0;
  const sellDateUsed = sellBar ? sellBar.d : future[fIdx] || sellDate;

  const base = { buyDate: buy?.d || buyDate, buyPrice: buy?.c || 0, commissionPct, minCommission, settlement, calendar: cal, actions, dividendTaxPct, ...(mode === "shares" ? { shares: Number(shares.replace(/,/g, "")) || 0 } : { amount: Number(amount.replace(/,/g, "")) || 0 }) };
  const r = buy && sellPrice ? calcHold({ ...base, sellDate: sellDateUsed, sellPrice }) : null;
  const lo = r && fIdx >= 0 ? calcHold({ ...base, sellDate: sellDateUsed, sellPrice: fc!.out.lo[fIdx] }) : null;
  const hi = r && fIdx >= 0 ? calcHold({ ...base, sellDate: sellDateUsed, sellPrice: fc!.out.hi[fIdx] }) : null;

  // Return if sold on each day after the buy date: real closes, then the model's path.
  const curve = useMemo(() => {
    if (!buy || !fc) return null;
    const hist = bars.filter((b) => b.d >= buy.d);
    const fut = future.slice(0, Math.max(fc.h, 60));
    const dates = [...hist.map((b) => b.d), ...fut];
    const mk = (price: number, d: string) => calcHold({ ...base, sellDate: d, sellPrice: price }).returnPct;
    const real = hist.map((b) => Number(mk(b.c, b.d).toFixed(2)));
    const pad = new Array(Math.max(0, hist.length - 1)).fill(null);
    const exp = [...pad, real[real.length - 1] ?? 0, ...fut.map((d, i) => Number(mk(fc.out.values[i], d).toFixed(2)))];
    const low = [...pad, real[real.length - 1] ?? 0, ...fut.map((d, i) => Number(mk(fc.out.lo[i], d).toFixed(2)))];
    const high = [...pad, real[real.length - 1] ?? 0, ...fut.map((d, i) => Number(mk(fc.out.hi[i], d).toFixed(2)))];
    const prices = [...hist.map((b) => b.c), ...fut.map((_, i) => fc.out.values[i])];
    return { dates, real, exp, low, high, prices, histLen: hist.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, buy?.d, fc, future, mode, shares, amount, actions, commissionPct, settlement]);

  const option = useMemo(() => {
    if (!curve) return null;
    const accent = cssVar("--accent");
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => (v == null ? "—" : pct(v)) },
      legend: { data: ["If sold that day (real)", "Expected (forecast)"] },
      grid: { left: 8, right: 12, top: 34, bottom: 8, containLabel: true },
      xAxis: axis({ type: "category", data: curve.dates, boundaryGap: false }),
      yAxis: axis({ type: "value", axisLabel: { formatter: (v: number) => `${v}%` } }),
      dataZoom: [{ type: "inside" }],
      series: [
        { name: "If sold that day (real)", type: "line", showSymbol: false, data: [...curve.real, ...new Array(curve.dates.length - curve.real.length).fill(null)], lineStyle: { width: 2, color: cssVar("--ink") }, itemStyle: { color: cssVar("--ink") },
          markLine: { silent: true, symbol: "none", data: [{ yAxis: 0, lineStyle: { color: cssVar("--muted"), type: "dashed" }, label: { show: false } }, ...(curve.dates.includes(sellDateUsed) ? [{ xAxis: sellDateUsed, lineStyle: { color: accent, width: 2 }, label: { formatter: "Sell", color: accent } }] : [])] } },
        { name: "band low", type: "line", stack: "b", stackStrategy: "all", showSymbol: false, data: curve.low, lineStyle: { opacity: 0 }, silent: true, tooltip: { show: false } },
        { name: "band", type: "line", stack: "b", stackStrategy: "all", showSymbol: false, data: curve.high.map((v, i) => (v == null || curve.low[i] == null ? null : v - (curve.low[i] as number))), lineStyle: { opacity: 0 }, areaStyle: { color: accent + "30" }, silent: true, tooltip: { show: false } },
        { name: "Expected (forecast)", type: "line", showSymbol: false, data: curve.exp, lineStyle: { width: 2, type: "dashed", color: accent }, itemStyle: { color: accent } },
      ],
    };
  }, [curve, sellDateUsed]);

  if (!last) return null;
  const minSell = buy?.d || buyDate;
  const maxSell = future[future.length - 1];

  return (
    <section className="panel">
      <div className="panel-head flex-wrap">
        <SectionTitle>Profit calculator for {symbol}</SectionTitle>
        <span className="hint">Buy on one day, sell on another. Commission both ways; dividends count only if you held settled shares on the record date.</span>
      </div>
      <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor="cb">Buy on</label>
          <input id="cb" type="date" className="input" value={buyDate} min={bars[0]?.d} max={last.d} onChange={(e) => onDates(e.target.value, sellDate < e.target.value ? e.target.value : sellDate)} />
          <p className="hint mt-1 fig">{buy ? `Close ${fdate(buy.d)}: ৳${n2(buy.c)}` : ""}</p>
        </div>
        <div>
          <label className="label" htmlFor="cs">Sell on</label>
          <input id="cs" type="date" className="input" value={sellDate} min={minSell} max={maxSell} onChange={(e) => onDates(buyDate, e.target.value)} />
          <p className="hint mt-1 fig">{sellBar ? `Close ${fdate(sellBar.d)}: ৳${n2(sellBar.c)}` : sellFuture ? `Forecast for ${fdate(sellDateUsed)}: ৳${n2(sellPrice)}` : ""}</p>
        </div>
        <div>
          <span className="label flex items-center justify-between">
            <span>{mode === "amount" ? "Amount to invest (৳)" : "Shares"}</span>
            <Seg<"shares" | "amount"> label="Size by" value={mode} onChange={setMode} options={[{ v: "amount", label: "৳" }, { v: "shares", label: "Shares" }]} />
          </span>
          <input className="input fig" inputMode="numeric" aria-label={mode === "amount" ? "Amount to invest" : "Number of shares"} value={mode === "amount" ? amount : shares} onChange={(e) => (mode === "amount" ? setAmount : setShares)(e.target.value.replace(/[^\d,.]/g, ""))} />
        </div>
        <div>
          <label className="label" htmlFor="cm">Model for future dates</label>
          <select id="cm" className="select" value={model} onChange={(e) => setModel(e.target.value)}>
            {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <div className="mt-1 flex flex-wrap gap-1">
            {[["+1 mo", 22], ["+3 mo", 66], ["+6 mo", 130], ["+1 yr", 250]].map(([l, n]) => (
              <button key={l} className="chip cursor-pointer" onClick={() => onDates(buyDate, future[Math.min(future.length - 1, (n as number) - 1)])}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {r && (
        <>
          <div className="grid grid-cols-2 gap-4 p-4 md:grid-cols-4 xl:grid-cols-6">
            <Stat label="Shares" value={n0(r.finalShares)} sub={<span className="hint">{r.bonusShares ? `incl. ${n0(r.bonusShares)} bonus` : `bought at ৳${n2(buy!.c)}`}</span>} />
            <Stat label="You pay" value={tk(r.invested, 0)} sub={<span className="hint">commission ৳{n0(r.buyFee)}</span>} />
            <Stat label={sellFuture ? "Expected sale" : "You receive"} value={tk(r.proceeds, 0)} sub={<span className="hint">at ৳{n2(sellPrice)}, commission ৳{n0(r.sellFee)}</span>} />
            <Stat label="Dividends" value={tk(r.dividends, 0)} sub={<span className="hint">{r.divEvents.length ? `${r.divEvents.length} record date${r.divEvents.length > 1 ? "s" : ""} · ${pct(r.dividendYieldPct, 2, false)} yield` : "none in this period"}</span>} />
            <Stat label={sellFuture ? "Expected profit" : "Profit / loss"} value={<span className={tone(r.pnl)}>{signed(r.pnl, 0)}</span>} sub={<span className={`fig ${tone(r.returnPct)}`}>{pct(r.returnPct)} total</span>} />
            <Stat label="Yearly rate" value={<span className={tone(r.annualPct)}>{r.annualPct == null ? "—" : pct(r.annualPct, 1)}</span>} sub={<span className="hint">{r.days} days held</span>} />
          </div>
          {lo && hi && (
            <p className="mx-4 mb-3 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-ink">
              The sell price is a {MODELS.find((m) => m.id === model)?.name} forecast. 95% range of the outcome: <b className="fig">{signed(lo.pnl, 0)}</b> ({pct(lo.returnPct)}) to <b className="fig">{signed(hi.pnl, 0)}</b> ({pct(hi.returnPct)}).
            </p>
          )}
          {r.divEvents.length > 0 && (
            <ul className="mx-4 mb-3 text-sm text-muted">
              {r.divEvents.map((d) => (
                <li key={d.date} className="fig">Record date {fdate(d.date)}: {n0(d.entitled)} shares → {d.cash ? `৳${n0(d.cash)} cash` : ""}{d.cash && d.bonus ? " + " : ""}{d.bonus ? `${n0(d.bonus)} bonus shares` : ""}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 px-4 pb-3">
            {onTrade && <button className="btn btn-buy btn-sm" onClick={() => onTrade("buy", buy!.d, buy!.c, false)}><Icon name="buy" size={15} />Buy at {fdate(buy!.d)} close</button>}
            {onTrade && <button className="btn btn-sell btn-sm" onClick={() => onTrade("sell", sellDateUsed, sellPrice, sellFuture)}><Icon name="sell" size={15} />{sellFuture ? `Limit sell at ৳${n2(sellPrice)}` : `Sell at ${fdate(sellDateUsed)} close`}</button>}
          </div>
        </>
      )}
      <div className="border-t border-line p-2">
        <p className="hint px-2 pt-1">Return if sold on each day after buying. Tap a day to set it as the sell date or to trade.</p>
        {option && (
          <Chart
            option={option}
            height={300}
            onAxisClick={(a) => {
              const d = curve?.dates[a.index];
              if (!d) return;
              const isFut = d > last.d;
              const price = curve!.prices[a.index];
              onDates(buyDate, d);
              onPick?.({ date: d, price, x: a.x, y: a.y, future: isFut });
            }}
          />
        )}
      </div>
    </section>
  );
}

