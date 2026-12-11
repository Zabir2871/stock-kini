"use client";
import { useState } from "react";

const TINTS = ["#2f6fb0", "#12805c", "#7a5bb5", "#b5523b", "#2a9d8f", "#8c6d46", "#c86b98", "#4a7a96", "#6b8e23", "#a0662a"];
function hash(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * Company logo. Tries the logo DSE or the superuser supplied, then the company's own website icon
 * (via DuckDuckGo and Google icon services), and falls back to a monogram.
 */
export function CompanyLogo({ symbol, logo, website, size = 32 }: { symbol: string; logo?: string | null; website?: string | null; size?: number }) {
  const sources = [
    logo || null,
    website ? `https://icons.duckduckgo.com/ip3/${website}.ico` : null,
    website ? `https://www.google.com/s2/favicons?domain=${website}&sz=128` : null,
  ].filter(Boolean) as string[];
  const [i, setI] = useState(0);
  const tint = TINTS[hash(symbol) % TINTS.length];
  const radius = Math.round(size * 0.24);
  if (i >= sources.length) {
    const letters = symbol.replace(/[^A-Z0-9]/gi, "").slice(0, symbol.length > 4 ? 3 : 4);
    return (
      <span
        aria-hidden="true"
        className="fig inline-grid shrink-0 place-items-center font-bold text-white"
        style={{ width: size, height: size, borderRadius: radius, background: tint, fontSize: size * (letters.length > 3 ? 0.3 : 0.36), letterSpacing: "0.02em" }}
      >
        {letters}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sources[i]}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setI(i + 1)}
      onLoad={(e) => {
        // Icon services answer unknown sites with a tiny generic globe; treat that as "no logo".
        if ((e.currentTarget as HTMLImageElement).naturalWidth <= 16 && i < sources.length) setI(i + 1);
      }}
      className="shrink-0 bg-white object-contain"
      style={{ width: size, height: size, borderRadius: radius, border: "1px solid var(--line)", padding: size > 28 ? 3 : 2 }}
    />
  );
}
