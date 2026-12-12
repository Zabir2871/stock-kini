"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, Mark } from "./Icon";
import { api, setTheme, useTheme, viewAs, setViewAs, useApi } from "@/lib/client";
import { useLive } from "@/lib/live";
import { n2, pct, tone, ago } from "@/lib/shared/format";
import { Modal, Switch } from "./ui";
import { CompanyLogo } from "./CompanyLogo";
import { Avatar } from "./Avatar";

interface User {
  id: number;
  username: string;
  displayName: string;
  role: "user" | "admin";
  avatar?: string | null;
}

const NAV = [
  { href: "/market", label: "Market", icon: "market", key: "m" },
  { href: "/portfolio", label: "Portfolio", icon: "portfolio", key: "p" },
  { href: "/journal", label: "Journal", icon: "journal", key: "j" },
  { href: "/reports", label: "Reports", icon: "report", key: "r" },
  { href: "/account", label: "Account", icon: "account", key: "a" },
];

const PHASE_TEXT: Record<string, string> = {
  pre: "Pre-open",
  open: "Market open",
  post: "Post-close session",
  closed: "Closed",
  weekend: "Weekend",
};

export function Shell({ user, children }: { user: User; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const theme = useTheme();
  const { data: live } = useLive();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [asId, setAsId] = useState<string | null>(null);
  const [tapeOn, setTapeOnState] = useState(true);
  useEffect(() => {
    try {
      setTapeOnState(localStorage.getItem("sk_tape") !== "off");
    } catch {
      /* ignore */
    }
  }, []);
  const setTapeOn = (v: boolean) => {
    setTapeOnState(v);
    try {
      localStorage.setItem("sk_tape", v ? "on" : "off");
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const f = () => setAsId(viewAs());
    f();
    window.addEventListener("sk-view-as", f);
    return () => window.removeEventListener("sk-view-as", f);
  }, []);

  // Keyboard: Ctrl/Cmd+K or "/" = search, "?" = shortcuts, "g" then a letter = go to a page.
  useEffect(() => {
    let g = false;
    let gTimer: ReturnType<typeof setTimeout>;
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
      } else if (e.key === "?") setHelp(true);
      else if (e.key === "t" && !g) setTapeOnState((v) => {
        try {
          localStorage.setItem("sk_tape", v ? "off" : "on");
        } catch {
          /* ignore */
        }
        return !v;
      });
      else if (e.key === "g") {
        g = true;
        clearTimeout(gTimer);
        gTimer = setTimeout(() => (g = false), 900);
      } else if (g) {
        const n = [...NAV, { href: "/admin", key: "s" }, { href: "/help", key: "h" }].find((x) => x.key === e.key);
        if (n) router.push(n.href);
        g = false;
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [router]);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setViewAs(null);
    router.replace("/login");
    router.refresh();
  }

  const nav = user.role === "admin" ? [...NAV, { href: "/admin", label: "Superuser", icon: "admin", key: "s" }] : NAV;
  const phase = live?.state.phase || "closed";

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[212px_minmax(0,1fr)]">
      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-dvh flex-col bg-rail text-rail-ink lg:flex">
        <Link href="/market" className="flex items-center gap-2.5 px-5 pb-5 pt-5 text-white">
          <Mark size={30} />
          <span className="fig text-[1.45rem] font-semibold">Stock Kini</span>
        </Link>
        <button onClick={() => setPalette(true)} className="mx-3 mb-4 flex items-center gap-2 rounded-md border border-white/15 px-3 py-2 text-left text-sm hover:border-white/35">
          <Icon name="search" size={16} />
          <span className="flex-1">Find a company</span>
          <span className="kbd border-white/25 bg-transparent text-rail-ink">/</span>
        </button>
        <nav className="flex flex-col gap-0.5 px-3" aria-label="Main">
          {nav.map((n) => {
            const active = path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-3 rounded-md px-3 py-2 font-bold ${active ? "bg-white/10 text-white" : "hover:bg-white/5 hover:text-white"}`}
              >
                {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-accent" />}
                <Icon name={n.icon} />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-3 border-t border-white/10 p-4 text-sm">
          <MarketStatus phase={phase} updatedAt={live?.state.updatedAt ?? null} dark />
          <div className="flex items-center gap-2">
            <Link href="/account" title="Account and avatar"><Avatar spec={user.avatar} name={user.displayName} size={32} /></Link>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold text-white">{user.displayName}</span>
              <span className="block truncate text-xs">{user.role === "admin" ? "Superuser" : `@${user.username}`}</span>
            </span>
            <button className="btn btn-ghost btn-icon text-rail-ink hover:bg-white/10" title={theme === "dark" ? "Light theme" : "Dark theme"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              <Icon name={theme === "dark" ? "sun" : "moon"} />
            </button>
            <button className="btn btn-ghost btn-icon text-rail-ink hover:bg-white/10" title="Sign out" onClick={logout}>
              <Icon name="logout" />
            </button>
          </div>
          <Switch dark checked={tapeOn} onChange={setTapeOn} label={<span className="text-xs">Price ribbon</span>} />
          <Link href="/help" className={`flex items-center gap-1.5 text-xs hover:text-white ${path.startsWith("/help") ? "text-white" : ""}`}>
            <Icon name="info" size={15} /> Help and glossary
          </Link>
          <button className="flex items-center gap-1.5 text-xs hover:text-white" onClick={() => setHelp(true)}>
            <Icon name="keyboard" size={15} /> Keyboard shortcuts
          </button>
        </div>
      </aside>

      <div className="min-w-0 pb-20 lg:pb-0">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center gap-2 bg-rail px-3 py-2 text-rail-ink lg:hidden">
          <Link href="/market" className="flex items-center gap-2 text-white">
            <Mark size={26} />
            <span className="fig text-lg font-semibold">Stock Kini</span>
          </Link>
          <span className="ml-auto" />
          <MarketStatus phase={phase} updatedAt={live?.state.updatedAt ?? null} dark compact />
          <Link href="/help" className="btn btn-ghost btn-icon text-white" aria-label="Help and glossary">
            <Icon name="info" />
          </Link>
          <button className="btn btn-ghost btn-icon text-white" aria-label="Search" onClick={() => setPalette(true)}>
            <Icon name="search" />
          </button>
          <button className={`btn btn-ghost btn-icon ${tapeOn ? "text-accent" : "text-white/60"}`} aria-label={tapeOn ? "Hide price ribbon" : "Show price ribbon"} aria-pressed={tapeOn} onClick={() => setTapeOn(!tapeOn)}>
            <Icon name="tape" />
          </button>
          <button className="btn btn-ghost btn-icon text-white" aria-label="Theme" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
        </header>

        {tapeOn && <Tape />}

        {asId && user.role === "admin" && <ViewingAs id={asId} />}

        <div className="mx-auto max-w-[1500px] px-3 py-4 sm:px-5 lg:py-6">{children}</div>
      </div>

      {/* Mobile tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden" style={{ gridTemplateColumns: `repeat(${nav.length}, 1fr)` }} aria-label="Main">
        {nav.map((n) => {
          const active = path.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-2 text-[0.7rem] font-bold ${active ? "text-ink" : "text-muted"}`}>
              <span className={`grid h-7 w-12 place-items-center rounded-full ${active ? "bg-accent-soft text-accent-ink" : ""}`}>
                <Icon name={n.icon} size={20} />
              </span>
              {n.label === "Superuser" ? "Admin" : n.label}
            </Link>
          );
        })}
      </nav>

      <Palette open={palette} onClose={() => setPalette(false)} admin={user.role === "admin"} onLogout={logout} />
      <Modal open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts">
        <ul className="grid gap-2 text-sm">
          {[
            [["/"], "Find a company or page"],
            [["Ctrl", "K"], "Find a company or page"],
            [["g", "m"], "Market"],
            [["g", "p"], "Portfolio"],
            [["g", "j"], "Journal"],
            [["g", "r"], "Reports"],
            [["g", "a"], "Account"],
            [["g", "h"], "Help and glossary"],
            [["b"], "Buy (on a company page)"],
            [["s"], "Sell (on a company page)"],
            [["f"], "Open forecasts (on a company page)"],
            [["←", "→"], "Previous / next session (market board, past view)"],
            [["t"], "Show or hide the price ribbon"],
            [["?"], "This list"],
          ].map(([keys, label]) => (
            <li key={label as string} className="flex items-center justify-between gap-4 border-b border-line pb-2">
              <span>{label as string}</span>
              <span className="flex gap-1">{(keys as string[]).map((k) => <span key={k} className="kbd">{k}</span>)}</span>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}

function MarketStatus({ phase, updatedAt, dark, compact }: { phase: string; updatedAt: string | null; dark?: boolean; compact?: boolean }) {
  const live = phase === "open" || phase === "post";
  return (
    <div className={`flex items-center gap-2 ${compact ? "text-xs" : "text-sm"}`} title={updatedAt ? `Prices updated ${ago(updatedAt)}` : "No prices loaded yet"}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${live ? "animate-pulse bg-[#5fd3a6]" : "bg-white/40"}`} />
      <span className={dark ? "text-white" : ""}>{PHASE_TEXT[phase] || phase}</span>
      {!compact && updatedAt && <span className="opacity-70">· {ago(updatedAt)}</span>}
    </div>
  );
}

function Tape() {
  const { data } = useLive();
  const items = useMemo(() => {
    if (!data) return [];
    const idx = data.state.indices.filter((i) => ["DSEX", "DSES", "DS30"].includes(i.code));
    const movers = [...data.board].filter((r) => (r.valueMn || 0) > 0).sort((a, b) => (b.valueMn || 0) - (a.valueMn || 0)).slice(0, 40);
    return [
      ...idx.map((i) => ({ key: i.code, href: "/market?tab=indices", sym: i.code, px: n2(i.value), ch: i.changePct ?? (i.change != null ? (i.change / (i.value - i.change)) * 100 : null) })),
      ...movers.map((r) => ({ key: r.symbol, href: `/company/${encodeURIComponent(r.symbol)}`, sym: r.symbol, px: n2(r.ltp || r.close), ch: r.changePct })),
    ];
  }, [data]);
  if (!items.length) return <div className="tape" />;
  const row = (dup: boolean) =>
    items.map((it) => (
      <Link key={(dup ? "d" : "") + it.key} href={it.href} tabIndex={dup ? -1 : 0} aria-hidden={dup || undefined}>
        <span className="sym">{it.sym}</span>
        <span className="px">{it.px}</span>
        <span className={tone(it.ch) === "up" ? "u" : tone(it.ch) === "down" ? "d" : ""}>
          {tone(it.ch) === "up" ? "▲" : tone(it.ch) === "down" ? "▼" : "■"} {pct(it.ch, 2, false)}
        </span>
      </Link>
    ));
  return (
    <div className="tape" role="marquee" aria-label="Most traded instruments">
      <div className="tape-track" style={{ ["--tape-duration" as string]: `${Math.max(60, items.length * 4)}s` }}>
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}

function ViewingAs({ id }: { id: string }) {
  const { data } = useApi<{ users: { id: number; display_name: string; username: string }[] }>("/api/admin/users");
  const u = data?.users.find((x) => String(x.id) === id);
  return (
    <div className="flex items-center gap-3 bg-accent-soft px-4 py-2 text-sm text-accent-ink">
      <Icon name="user" />
      <span>
        Viewing <b>{u ? `${u.display_name} (@${u.username})` : `user #${id}`}</b>. Portfolio, journal, reports and orders now act on this account.
      </span>
      <button className="btn btn-sm ml-auto" onClick={() => setViewAs(null)}>
        Back to my account
      </button>
    </div>
  );
}

function Palette({ open, onClose, admin, onLogout }: { open: boolean; onClose: () => void; admin: boolean; onLogout: () => void }) {
  const { data } = useLive();
  const router = useRouter();
  const [qText, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      setTimeout(() => input.current?.focus(), 20);
    }
  }, [open]);

  const results = useMemo(() => {
    const t = qText.trim().toLowerCase();
    const pages = [
      { kind: "page", label: "Market board", href: "/market", icon: "market" },
      { kind: "page", label: "Indices", href: "/market?tab=indices", icon: "line" },
      { kind: "page", label: "Sectors and industries", href: "/market?tab=sectors", icon: "grid" },
      { kind: "page", label: "Portfolio", href: "/portfolio", icon: "portfolio" },
      { kind: "page", label: "Journal", href: "/journal", icon: "journal" },
      { kind: "page", label: "Reports and downloads", href: "/reports", icon: "report" },
      { kind: "page", label: "Account, backups and balance", href: "/account", icon: "account" },
      { kind: "page", label: "Help and glossary", href: "/help", icon: "info" },
      ...(admin ? [{ kind: "page", label: "Superuser console", href: "/admin", icon: "admin" }] : []),
      { kind: "action", label: "Sign out", href: "#logout", icon: "logout" },
    ];
    const cos = (data?.board || []).map((r) => ({ kind: "company", label: r.symbol, sub: r.name || r.industry || "", href: `/company/${encodeURIComponent(r.symbol)}`, row: r }));
    if (!t) return [...pages.slice(0, 7), ...cos.sort((a, b) => (b.row.valueMn || 0) - (a.row.valueMn || 0)).slice(0, 8)];
    const score = (s: string, sub = "") => {
      const a = s.toLowerCase(), b = sub.toLowerCase();
      if (a === t) return 100;
      if (a.startsWith(t)) return 80 - a.length;
      if (a.includes(t)) return 50;
      if (b.includes(t)) return 30;
      return 0;
    };
    return [...cos.map((c) => ({ ...c, s: score(c.label, c.sub) })), ...pages.map((p) => ({ ...p, s: score(p.label) - 5 }))]
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 14);
  }, [qText, data, admin]);

  function go(i: number) {
    const r = results[i];
    if (!r) return;
    onClose();
    if (r.href === "#logout") onLogout();
    else router.push(r.href);
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel w-full max-w-xl overflow-hidden" style={{ boxShadow: "0 18px 50px rgba(10,20,30,.3)" }} role="dialog" aria-label="Search">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Icon name="search" className="text-muted" />
          <input
            ref={input}
            value={qText}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(results.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") go(sel);
              else if (e.key === "Escape") onClose();
            }}
            placeholder="Trading code, company name or page"
            className="h-12 flex-1 bg-transparent text-base outline-none"
            aria-label="Search"
          />
          <span className="kbd">Esc</span>
        </div>
        <ul className="max-h-[55vh] overflow-y-auto py-1" role="listbox">
          {results.map((r: any, i) => (
            <li key={r.href + r.label} role="option" aria-selected={i === sel}>
              <button onMouseEnter={() => setSel(i)} onClick={() => go(i)} className={`flex w-full items-center gap-3 px-3 py-2 text-left ${i === sel ? "bg-accent-soft" : ""}`}>
                {r.kind === "company" ? <CompanyLogo symbol={r.row.symbol} logo={r.row.logo} website={r.row.website} size={26} /> : <span className="grid h-[26px] w-[26px] place-items-center text-muted"><Icon name={r.icon} /></span>}
                <span className="min-w-0 flex-1">
                  <span className="fig block font-semibold">{r.label}</span>
                  {r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}
                </span>
                {r.kind === "company" && (
                  <span className="text-right">
                    <span className="fig block">{n2(r.row.ltp || r.row.close)}</span>
                    <span className={`fig block text-xs ${tone(r.row.changePct)}`}>{pct(r.row.changePct)}</span>
                  </span>
                )}
              </button>
            </li>
          ))}
          {!results.length && <li className="px-4 py-6 text-center text-muted">Nothing matches “{qText}”.</li>}
        </ul>
      </div>
    </div>
  );
}
