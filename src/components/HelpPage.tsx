"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { GLOSSARY } from "@/lib/glossary";
import { Icon } from "./Icon";
import { SectionTitle } from "./Tip";

const TOUR: { icon: string; title: string; href: string; body: string }[] = [
  { icon: "market", title: "Market", href: "/market", body: "The live DSE price board for every listed security, the DSEX, DSES and DS30 indices, sector and industry indices, and the day's movers. Use the arrows or the date box to go back to any stored day: everything on the page, including your profit if sold, switches to that day's closing prices." },
  { icon: "candle", title: "Company pages", href: "/market", body: "Click a company for its charts (line, candlestick, trends and indicators), DSE profile, dividends, peers and risk statistics. Change the date window at the top. The Forecast tab compares 14 methods on the company's past prices; the Profit calculator shows what buying on one date and selling on another would have earned. Click any day on a chart to place a market or limit order for it." },
  { icon: "buy", title: "Trading", href: "/market", body: "Buy and sell with practice money at real prices. DSE rules apply: circuit-breaker price limits, ৳0.10 ticks, settlement after T+2 (T+3 for Z category), no short selling, and brokerage commission. Market orders fill now during trading hours; limit orders wait for the price; past-date orders use that day's close. Reasoning tags write a sentence from the real figures, and you can edit it." },
  { icon: "portfolio", title: "Portfolio", href: "/portfolio", body: "Your cash, holdings, open orders, account value over time against DSEX, risk measures and projections. Shares count as held until you sell; dividends are credited on their record date if your shares had settled by then." },
  { icon: "journal", title: "Journal", href: "/journal", body: "Every money and share movement with your reasoning, plus research notes. Your instructor reads this in the report." },
  { icon: "report", title: "Reports", href: "/reports", body: "Choose the charts and sections, give the report a title, and download it as PDF, Word, Excel, CSV, JSON or an image. A full backup can be imported again from Account." },
  { icon: "account", title: "Account", href: "/account", body: "Your name, student ID, course, avatar and password; the practice balance (every change is logged with its date and reason); backups; and devices with a saved one-tap login." },
];

export function HelpPage() {
  const [q, setQ] = useState("");
  const terms = useMemo(() => {
    const t = q.trim().toLowerCase();
    const all = Object.entries(GLOSSARY).filter(([k]) => k.length > 1);
    return (t ? all.filter(([k, v]) => k.toLowerCase().includes(t) || v.toLowerCase().includes(t)) : all).sort((a, b) => a[0].localeCompare(b[0]));
  }, [q]);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[2rem]">Help</h1>
        <p className="max-w-[70ch] text-sm text-muted">
          Stock Kini is a practice trading floor for the Dhaka Stock Exchange. You get a pretend balance, invest it at real DSE prices, write down why you made each trade, and at the end of the semester download a report of every transaction and your profit or loss.
        </p>
      </div>

      <section className="panel">
        <div className="panel-head"><SectionTitle help="What each part of the site does.">Where things are</SectionTitle></div>
        <div className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
          {TOUR.map((t) => (
            <Link key={t.title} href={t.href} className="flex gap-3 bg-surface p-4 hover:bg-surface-2">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink"><Icon name={t.icon} size={18} /></span>
              <span>
                <span className="block font-bold">{t.title}</span>
                <span className="block text-sm text-muted">{t.body}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><SectionTitle help="Hover over, focus or tap any underlined label or ⓘ icon in the app to see these explanations in place.">Getting around</SectionTitle></div>
        <ul className="grid gap-2 p-4 text-sm sm:grid-cols-2">
          <li><span className="underline decoration-dotted underline-offset-[3px]">Dotted underlines</span> and <Icon name="info" size={13} className="inline align-[-2px]" /> icons explain a figure or a section: hover with a mouse, or tap on a phone.</li>
          <li>Press <span className="kbd">/</span> or tap <Icon name="search" size={13} className="inline align-[-2px]" /> to find any company or page.</li>
          <li>Green means a rise or a profit, red a fall or a loss. Prices are in Taka (৳); Lac = 1,00,000 and Cr = 1,00,00,000.</li>
          <li>Press <span className="kbd">?</span> on a keyboard for shortcuts. On phones, pages are laid out for one hand and tables scroll sideways.</li>
        </ul>
      </section>

      <section className="panel">
        <div className="panel-head flex-wrap">
          <SectionTitle help="Every term the app explains in its tooltips.">Glossary</SectionTitle>
          <label className="relative w-full sm:w-72">
            <Icon name="search" size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-8" placeholder="Search terms, e.g. settlement" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the glossary" />
          </label>
        </div>
        {terms.length ? (
          <dl className="grid gap-x-8 px-4 pb-4 md:grid-cols-2">
            {terms.map(([k, v]) => (
              <div key={k} className="border-b border-line py-2.5">
                <dt className="fig font-bold">{k}</dt>
                <dd className="text-sm text-muted">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="p-4 text-sm text-muted">No term matches “{q}”.</p>
        )}
      </section>
    </div>
  );
}

/** First-visit card on the market page; dismissed once per browser. */
export function WelcomeCard() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(!localStorage.getItem("sk_welcome_done"));
    } catch {}
  }, []);
  if (!show) return null;
  const close = () => {
    setShow(false);
    try {
      localStorage.setItem("sk_welcome_done", "1");
    } catch {}
  };
  return (
    <section className="panel flex flex-col gap-3 border-l-4 p-4 sm:flex-row sm:items-center" style={{ borderLeftColor: "var(--accent)" }}>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-bold">Welcome to Stock Kini</p>
        <p className="text-muted">Invest your practice balance at real DSE prices, note why you made each trade, and download your semester report from Reports. Hover over or tap any dotted label or ⓘ to see what it means.</p>
      </div>
      <div className="flex gap-2">
        <Link href="/help" className="btn btn-sm btn-primary" onClick={close}>Read the help</Link>
        <button className="btn btn-sm" onClick={close}>Got it</button>
      </div>
    </section>
  );
}
