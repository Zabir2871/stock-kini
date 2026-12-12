"use client";
import { useApi } from "./client";
import type { BoardRow } from "./queries-types";

export interface LiveResponse {
  state: {
    updatedAt: string | null;
    phase: "pre" | "open" | "post" | "closed" | "weekend";
    dsePhase: string | null;
    tradeDate: string | null;
    indices: { code: string; value: number; change: number | null; changePct: number | null }[];
    totals: { trades?: number | null; volume?: number | null; valueMn?: number | null; marketCapMn?: number | null };
    source: string | null;
    error: string | null;
  };
  board: BoardRow[];
  days: { first: string | null; last: string | null; n: number };
  listed?: number | null;
  refreshError: string | null;
}

/** Live board, shared by the price tape, the market page and the trade ticket. Polls faster while DSE is open. */
export function useLive() {
  return useApi<LiveResponse>("/api/market/live", {
    refreshInterval: (d) => (d?.state.phase === "open" || d?.state.phase === "post" ? 30_000 : 300_000),
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
  });
}
