"use client";
import { useEffect, useMemo, useState } from "react";
import { MODELS, runModel, rollingBacktest, score, futureDates, defaults, type Metrics } from "@/lib/shared/forecast";
import { Chart, axis, cssVar, SERIES } from "../Chart";
import { Seg, Empty } from "../ui";
import { Icon } from "../Icon";
import { api, toast, useApi } from "@/lib/client";
import { n2, pct, date as fdate, tone } from "@/lib/shared/format";
import { calcHold } from "@/lib/shared/calc";
import type { Bar } from "./PriceChart";
import { SectionTitle, T } from "../Tip";

type Mode = "future" | "backtest";

export interface ForecastPick {
  date: string;
  price: number;
  x: number;
  y: number;
  future: boolean;
}

export function ForecastPanel({
  symbol,
  bars,
  onUse,
  onPick,
  actions = [],
  commissionPct = 0.4,
  settlement = 2,
  dividendTaxPct = 0,
}: {
  symbol: string;
  bars: Bar[];
  onUse?: (ctx: Record<string, unknown>) => void;
  onPick?: (p: ForecastPick) => void;
  actions?: { record_date: string; cash_per_share: number; stock_pct: number }[];
  commissionPct?: number;
  settlement?: number;
  dividendTaxPct?: number;
}) {
  const [invest, setInvest] = useState("100000");
  const [mode, setMode] = useState<Mode>("future");
  const [primary, setPrimary] = useState("holt");
  const [compare, setCompare] = useState<string[]>(["naive", "linreg", "ar"]);
  const [h, setH] = useState(10);
  const [params, setParams] = useState<Record<string, number>>({});
  const [cut, setCut] = useState(Math.max(60, bars.length - 30));
  const [ranking, setRanking] = useState<{ id: string; m: Metrics | null }[] | null>(null);
  const [ranking_busy, setBusy] = useState(false);
  const { data: saved, mutate } = useApi<{ forecasts: any[] }>(`/api/forecasts?symbol=${encodeURIComponent(symbol)}`);

  const model = MODELS.find((m) => m.id === primary)!;
  const p = { ...defaults(model), ...params };
  useEffect(() => setParams({}), [primary]);
  useEffect(() => setCut(Math.max(60, bars.length - Math.max(30, h))), [bars.length, h]);

  const closes = useMemo(() => bars.map((b) => b.c), [bars]);
  const train = mode === "future" ? closes : closes.slice(0, cut);
  const baseDate = mode === "future" ? bars[bars.length - 1]?.d : bars[cut - 1]?.d;
  const fdates = useMemo(() => {
    if (mode === "backtest") {
      const real = bars.slice(cut, cut + h).map((b) => b.d);
      return real.length >= h ? real : [...real, ...futureDates(real[real.length - 1] || baseDate, h - real.length)];
    }
    return futureDates(baseDate, h);
  }, [mode, bars, cut, h, baseDate]);

  const runs = useMemo(() => {
    if (train.length < 20) return [];
    const ids = [primary, ...compare.filter((c) => c !== primary)];
    return ids.map((id) => ({ id, out: runModel(id, train, h, id === primary ? p : undefined) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [train, h, primary, compare, JSON.stringify(p)]);

  const actual = mode === "backtest" ? closes.slice(cut, cut + h) : [];
  const metrics = mode === "backtest" ? runs.map((r) => ({ id: r.id, m: score(actual, r.out, train[train.length - 1]) })) : [];

  const option = useMemo(() => {
    if (!runs.length) return null;
    const look = Math.min(Math.max(45, h * 5), train.length);
    const histDates = bars.slice(0, train.length).slice(-look).map((b) => b.d);
    const dates = [...histDates, ...fdates];
    const pad = (arr: number[]) => [...new Array(histDates.length - 1).fill(null), train[train.length - 1], ...arr.map((v) => Number(v.toFixed(2)))];
    const series: any[] = [
      { name: "History", type: "line", data: [...train.slice(-look), ...new Array(fdates.length).fill(null)], showSymbol: false, lineStyle: { color: cssVar("--ink"), width: 2 }, itemStyle: { color: cssVar("--ink") } },
    ];
    const prim = runs[0].out;
    if (prim.fitted?.length) {
      const fit = prim.fitted.slice(-look).map((v) => (Number.isFinite(v) ? Number(v.toFixed(2)) : null));
      series.push({ name: "Model fit (past)", type: "line", data: [...fit, ...new Array(fdates.length).fill(null)], showSymbol: false, lineStyle: { width: 1.3, type: "dotted", color: cssVar("--accent") }, itemStyle: { color: cssVar("--accent") } });
    }
    series.push(
      { name: "95% band low", type: "line", data: pad(prim.lo), showSymbol: false, lineStyle: { opacity: 0 }, stack: "band", silent: true, tooltip: { show: false } },
      { name: "95% band", type: "line", data: pad(prim.hi.map((v, i) => v - prim.lo[i])).map((v, i) => (i < histDates.length - 1 ? null : i === histDates.length - 1 ? 0 : v)), showSymbol: false, lineStyle: { opacity: 0 }, areaStyle: { color: cssVar("--accent") + "33" }, stack: "band", silent: true, tooltip: { show: false } }
    );
    runs.forEach((r, i) => {
      const m = MODELS.find((x) => x.id === r.id)!;
      series.push({ name: m.name, type: "line", data: pad(r.out.values), showSymbol: false, lineStyle: { width: i === 0 ? 2.5 : 1.4, type: i === 0 ? "solid" : "dashed", color: i === 0 ? cssVar("--accent") : SERIES[(i + 2) % SERIES.length] }, itemStyle: { color: i === 0 ? cssVar("--accent") : SERIES[(i + 2) % SERIES.length] } });
    });
    if (mode === "backtest") {
      series.push({ name: "What actually happened", type: "line", data: [...new Array(histDates.length - 1).fill(null), train[train.length - 1], ...actual], showSymbol: true, symbolSize: 4, lineStyle: { color: cssVar("--up"), width: 2.5 }, itemStyle: { color: cssVar("--up") } });
    }
    series[0].markLine = { silent: true, symbol: "none", data: [{ xAxis: histDates[histDates.length - 1] }], lineStyle: { color: cssVar("--muted"), type: "dashed" }, label: { formatter: mode === "backtest" ? "Forecast made here" : "Today", color: cssVar("--muted") } };
    return {
      tooltip: { trigger: "axis", valueFormatter: (v: number) => (v == null ? "—" : n2(v)) },
      legend: { type: "scroll", data: series.map((s) => s.name).filter((n) => !n.startsWith("95% band")) },
      grid: { left: 8, right: 12, top: 34, bottom: 8, containLabel: true },
      xAxis: axis({ type: "category", data: dates, boundaryGap: false }),
      yAxis: axis({ type: "value", scale: true }),
      dataZoom: [{ type: "inside" }],
      series,
    };
  }, [runs, train, bars, fdates, mode, actual]);

  async function rank() {
    setBusy(true);
    setRanking(null);
    const out: { id: string; m: Metrics | null }[] = [];
    for (const m of MODELS) {
      await new Promise((r) => setTimeout(r, 0)); // keep the page responsive
      out.push({ id: m.id, m: rollingBacktest(closes, m.id, h, 8) });
    }
    out.sort((a, b) => (a.m?.mape ?? 1e9) - (b.m?.mape ?? 1e9));
    setRanking(out);
    setBusy(false);
  }

  async function save() {
    const r = runs[0];
    if (!r) return;
    try {
      await api("/api/forecasts", {
        body: {
          symbol,
          model: primary,
          params: p,
          baseDate,
          horizon: h,
          points: fdates.map((d, i) => ({ date: d, value: Number(r.out.values[i].toFixed(2)), lo: Number(r.out.lo[i].toFixed(2)), hi: Number(r.out.hi[i].toFixed(2)) })),
          backtest: ranking?.find((x) => x.id === primary)?.m ?? null,
        },
      });
      toast("Forecast saved. Come back after the dates pass to see how it did.");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (bars.length < 40) return <Empty icon="forecast" title="Not enough history to forecast">At least 40 stored sessions are needed. Ask the superuser to load more price history.</Empty>;

  const lastPrice = closes[closes.length - 1];
  const prim = runs[0]?.out;
  const end = prim ? prim.values[prim.values.length - 1] : null;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Seg<Mode> label="Mode" value={mode} onChange={setMode} options={[{ v: "future", label: "Forecast ahead" }, { v: "backtest", label: "Test on the past" }]} />
          <Seg<string> label="Horizon" value={String(h)} onChange={(v) => setH(Number(v))} options={["5", "10", "20", "60"].map((x) => ({ v: x, label: `${x} sessions` }))} />
        </div>
        {mode === "backtest" && (
          <div className="panel px-4 py-3">
            <label className="label" htmlFor="cut">Pretend it is {fdate(bars[cut - 1]?.d)}: models only see data up to that day</label>
            <input id="cut" type="range" min={60} max={bars.length - 2} value={cut} onChange={(e) => setCut(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
            <div className="hint flex justify-between"><span>{fdate(bars[59]?.d)}</span><span>{fdate(bars[bars.length - 2]?.d)}</span></div>
          </div>
        )}
        <section className="panel">
          <div className="p-2">
            {option && (
              <Chart
                option={option}
                height={420}
                onAxisClick={(a) => {
                  const dates: string[] = (option.xAxis as any).data;
                  const d = dates[a.index];
                  if (!d || !onPick) return;
                  const fi = fdates.indexOf(d);
                  const price = fi >= 0 && runs[0] ? runs[0].out.values[fi] : bars.find((b) => b.d === d)?.c;
                  if (price) onPick({ date: d, price, x: a.x, y: a.y, future: fi >= 0 && mode === "future" });
                }}
              />
            )}
            {onPick && <p className="hint px-2">Tap any day on the chart to buy or sell at that price, or to use the day in the profit calculator.</p>}
          </div>
        </section>
        {mode === "future" && runs[0] && (
          <section className="panel overflow-x-auto">
            <div className="panel-head flex-wrap">
              <SectionTitle>If you buy now and sell on a forecast day</SectionTitle>
              <label className="flex items-center gap-2 text-sm">
                Invest ৳
                <input className="input fig w-32" inputMode="numeric" value={invest} onChange={(e) => setInvest(e.target.value.replace(/[^\d]/g, ""))} aria-label="Amount to invest" />
              </label>
            </div>
            <YieldTable
              base={{ date: bars[bars.length - 1].d, price: closes[closes.length - 1] }}
              dates={fdates}
              out={runs[0].out}
              amount={Number(invest) || 0}
              calendar={bars.map((b) => b.d)}
              actions={actions}
              commissionPct={commissionPct}
              settlement={settlement}
              dividendTaxPct={dividendTaxPct}
              onRow={(d, price) => onPick?.({ date: d, price, x: 0, y: 0, future: true })}
            />
          </section>
        )}
        {mode === "backtest" && metrics.length > 0 && (
          <section className="panel overflow-x-auto">
            <div className="panel-head"><SectionTitle>How each model did from {fdate(baseDate)}</SectionTitle></div>
            <MetricsTable rows={metrics} />
          </section>
        )}
        <section className="panel overflow-x-auto">
          <div className="panel-head">
            <SectionTitle>Which model suits {symbol}?</SectionTitle>
            <button className="btn btn-sm" onClick={rank} disabled={ranking_busy}>
              <Icon name="compare" size={15} /> {ranking_busy ? "Testing…" : ranking ? "Test again" : `Test all ${MODELS.length} models`}
            </button>
          </div>
          {ranking ? (
            <>
              <p className="hint px-4 pt-3">Each model forecast {h} sessions ahead from 8 different past dates; errors are averaged. Lower error is better. Use the best few, not just the top one.</p>
              <MetricsTable rows={ranking} onPick={setPrimary} />
            </>
          ) : (
            <p className="p-4 text-sm text-muted">Runs a walk-forward test: every model forecasts from several past dates and is scored against what really happened. Takes a few seconds.</p>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-4">
        <section className="panel">
          <div className="panel-head"><SectionTitle>Model</SectionTitle></div>
          <div className="flex flex-col gap-3 p-4">
            <select className="select" value={primary} onChange={(e) => setPrimary(e.target.value)} aria-label="Main model">
              {(["baseline", "smoothing", "regression", "time series", "simulation", "pattern", "combined"] as const).map((f) => (
                <optgroup key={f} label={f[0].toUpperCase() + f.slice(1)}>
                  {MODELS.filter((m) => m.family === f).map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className="text-sm text-muted">{model.about}</p>
            {model.params.map((pr) => (
              <div key={pr.key}>
                <label className="label flex justify-between" htmlFor={pr.key}><span>{pr.label}</span><span className="fig text-ink">{p[pr.key]}</span></label>
                <input id={pr.key} type="range" min={pr.min} max={pr.max} step={pr.step} value={p[pr.key]} onChange={(e) => setParams({ ...params, [pr.key]: Number(e.target.value) })} className="w-full accent-[var(--accent)]" />
              </div>
            ))}
            {prim && end != null && (
              <div className="rounded-md bg-surface-2 p-3">
                <div className="stat-label"><T>After {h} sessions ({fdate(fdates[fdates.length - 1])})</T></div>
                <div className="stat-value">৳{n2(end)} <span className={`text-base ${tone(end - lastPrice)}`}>{pct(((end - (mode === "future" ? lastPrice : train[train.length - 1])) / (mode === "future" ? lastPrice : train[train.length - 1])) * 100)}</span></div>
                <div className="hint">95% range ৳{n2(prim.lo[prim.lo.length - 1])} to ৳{n2(prim.hi[prim.hi.length - 1])}</div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {mode === "future" && <button className="btn btn-primary" onClick={save}><Icon name="check" size={16} /> Save forecast</button>}
              {onUse && prim && (
                <button className="btn" onClick={() => onUse({ forecastModel: model.name, forecastHorizon: h, forecastEnd: Number(end?.toFixed(2)), forecastLow: Number(prim.lo[prim.lo.length - 1].toFixed(2)), forecastHigh: Number(prim.hi[prim.hi.length - 1].toFixed(2)) })}>
                  Use in my trade note
                </button>
              )}
            </div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><SectionTitle>Compare with</SectionTitle></div>
          <div className="flex flex-col p-2">
            {MODELS.filter((m) => m.id !== primary).map((m) => (
              <label key={m.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface-2">
                <input type="checkbox" className="accent-[var(--accent)]" checked={compare.includes(m.id)} onChange={(e) => setCompare(e.target.checked ? [...compare, m.id] : compare.filter((x) => x !== m.id))} />
                {m.name}
              </label>
            ))}
          </div>
        </section>
        <SavedForecasts items={saved?.forecasts || []} onDelete={async (id) => { await api(`/api/forecasts/${id}`, { method: "DELETE" }); mutate(); }} />
      </aside>
    </div>
  );
}

function YieldTable({
  base,
  dates,
  out,
  amount,
  calendar,
  actions,
  commissionPct,
  settlement,
  dividendTaxPct,
  onRow,
}: {
  base: { date: string; price: number };
  dates: string[];
  out: { values: number[]; lo: number[]; hi: number[] };
  amount: number;
  calendar: string[];
  actions: { record_date: string; cash_per_share: number; stock_pct: number }[];
  commissionPct: number;
  settlement: number;
  dividendTaxPct: number;
  onRow: (date: string, price: number) => void;
}) {
  // Show every day for short horizons, about 15 evenly spaced days for long ones (always including the last).
  const step = Math.max(1, Math.ceil(dates.length / 15));
  const idx = dates.map((_, i) => i).filter((i) => i % step === step - 1 || i === dates.length - 1);
  const calc = (i: number, price: number) =>
    calcHold({ buyDate: base.date, buyPrice: base.price, sellDate: dates[i], sellPrice: price, amount, commissionPct, settlement, calendar, actions, dividendTaxPct });
  return (
    <table className="tbl">
      <thead>
        <tr><th><T>Sell on</T></th><th><T>Expected price</T></th><th><T>Profit</T></th><th><T>Return</T></th><th className="hidden sm:table-cell"><T>Yearly rate</T></th><th className="hidden md:table-cell">95% range of return</th><th /></tr>
      </thead>
      <tbody>
        {idx.map((i) => {
          const r = calc(i, out.values[i]);
          const lo = calc(i, out.lo[i]), hi = calc(i, out.hi[i]);
          return (
            <tr key={dates[i]}>
              <td className="l fig">{fdate(dates[i])}</td>
              <td className="fig">৳{n2(out.values[i])}</td>
              <td className={`fig ${tone(r.pnl)}`}>{r.pnl >= 0 ? "+" : "−"}৳{Math.abs(Math.round(r.pnl)).toLocaleString("en-IN")}{r.dividends ? <span className="block text-xs text-muted">incl. ৳{Math.round(r.dividends).toLocaleString("en-IN")} dividend</span> : null}</td>
              <td className={`fig ${tone(r.returnPct)}`}>{pct(r.returnPct)}</td>
              <td className={`fig hidden sm:table-cell ${tone(r.annualPct)}`}>{r.annualPct == null ? "—" : pct(r.annualPct, 1)}</td>
              <td className="fig hidden md:table-cell">{pct(lo.returnPct, 1)} to {pct(hi.returnPct, 1)}</td>
              <td><button className="btn btn-sm" onClick={() => onRow(dates[i], out.values[i])}>Order</button></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MetricsTable({ rows, onPick }: { rows: { id: string; m: Metrics | null }[]; onPick?: (id: string) => void }) {
  const best = Math.min(...rows.map((r) => r.m?.mape ?? Infinity));
  return (
    <table className="tbl">
      <thead>
        <tr><th><T>Model</T></th><th><T>Avg error %</T></th><th><T>Avg error ৳</T></th><th><T>RMSE</T></th><th><T>Right direction</T></th><th><T>Inside band</T></th>{onPick && <th />}</tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const m = MODELS.find((x) => x.id === r.id)!;
          return (
            <tr key={r.id}>
              <td className="l font-bold">{m.name}{r.m && r.m.mape === best && <span className="chip chip-accent ml-2">best</span>}</td>
              <td className="fig">{r.m ? `${r.m.mape.toFixed(2)}%` : "—"}</td>
              <td className="fig">{r.m ? n2(r.m.mae) : "—"}</td>
              <td className="fig">{r.m ? n2(r.m.rmse) : "—"}</td>
              <td className="fig">{r.m ? `${Math.round(r.m.direction * 100)}%` : "—"}</td>
              <td className="fig">{r.m ? `${Math.round(r.m.coverage * 100)}%` : "—"}</td>
              {onPick && <td><button className="btn btn-sm btn-ghost" onClick={() => onPick(r.id)}>Use</button></td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SavedForecasts({ items, onDelete }: { items: any[]; onDelete: (id: number) => void }) {
  return (
    <section className="panel">
      <div className="panel-head"><SectionTitle>Your saved forecasts</SectionTitle></div>
      {!items.length ? (
        <p className="p-4 text-sm text-muted">Saved forecasts are checked against real prices as the days pass.</p>
      ) : (
        <ul>
          {items.map((f) => {
            const act = new Map((f.actual || []).map((a: any) => [a.date, a.close]));
            const pairs = (f.points as any[]).filter((p) => act.has(p.date));
            const mape = pairs.length ? (pairs.reduce((s, p) => s + Math.abs((act.get(p.date) as number) - p.value) / (act.get(p.date) as number), 0) / pairs.length) * 100 : null;
            const m = MODELS.find((x) => x.id === f.model);
            return (
              <li key={f.id} className="flex items-start gap-2 border-b border-line px-4 py-2.5 last:border-0">
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-bold">{m?.name || f.model}</div>
                  <div className="hint">From {fdate(f.base_date)}, {f.horizon} sessions</div>
                  <div className="fig">
                    {pairs.length ? <>Checked {pairs.length}/{f.points.length} days · avg error <b>{mape!.toFixed(2)}%</b></> : "Waiting for real prices"}
                  </div>
                </div>
                <button className="btn btn-ghost btn-icon btn-sm" title="Delete" onClick={() => onDelete(f.id)}><Icon name="trash" size={15} /></button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
