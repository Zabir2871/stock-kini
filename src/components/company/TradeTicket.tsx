"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Seg } from "../ui";
import { Icon } from "../Icon";
import { api, toast, useApi } from "@/lib/client";
import { n2, n0, tk, date as fdate } from "@/lib/shared/format";
import { mutate as globalMutate } from "swr";
import { REASON_TAGS, buildReason, type ReasonFacts } from "@/lib/shared/reasons";
import { roundTick } from "@/lib/shared/rules";
import type { Bar } from "./PriceChart";

export type OrderKind = "market" | "limit" | "historical";

/** Prefill from a click on a chart: the order type, the day and a price. */
export interface TicketPreset {
  type?: OrderKind;
  date?: string | null;
  limit?: number | null;
  note?: string | null;
}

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
  preset?: TicketPreset | null;
  extraContext?: Record<string, unknown>;
  facts?: Omit<ReasonFacts, "side" | "price" | "date" | "holding" | "portfolio" | "bars" | "settlement" | "band"> | null;
}

export function TradeTicket(p: TicketProps) {
  const [side, setSide] = useState<"buy" | "sell">(p.side);
  const marketOpen = p.phase === "open" || p.phase === "post";
  const [type, setType] = useState<OrderKind>(p.presetDate ? "historical" : marketOpen ? "market" : "limit");
  const [qty, setQty] = useState("");
  const [limit, setLimit] = useState("");
  const [day, setDay] = useState(p.presetDate || p.bars[p.bars.length - 1]?.d || "");
  const [why, setWhy] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const inserted = useRef(new Map<string, string>()); // tag -> sentence it added to the text
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: pf } = useApi<any>(p.open ? "/api/portfolio" : null);
  const { data: past } = useApi<{ positions: Record<string, { qty: number; avgCost: number }> }>(p.open && type === "historical" && day ? `/api/positions?date=${day}` : null);

  useEffect(() => {
    if (!p.open) return;
    setSide(p.side);
    setErr(null);
    const pr = p.preset;
    if (pr?.type) setType(pr.type);
    else if (p.presetDate) setType("historical");
    if (pr?.date || p.presetDate) setDay((pr?.date || p.presetDate)!);
    if (pr?.limit) setLimit(String(roundTick(pr.limit, p.rules.tickSize)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open, p.side, p.presetDate, p.preset]);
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
  const heldThen = type === "historical" ? past?.positions?.[p.symbol]?.qty ?? 0 : null;
  const maxSell = heldThen ?? holding?.sellable ?? 0;

  const facts = (): ReasonFacts | null => {
    if (!p.facts || !price) return null;
    const h = type === "historical" ? past?.positions?.[p.symbol] : holding;
    return {
      ...p.facts,
      side,
      price,
      date: type === "historical" ? day : new Date().toISOString().slice(0, 10),
      bars: p.bars,
      settlement: p.settlement,
      band: p.band,
      holding: h ? { qty: h.qty, avgCost: h.avgCost, value: h.qty * price } : null,
      portfolio: pf ? { equity: pf.equity, cash: pf.cash, holdings: (pf.holdings || []).filter((x: any) => x.qty > 0).map((x: any) => ({ symbol: x.symbol, industry: x.industry, value: x.value })) } : null,
      forecast: p.extraContext?.forecastModel ? { model: String(p.extraContext.forecastModel), horizon: Number(p.extraContext.forecastHorizon), end: Number(p.extraContext.forecastEnd), low: Number(p.extraContext.forecastLow), high: Number(p.extraContext.forecastHigh) } : p.facts.forecast ?? null,
    };
  };

  function toggleTag(t: string) {
    if (tags.includes(t)) {
      setTags(tags.filter((x) => x !== t));
      const sentence = inserted.current.get(t);
      if (sentence) {
        setWhy((w) => w.replace(`• ${sentence}`, "").replace(/\n{2,}/g, "\n").trim());
        inserted.current.delete(t);
      }
      return;
    }
    setTags([...tags, t]);
    const f = facts();
    const sentence = f ? buildReason(t, f) : "";
    if (sentence) {
      inserted.current.set(t, sentence);
      setWhy((w) => (w.trim() ? `${w.trim()}\n• ${sentence}` : `• ${sentence}`));
    }
  }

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
  else checks.push({ ok: q <= maxSell, text: type === "historical" ? `You held ${n0(maxSell)} shares on ${fdate(day)} (only settled shares can be sold: T+${p.settlement})` : `${n0(maxSell)} settled shares you can sell (bought shares settle after T+${p.settlement})` });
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
          context: { ...(p.extraContext || {}), ...(p.preset?.note ? { chartPick: p.preset.note } : {}) },
        },
      });
      toast(
        r.status === "filled"
          ? `${side === "buy" ? "Bought" : "Sold"} ${n0(q)} ${p.symbol} at ৳${n2(r.fillPrice)}${type === "historical" ? ` (close of ${fdate(r.tradeDate)})` : ""}.`
          : `Limit order placed for ${fdate(r.tradeDate)}. It fills if the price reaches ৳${n2(Number(limit))}.`
      );
      globalMutate((k) => typeof k === "string" && /\/api\/(portfolio|ledger|orders|positions)/.test(k));
      setQty("");
      setWhy("");
      setTags([]);
      inserted.current.clear();
      p.onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const stepLimit = (d: number) => setLimit(String(Math.round((Number(limit || price) + d * p.rules.tickSize) * 100) / 100));
  const groups = [...new Set(REASON_TAGS.map((t) => t.group))];

  return (
    <Modal open={p.open} onClose={p.onClose} title={`${side === "buy" ? "Buy" : "Sell"} ${p.symbol}`}>
      <div className="flex flex-col gap-4">
        {p.preset?.note && (
          <p className="flex items-start gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-ink">
            <Icon name="info" size={16} className="mt-0.5 shrink-0" />
            {p.preset.note}
          </p>
        )}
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
          onChange={(v) => setType(v as OrderKind)}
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
          <label className="label flex justify-between" htmlFor="why">
            <span>Why are you making this trade?</span>
            <span className="font-normal">{p.rules.requireRationale ? "required by your instructor" : "optional"}</span>
          </label>
          <textarea
            id="why"
            rows={5}
            className="textarea"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Write your own reasoning, or tap the tags below to add sentences built from the real numbers."
          />
          <div className="mt-2 flex flex-col gap-2">
            {groups.map((g) => (
              <div key={g} className="flex flex-wrap items-center gap-1.5">
                <span className="w-24 shrink-0 text-xs font-bold text-muted">{g}</span>
                {REASON_TAGS.filter((t) => t.group === g).map((t) => (
                  <button key={t.tag} type="button" title={t.hint} onClick={() => toggleTag(t.tag)} className={`chip cursor-pointer ${tags.includes(t.tag) ? "chip-accent" : ""}`} aria-pressed={tags.includes(t.tag)}>
                    {tags.includes(t.tag) ? <Icon name="check" size={12} /> : null}
                    {t.tag}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <p className="hint mt-2">
            Tapping a tag adds a sentence with today's figures{type === "historical" ? ` as of ${fdate(day)}` : ""}; tapping it again removes it. Edit the text freely. The price, SMA 20/50, RSI, P/E and 52-week range are saved with the trade either way{p.extraContext?.forecastModel ? ", with your forecast" : ""}.
          </p>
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
