"use client";
import useSWR, { type SWRConfiguration } from "swr";
import { useSyncExternalStore } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The superuser can look at a student's account; ?as=<id> is carried on every account request. */
export function viewAs(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("sk_view_as");
}
export function setViewAs(id: number | null) {
  if (id == null) sessionStorage.removeItem("sk_view_as");
  else sessionStorage.setItem("sk_view_as", String(id));
  window.dispatchEvent(new Event("sk-view-as"));
}

function withAs(url: string) {
  const as = viewAs();
  if (!as || !/^\/api\/(portfolio|positions|ledger|orders|balance|corporate-action|notes|forecasts|backup|report)/.test(url)) return url;
  return url + (url.includes("?") ? "&" : "?") + "as=" + as;
}

export async function api<T = any>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(withAs(url), {
    method: opts.method || (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try {
    data = await r.json();
  } catch {
    /* empty */
  }
  if (!r.ok) {
    if (r.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login")) {
      location.href = "/login?next=" + encodeURIComponent(location.pathname);
    }
    throw new ApiError(r.status, data?.error || `Request failed (${r.status})`);
  }
  return data as T;
}

export function useApi<T = any>(url: string | null, cfg?: SWRConfiguration) {
  return useSWR<T>(url ? withAs(url) : null, (u: string) => api<T>(u), { revalidateOnFocus: false, ...cfg });
}

/* ---------- toasts ---------- */
type Toast = { id: number; kind: "ok" | "error" | "info"; text: string };
let toasts: Toast[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function toast(text: string, kind: Toast["kind"] = "ok") {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, kind, text }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, kind === "error" ? 7000 : 3500);
}
export function useToasts() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => toasts,
    () => toasts
  );
}

/* ---------- saved logins on this device ---------- */
export interface SavedLogin {
  username: string;
  displayName: string;
  token: string;
  savedAt: string;
  avatar?: string | null;
}
const KEY = "sk_saved_logins";
export function savedLogins(): SavedLogin[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}
export function saveLogin(l: SavedLogin) {
  const list = savedLogins().filter((x) => x.username.toLowerCase() !== l.username.toLowerCase());
  try {
    localStorage.setItem(KEY, JSON.stringify([l, ...list].slice(0, 6)));
  } catch {
    /* storage blocked */
  }
}
export function forgetLogin(username: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(savedLogins().filter((x) => x.username !== username)));
  } catch {
    /* ignore */
  }
}

/* ---------- theme ---------- */
export function setTheme(t: "light" | "dark") {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("sk_theme", t);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event("sk-theme"));
}
export function useTheme(): "light" | "dark" {
  return useSyncExternalStore(
    (f) => {
      window.addEventListener("sk-theme", f);
      return () => window.removeEventListener("sk-theme", f);
    },
    () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"),
    () => "light"
  );
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}
