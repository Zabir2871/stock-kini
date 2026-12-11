"use client";
import { useEffect, useMemo, useState } from "react";
import { Modal, Seg } from "../ui";
import { Icon } from "../Icon";
import { api, toast, useApi } from "@/lib/client";
import { n2, n0, tk, date as fdate } from "@/lib/shared/format";
import { mutate as globalMutate } from "swr";
import type { Bar } from "./PriceChart";

const TAGS = ["Technical", "Fundamental", "News", "Forecast", "Momentum", "Value", "Dividend", "Diversify", "Cut loss", "Take profit"];

export interface TicketProps {
  open: boolean;
  onClose: () => void;
  symbol: string;
  side: "buy" | "sell";
  quote: { ltp: number | null; close: number | null; ycp: number | null; volume: number | null } | null;
  band: { low: number; high: number; pct: number } | null;
  settlement: number;
  rules: { commissionPct: number; tickSize: number; allowBackdated: boolean; requireRationale: boolean; minRationaleChars: number; enforceHours: boolean; sessionOpen: string; sessionClose: string };
  phase: string;
  bars: Bar[];
  presetDate?: string | null;
  extraContext?: Record<string, unknown>;
}

export function TradeTicket(p: TicketProps) {
  const [side, setSide] = useState<"buy" | "sell">(p.side);
  const marketOpen = p.phase === "open" || p.phase === "post";
  const [type, setType] = useState<"market" | "limit" | "historical">(p.presetDate ? "historical" : marketOpen ? "market" : "limit");
  const [qty, setQty] = useState("");
  const [limit, setLimit] = useState("");
  const [day, setDay] = useState(p.presetDate || p.bars[p.bars.length - 1]?.d || "");
  const [why, setWhy] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: pf } = useApi<any>(p.open ? "/api/portfolio" : null);

  useEffect(() => {
    if (p.open) {
      setSide(p.side);
      setErr(null);
      if (p.presetDate) {
        setType("historical");
        setDay(p.presetDate);
      }
    }
  }, [p.open, p.side, p.presetDate]);
  useEffect(() => {
    if (!limit && p.quote) setLimit(String(p.quote.ltp || p.quote.close || ""));
  }, [p.quote, limit]);

  const bar = useMemo(() => p.bars.find((b) => b.d === day) || null, [p.bars, day]);
  const price = type === "market" ? (p.phase === "post" ? p.quote?.close || p.quote?.ltp : p.quote?.ltp || p.quote?.close) || 0 : type === "limit" ? Number(limit) || 0 : bar?.c || 0;
  const q = Math.max(0, Math.floor(Number(qty.replace(/,/g, "")) || 0));
  const gross = q * price;
  const fee = Math.round(((gross * p.rules.commissionPct) / 100) * 100) / 100;
  const total = side === "buy" ? gross + fee : gross - fee;
  const holding = pf?.holdings?.find((h: any) => h.symbol === p.symbol);
  const reservedCash = (pf?.openOrders || []).filter((o: any) => o.side === "buy").reduce((a: number, o: any) => a + o.quantity * (o.limit_price || 0) * (1 + p.rules.commissionPct / 100), 0);
  const cash = (pf?.cash ?? 0) - reservedCash;
  const maxBuy = price > 0 ? Math.floor(cash / (price * (1 + p.rules.commissionPct / 100))) : 0;
  const maxSell = holding?.sellable ?? 0;

  const checks: { ok: boolean; text: string }[] = [];
  if (type !== "historical") {
    if (p.rules.enforceHours) checks.push({ ok: marketOpen || type === "limit", text: marketOpen ? (p.phase === "post" ? "Post-close session: fills at the closing price" : "Market is open") : `Market closed. A limit order waits for the next session (${p.rules.sessionOpen} to ${p.rules.sessionClose})` });
    if (p.band && price) checks.push({ ok: price >= p.band.low && price <= p.band.high, text: `Circuit breaker ±${p.band.pct}%: ৳${n2(p.band.low)} to ৳${n2(p.band.high)}` });
    if (type === "limit" && price) checks.push({ ok: Math.abs(Math.round(price / p.rules.tickSize) * p.rules.tickSize - price) < 1e-6, text: `Price in steps of ৳${p.rules.tickSize}` });
  } else {
    checks.push({ ok: !!bar, text: bar ? `Closing price on ${fdate(day)}: ৳${n2(bar.c)}` : "No stored price for that day. Pick a trading day." });
    if (bar) checks.push({ ok: !!bar.v && q <= (bar.v || 0), text: `${n0(bar.v)} shares traded that day` });
  }
  if (side === "buy") checks.push({ ok: total <= cash + 0.01, text: `Available cash ${tk(cash)}${reservedCash ? ` (after ${tk(reservedCash)} held for open orders)` : ""}` });
  else checks.push({ ok: q <= maxSell, text: `${n0(maxSell)} settled shares you can sell (bought shares settle after T+${p.settlement})` });
  if (p.rules.requireRationale) checks.push({ ok: why.trim().length >= p.rules.minRationaleChars, text: `Reasoning: at least ${p.rules.minRationaleChars} characters (${why.trim().length} so far)` });

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ status: string; fillPrice: number | null; tradeDate: string; fees: number }>("/api/orders", {
        body: {
          symbol: p.symbol,
          side,
          orderType: type,
          quantity: q,
          limitPrice: type === "limit" ? Number(limit) : null,
          date: type === "historical" ? day : null,
          rationale: why,
          tags,
          context: p.extraContext,
        },
      });
      toast(
        r.status === "filled"
          ? `${side === "buy" ? "Bought" : "Sold"} ${n0(q)} ${p.symbol} at ৳${n2(r.fillPrice)}${type === "historical" ? ` (close of ${fdate(r.tradeDate)})` : ""}.`
          : `Limit order placed for ${fdate(r.tradeDate)}. It fills if the price reaches ৳${n2(Number(limit))}.`
      );
      globalMutate((k) => typeof k === "string" && /\/api\/(portfolio|ledger|orders)/.test(k));
      setQty("");
      setWhy("");
      setTags([]);
      p.onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const stepLimit = (d: number) => setLimit(String(Math.round((Number(limit || price) + d * p.rules.tickSize) * 100) / 100));

  return (
    <Modal open={p.open} onClose={p.onClose} title={`${side === "buy" ? "Buy" : "Sell"} ${p.symbol}`}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1">
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} onClick={() => setSide(s)} className={`h-9 rounded-md font-bold ${side === s ? (s === "buy" ? "bg-up text-white" : "bg-down text-white") : "text-muted"}`} aria-pressed={side === s}>
              {s === "buy" ? "Buy" : "Sell"}
            </button>
          ))}
        </div>

        <Seg
          label="Order type"
          value={type}
          onChange={(v) => setType(v as typeof type)}
          options={[
            { v: "market", label: "At market", title: "Fill now at the last traded price" },
            { v: "limit", label: "Limit", title: "Fill only at your price or better" },
            ...(p.rules.allowBackdated ? [{ v: "historical" as const, label: <><Icon name="history" size={15} />Past close</>, title: "Record a trade at a past day's closing price" }] : []),
          ]}
        />

        {type === "historical" && (
          <div>
            <label className="label" htmlFor="tday">Trade date</label>
            <input id="tday" type="date" className="input" value={day} min={p.bars[0]?.d} max={p.bars[p.bars.length - 1]?.d} onChange={(e) => setDay(e.target.value)} />
            <p className="hint mt-1">The trade is recorded at that day's closing price, as if you had bought or sold in the post-close session.</p>
          </div>
        )}

        {type === "limit" && (
          <div>
            <label className="label" htmlFor="lim">Limit price (৳)</label>
            <div className="flex gap-1">
              <button className="btn btn-icon" onClick={() => stepLimit(-1)} aria-label="Lower by one tick">−</button>
              <input id="lim" inputMode="decimal" className="input fig text-center" value={limit} onChange={(e) => setLimit(e.target.value)} />
              <button className="btn btn-icon" onClick={() => stepLimit(1)} aria-label="Raise by one tick">+</button>
            </div>
          </div>
        )}

        <div>
          <label className="label flex justify-between" htmlFor="qty">
            <span>Quantity (shares)</span>
            <span className="font-normal">{side === "buy" ? `up to ${n0(maxBuy)}` : `you can sell ${n0(maxSell)}`}</span>
          </label>
          <input id="qty" inputMode="numeric" className="input fig text-lg" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d,]/g, ""))} placeholder="0" />
          <div className="mt-2 flex gap-1.5">
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <button key={f} className="btn btn-sm flex-1" onClick={() => setQty(String(Math.floor((side === "buy" ? maxBuy : maxSell) * f)))}>
                {f === 1 ? "Max" : `${f * 100}%`}
              </button>
            ))}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-y-1 rounded-lg bg-surface-2 p-3 text-sm">
          <dt className="text-muted">Price</dt>
          <dd className="fig text-right">{price ? `৳${n2(price)}` : "—"}</dd>
          <dt className="text-muted">Shares × price</dt>
          <dd className="fig text-right">{tk(gross)}</dd>
          <dt className="text-muted">Commission ({p.rules.commissionPct}%)</dt>
          <dd className="fig text-right">{tk(fee)}</dd>
          <dt className="font-bold">{side === "buy" ? "You pay" : "You receive"}</dt>
          <dd className="fig text-right text-lg font-semibold">{tk(total)}</dd>
        </dl>

        <div>
          <label className="label" htmlFor="why">Why are you making this trade?</label>
          <textarea
            id="why"
            rows={4}
            className="textarea"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder={side === "buy" ? "e.g. Price bounced off the 50-day average with rising volume; P/E of 9 is below the industry; Holt forecast points 4% higher in 10 sessions." : "e.g. RSI above 75 and the price is at last month's resistance; taking profit after a 12% gain."}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TAGS.map((t) => (
              <button key={t} type="button" onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])} className={`chip cursor-pointer ${tags.includes(t) ? "chip-accent" : ""}`} aria-pressed={tags.includes(t)}>
                {t}
              </button>
            ))}
          </div>
          <p className="hint mt-2">Saved with the trade, together with the price, SMA 20/50, RSI, P/E and 52-week range at that moment{p.extraContext?.forecastModel ? " and your forecast" : ""}.</p>
        </div>

        <ul className="flex flex-col gap-1 text-sm">
          {checks.map((c, i) => (
            <li key={i} className={`flex items-start gap-2 ${c.ok ? "text-muted" : "text-down"}`}>
              <Icon name={c.ok ? "check" : "warning"} size={16} className={`mt-0.5 shrink-0 ${c.ok ? "text-up" : ""}`} />
              {c.text}
            </li>
          ))}
        </ul>

        {err && <p role="alert" className="rounded-md bg-down-soft px-3 py-2 text-sm text-down">{err}</p>}

        <button className={`btn h-11 text-base ${side === "buy" ? "btn-buy" : "btn-sell"}`} disabled={busy || !q || !price} onClick={submit}>
          {busy ? "Sending…" : `${side === "buy" ? "Buy" : "Sell"} ${q ? n0(q) : ""} ${p.symbol}${type === "limit" ? ` at ৳${limit}` : type === "historical" ? ` at ${fdate(day)} close` : ""}`}
        </button>
      </div>
    </Modal>
  );
}
