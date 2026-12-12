"use client";
import { Children, isValidElement, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { explain, sectionHelp, GLOSSARY } from "@/lib/glossary";
import { Icon } from "./Icon";

/* One shared tooltip bubble for the whole app. It is drawn fixed on top of everything, so tables that scroll
   or clip their content never cut it off. Hover, keyboard focus and tap (phones) all open it. */

type TipState = { text: string; title?: string; rect: DOMRect } | null;
let state: TipState = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
function show(el: HTMLElement, text: string, title?: string, delay = 220) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    state = { text, title, rect: el.getBoundingClientRect() };
    emit();
  }, delay);
}
function hide() {
  clearTimeout(timer);
  if (state) {
    state = null;
    emit();
  }
}

export function TipLayer() {
  const s = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
    () => null
  );
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const h = () => hide();
    const k = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("scroll", h, true);
    window.addEventListener("resize", h);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("scroll", h, true);
      window.removeEventListener("resize", h);
      window.removeEventListener("keydown", k);
    };
  }, []);
  if (!mounted || !s) return null;
  const W = Math.min(300, window.innerWidth - 16);
  const left = Math.max(8, Math.min(window.innerWidth - W - 8, s.rect.left + s.rect.width / 2 - W / 2));
  const below = s.rect.bottom + 8 + 120 < window.innerHeight || s.rect.top < 140;
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[70] rounded-lg px-3 py-2 text-[0.82rem] leading-snug"
      style={{
        left,
        width: W,
        top: below ? s.rect.bottom + 8 : undefined,
        bottom: below ? undefined : window.innerHeight - s.rect.top + 8,
        background: "var(--rail)",
        color: "#e8eef4",
        boxShadow: "0 10px 30px rgba(0,0,0,.25)",
      }}
    >
      {s.title && <div className="mb-0.5 font-bold text-white">{s.title}</div>}
      {s.text}
    </div>,
    document.body
  );
}

export function tipProps(text: string, title?: string, noTap = false) {
  const h = handlers(text, title);
  if (noTap) return { onMouseEnter: h.onMouseEnter, onMouseLeave: h.onMouseLeave, onFocus: h.onFocus, onBlur: h.onBlur };
  return h;
}

function handlers(text: string, title?: string) {
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => show(e.currentTarget, text, title),
    onMouseLeave: hide,
    onFocus: (e: React.FocusEvent<HTMLElement>) => show(e.currentTarget, text, title, 0),
    onBlur: hide,
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      // Phones have no hover: a tap opens the tip (and does not trigger sorting or links underneath).
      if (window.matchMedia("(hover: none)").matches) {
        e.stopPropagation();
        e.preventDefault();
        if (state?.text === text) hide();
        else show(e.currentTarget, text, title, 0);
      }
    },
  };
}

function textOf(children: ReactNode): string {
  let out = "";
  Children.forEach(children, (c) => {
    if (typeof c === "string" || typeof c === "number") out += c;
    else if (isValidElement(c)) out += textOf((c.props as { children?: ReactNode }).children);
  });
  return out;
}

/**
 * Tooltip. With children: the children get a dotted underline and explain themselves. Without: an info icon.
 * `term` looks the text up in the glossary; `text` gives it directly.
 */
export function Tip({ term, text, children, className = "", noTap = false }: { term?: string; text?: string; children?: ReactNode; className?: string; noTap?: boolean }) {
  const body = text || (term ? GLOSSARY[term] || explain(term) : null);
  if (!body) return <>{children}</>;
  if (children == null)
    return (
      <button type="button" aria-label={`What is ${term || "this"}?`} className={`inline-grid h-4 w-4 shrink-0 place-items-center align-middle text-faint hover:text-ink ${className}`} {...handlers(body, term)}>
        <Icon name="info" size={14} />
      </button>
    );
  return (
    <span tabIndex={noTap ? undefined : 0} className={`cursor-help underline decoration-dotted decoration-[1.5px] underline-offset-[3px] [text-decoration-color:var(--faint)] ${className}`} {...tipProps(body, term, noTap)}>
      {children}
    </span>
  );
}

/** A label that explains itself when it is a known term ("P/E", "LTP", "Sharpe ratio"…); otherwise plain text. */
export function T({ children, term, noTap }: { children: ReactNode; term?: string; noTap?: boolean }) {
  const label = term || textOf(children);
  const body = explain(label);
  if (!body) return <>{children}</>;
  return <Tip text={body} noTap={noTap}>{children}</Tip>;
}

/** Section heading with an info icon describing what the section is for. */
export function SectionTitle({ children, help }: { children: ReactNode; help?: string }) {
  const body = help || sectionHelp(textOf(children));
  return (
    <h2 className="flex items-center gap-1.5">
      <span>{children}</span>
      {body && (
        <button type="button" aria-label="About this section" className="inline-grid h-5 w-5 place-items-center text-faint hover:text-ink" {...handlers(body)}>
          <Icon name="info" size={15} />
        </button>
      )}
    </h2>
  );
}
