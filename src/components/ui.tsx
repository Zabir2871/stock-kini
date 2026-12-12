"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";
import { tone } from "@/lib/shared/format";
import { useToasts } from "@/lib/client";
import { T, Tip } from "./Tip";

export function Change({ v, children, className = "" }: { v: number | null | undefined; children: ReactNode; className?: string }) {
  return <span className={`fig ${tone(v)} ${className}`}>{children}</span>;
}

export function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { v: T; label: ReactNode; title?: string }[]; label?: string }) {
  return (
    <div className="seg scroll-thin" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} title={o.title} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the open effect: callers pass a new function on every render,
  // and re-running the effect used to move focus away from the field being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", k);
    const t = setTimeout(() => body.current?.querySelector<HTMLElement>("input:not([type=hidden]),textarea,select")?.focus(), 30);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", k);
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        className={`panel max-h-[92dvh] w-full overflow-y-auto rounded-b-none sm:rounded-b-[10px] ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}
        style={{ boxShadow: "0 18px 50px rgba(10,20,30,.28)" }}
      >
        <div className="panel-head sticky top-0 z-10 bg-surface">
          <h2>{title}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div ref={body} className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

export function Toaster() {
  const list = useToasts();
  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-[60] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2 lg:bottom-6" aria-live="polite">
      {list.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm text-white"
          style={{ background: t.kind === "error" ? "var(--down)" : t.kind === "info" ? "var(--rail)" : "var(--up)", boxShadow: "0 8px 24px rgba(0,0,0,.2)" }}
        >
          <Icon name={t.kind === "error" ? "warning" : t.kind === "info" ? "info" : "check"} className="mt-0.5 shrink-0" />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon = "info", title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-muted">
        <Icon name={icon} size={22} />
      </span>
      <p className="fig text-lg font-semibold">{title}</p>
      {children && <div className="hint max-w-md">{children}</div>}
      {action}
    </div>
  );
}

export function Stat({ label, value, sub, className = "", help }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string; help?: string }) {
  return (
    <div className={className}>
      <div className="stat-label">{help ? <Tip text={help}>{label}</Tip> : <T>{label}</T>}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="text-sm">{sub}</div>}
    </div>
  );
}

export function Skeleton({ h = 200 }: { h?: number }) {
  return <div className="animate-pulse rounded-lg bg-surface-2" style={{ height: h }} />;
}

export function CategoryBadge({ c }: { c?: string | null }) {
  if (!c) return null;
  return (
    <span className={`cat cat-${c}`} title={`Category ${c}`}>
      {c}
    </span>
  );
}

export function Spark({ values, w = 90, h = 26, up }: { values: number[]; w?: number; h?: number; up?: boolean }) {
  if (values.length < 2) return <svg width={w} height={h} />;
  const min = Math.min(...values), max = Math.max(...values);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / (max - min || 1)) * (h - 4)).toFixed(1)}`).join(" ");
  const c = (up ?? values[values.length - 1] >= values[0]) ? "var(--up)" : "var(--down)";
  return (
    <svg width={w} height={h} aria-hidden="true">
      <polyline points={pts} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** On/off switch with a visible label. */
export function Switch({ checked, onChange, label, className = "", dark = false }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; className?: string; dark?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={`flex items-center gap-2 text-left ${className}`}>
      <span
        className="relative inline-block h-[18px] w-8 shrink-0 rounded-full transition-colors"
        style={{ background: checked ? "var(--accent)" : dark ? "rgba(255,255,255,.22)" : "var(--line-strong)" }}
      >
        <span className="absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all" style={{ left: checked ? 16 : 2 }} />
      </span>
      <span>{label}</span>
    </button>
  );
}
