"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useLive } from "@/lib/live";
import { useApi, api, toast } from "@/lib/client";
import type { BoardRow } from "@/lib/queries-types";
import { Icon } from "../Icon";
import { Seg, Empty, Spark, Skeleton } from "../ui";
import { n2, pct, mn, date as fdate, tone, ago, n0 } from "@/lib/shared/format";
import { Board } from "./Board";
import { IndicesTab } from "./IndicesTab";
import { SectorsTab } from "./SectorsTab";
import { MoversTab } from "./MoversTab";
import { WelcomeCard } from "../HelpPage";

type Tab = "board" | "indices" | "sectors" | "movers";

export function MarketPage() {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = (sp.get("tab") as Tab) || "board";
  const day = sp.get("date");
  const { data: live, isLoading, mutate } = useLive();
  const { data: past, isLoading: pastLoading } = useApi<any>(day ? `/api/market/day?date=${day}` : null);
  const { data: idxHist } = useApi<{ history: any[] }>(`/api/market/indices?from=${new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10)}`);
  const { data: me } = useApi<{ user: { role: string } | null }>("/api/auth/me");

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(sp.toString());
    if (v == null) p.delete(k);
    else p.set(k, v);
    router.replace(`/market${p.size ? `?${p}` : ""}`, { scroll: false });
  };

  const board: BoardRow[] = (day ? past?.board : live?.board) || [];
  const lastStored = live?.days?.last || null;

  // Arrow keys step through stored sessions while looking at the past.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === "ArrowLeft") {
        const target = day ? past?.prev : lastStored;
        if (target) setParam("date", target);
      } else if (e.key === "ArrowRight" && day) {
        setParam("date", past?.next || null);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const indices = useMemo(() => {
    const hist = idxHist?.history || [];
    const codes = [
      { code: "DSEX", key: "dsex", name: "Broad index" },
      { code: "DSES", key: "dses", name: "Shariah index" },
      { code: "DS30", key: "ds30", name: "Blue-chip 30" },
    ];
    return codes.map((c) => {
      let value: number | null = null,
        change: number | null = null,
        changePct: number | null = null;
      if (day && past) {
        value = past.index?.[c.key] ?? null;
        const prev = past.prevIndex?.[c.key] ?? null;
        if (value && prev) {
          change = value - prev;
          changePct = (change / prev) * 100;
        }
      } else {
        const li = live?.state.indices.find((i) => i.code === c.code);
        if (li) {
          value = li.value;
          change = li.change;
          changePct = li.changePct ?? (li.change != null ? (li.change / (li.value - li.change)) * 100 : null);
        } else if (hist.length) {
          const a = hist[hist.length - 1], b = hist[hist.length - 2];
          value = a?.[c.key] ?? null;
          if (value && b?.[c.key]) {
            change = value - b[c.key];
            changePct = (change / b[c.key]) * 100;
          }
        }
      }
      const spark = hist.filter((h) => !day || h.date <= day).map((h) => h[c.key]).filter((v: number | null) => v && v > 0).slice(-60);
      return { ...c, value, change, changePct, spark };
    });
  }, [idxHist, live, past, day]);

  const breadth = useMemo(() => {
    const traded = board.filter((r) => (r.volume || 0) > 0);
    return {
      adv: traded.filter((r) => (r.changePct || 0) > 0).length,
      dec: traded.filter((r) => (r.changePct || 0) < 0).length,
      unch: traded.filter((r) => !r.changePct).length,
      value: board.reduce((a, r) => a + (r.valueMn || 0), 0),
      volume: board.reduce((a, r) => a + (r.volume || 0), 0),
      trades: board.reduce((a, r) => a + (r.trades || 0), 0),
    };
  }, [board]);

  const empty = !isLoading && live && !live.board.length && !day;

  return (
    <div className="flex flex-col gap-4">
      <WelcomeCard />
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="mr-auto">
          <h1 className="text-[2rem]">{day ? `Closing board, ${fdate(past?.date || day)}` : "Dhaka Stock Exchange"}</h1>
          <p className="text-sm text-muted">
            {day
              ? "Prices as they closed that day. Trades you place from here are recorded at the closing price of this date."
              : live?.state.updatedAt
                ? `Live prices from DSE, updated ${ago(live.state.updatedAt)}${live.state.phase === "open" ? ", refreshing every 30 seconds" : ""}.`
                : "Loading live prices from DSE…"}
          </p>
        </div>
        <DateNav
          day={day ? past?.date || day : null}
          prev={day ? past?.prev : lastStored}
          next={day ? past?.next : null}
          first={live?.days?.first || null}
          last={lastStored}
          onChange={(d) => setParam("date", d)}
          onRefresh={async () => {
            await mutate(api("/api/market/live?force=1"), { revalidate: false }).catch((e) => toast((e as Error).message, "error"));
          }}
        />
      </div>

      {live?.state.error && !day && (
        <div className="flex items-start gap-2 rounded-lg border border-line bg-accent-soft px-3 py-2 text-sm text-accent-ink">
          <Icon name="warning" className="mt-0.5 shrink-0" />
          <span>
            The last attempt to reach DSE failed ({live.state.error.slice(0, 160)}). Showing the most recent prices we have.
          </span>
        </div>
      )}

      {empty ? (
        <FirstRun admin={me?.user?.role === "admin"} />
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indices">
            {indices.map((i) => (
              <Link key={i.code} href="/market?tab=indices" className="panel flex items-center gap-3 px-4 py-3 hover:border-line-strong">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="fig text-lg font-bold">{i.code}</span>
                    <span className="truncate text-xs text-muted">{i.name}</span>
                  </div>
                  <div className="fig text-[1.6rem] font-semibold leading-tight">{i.value ? n2(i.value) : "—"}</div>
                  <div className={`fig text-sm ${tone(i.change)}`}>
                    {i.change != null ? `${i.change > 0 ? "+" : ""}${n2(i.change)}  ${pct(i.changePct)}` : "No change data"}
                  </div>
                </div>
                <Spark values={i.spark} w={96} h={40} />
              </Link>
            ))}
            <div className="panel flex flex-col justify-between gap-2 px-4 py-3">
              <div className="flex items-baseline justify-between">
                <span className="fig text-lg font-bold">Breadth</span>
                <span className="fig text-sm text-muted">{n0(breadth.trades)} trades</span>
              </div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                <span style={{ flex: breadth.adv, background: "var(--up)" }} />
                <span style={{ flex: breadth.unch, background: "var(--flat)" }} />
                <span style={{ flex: breadth.dec, background: "var(--down)" }} />
              </div>
              <div className="fig flex justify-between text-sm">
                <span className="up">{breadth.adv} up</span>
                <span className="flat">{breadth.unch} same</span>
                <span className="down">{breadth.dec} down</span>
              </div>
              <div className="fig text-sm text-muted">Turnover ৳{mn(breadth.value)} · {n0(breadth.volume)} shares</div>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <Seg<Tab>
              label="Market views"
              value={tab}
              onChange={(v) => setParam("tab", v === "board" ? null : v)}
              options={[
                { v: "board", label: <><Icon name="market" size={15} />Price board</> },
                { v: "indices", label: <><Icon name="line" size={15} />Indices</> },
                { v: "sectors", label: <><Icon name="grid" size={15} />Sectors & industries</> },
                { v: "movers", label: <><Icon name="bolt" size={15} />Top movers</> },
              ]}
            />
          </div>

          {(isLoading && !day) || (pastLoading && day) ? (
            <Skeleton h={420} />
          ) : tab === "board" ? (
            <Board rows={board} past={day ? past?.date || day : null} listed={live?.listed ?? null} />
          ) : tab === "indices" ? (
            <IndicesTab />
          ) : tab === "sectors" ? (
            <SectorsTab board={board} day={day ? past?.date || day : null} />
          ) : (
            <MoversTab board={board} past={day ? past?.date || day : null} />
          )}
        </>
      )}
    </div>
  );
}

function DateNav({ day, prev, next, first, last, onChange, onRefresh }: { day: string | null; prev: string | null; next: string | null; first: string | null; last: string | null; onChange: (d: string | null) => void; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Choose a trading day">
      <button className="btn btn-icon" disabled={!prev} onClick={() => prev && onChange(prev)} title={prev ? `Go back to ${fdate(prev)}` : "No earlier stored session"} aria-label="Previous session">
        <Icon name="back" />
      </button>
      <label className="relative">
        <span className="sr-only">Session date</span>
        <input
          type="date"
          className="input fig w-[10.5rem]"
          value={day || ""}
          min={first || undefined}
          max={last || undefined}
          onChange={(e) => onChange(e.target.value || null)}
        />
      </label>
      <button className="btn btn-icon" disabled={!day} onClick={() => onChange(next)} title={next ? `Forward to ${fdate(next)}` : "Back to live"} aria-label="Next session">
        <Icon name="forward" />
      </button>
      {day ? (
        <button className="btn btn-primary" onClick={() => onChange(null)}>
          <Icon name="bolt" size={16} /> Live
        </button>
      ) : (
        <button
          className="btn"
          disabled={busy}
          title="Fetch prices from DSE now"
          onClick={async () => {
            setBusy(true);
            await onRefresh();
            setBusy(false);
          }}
        >
          <Icon name="refresh" size={16} className={busy ? "animate-spin" : ""} /> Refresh
        </button>
      )}
    </div>
  );
}

function FirstRun({ admin }: { admin: boolean }) {
  return (
    <div className="panel">
      <Empty icon="database" title="No market data yet">
        {admin ? (
          <>
            This is a fresh database. Open the superuser console and use <b>Load price history</b> to fetch past sessions from DSE, and <b>Refresh live prices</b> for today. It takes a few minutes the first time.
          </>
        ) : (
          <>The superuser has not loaded market data yet. Ask them to open the superuser console and load DSE prices.</>
        )}
      </Empty>
      {admin && (
        <div className="flex justify-center pb-8">
          <Link href="/admin?tab=data" className="btn btn-primary">
            <Icon name="database" size={16} /> Open data loader
          </Link>
        </div>
      )}
    </div>
  );
}
