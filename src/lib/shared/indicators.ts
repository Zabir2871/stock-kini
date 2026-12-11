// Technical indicators. All take arrays oldest-first and return arrays of the same length (null where undefined).

export type Num = number | null;

export function sma(v: number[], n: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= n) s -= v[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function ema(v: number[], n: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  const k = 2 / (n + 1);
  let prev: number | null = null;
  for (let i = 0; i < v.length; i++) {
    if (i < n - 1) continue;
    if (prev == null) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += v[j];
      prev = s / n;
    } else prev = v[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function stdev(a: number[]) {
  if (a.length < 2) return 0;
  const m = a.reduce((x, y) => x + y, 0) / a.length;
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1));
}

export function bollinger(v: number[], n = 20, k = 2) {
  const mid = sma(v, n);
  const upper: Num[] = [],
    lower: Num[] = [];
  for (let i = 0; i < v.length; i++) {
    if (mid[i] == null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    const sl = v.slice(i - n + 1, i + 1);
    const m = mid[i] as number;
    const sd = Math.sqrt(sl.reduce((a, x) => a + (x - m) ** 2, 0) / n);
    upper.push(m + k * sd);
    lower.push(m - k * sd);
  }
  return { mid, upper, lower };
}

export function rsi(v: number[], n = 14): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  let g = 0,
    l = 0;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    const up = Math.max(d, 0),
      dn = Math.max(-d, 0);
    if (i <= n) {
      g += up;
      l += dn;
      if (i === n) {
        g /= n;
        l /= n;
        out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      }
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
  }
  return out;
}

export function macd(v: number[], fast = 12, slow = 26, signal = 9) {
  const f = ema(v, fast),
    s = ema(v, slow);
  const line: Num[] = v.map((_, i) => (f[i] != null && s[i] != null ? (f[i] as number) - (s[i] as number) : null));
  const firstIdx = line.findIndex((x) => x != null);
  const sig: Num[] = new Array(v.length).fill(null);
  if (firstIdx >= 0) {
    const sub = ema(line.slice(firstIdx) as number[], signal);
    sub.forEach((x, i) => (sig[firstIdx + i] = x));
  }
  const hist: Num[] = line.map((x, i) => (x != null && sig[i] != null ? x - (sig[i] as number) : null));
  return { line, signal: sig, hist };
}

export function atr(h: number[], l: number[], c: number[], n = 14): Num[] {
  const tr = c.map((_, i) => (i === 0 ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
  return ema(tr, n);
}

export function obv(c: number[], vol: number[]): number[] {
  const out = [0];
  for (let i = 1; i < c.length; i++) out.push(out[i - 1] + (c[i] > c[i - 1] ? vol[i] : c[i] < c[i - 1] ? -vol[i] : 0));
  return out;
}

export function returns(v: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < v.length; i++) if (v[i - 1] > 0) r.push(v[i] / v[i - 1] - 1);
  return r;
}

export function drawdown(v: number[]): number[] {
  let peak = -Infinity;
  return v.map((x) => {
    peak = Math.max(peak, x);
    return peak > 0 ? (x / peak - 1) * 100 : 0;
  });
}

export function linearTrend(v: number[]) {
  const n = v.length;
  if (n < 2) return { slope: 0, intercept: v[0] ?? 0, r2: 0 };
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += i;
    sy += v[i];
    sxx += i * i;
    sxy += i * v[i];
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
  const intercept = (sy - slope * sx) / n;
  const mean = sy / n;
  let ssTot = 0,
    ssRes = 0;
  for (let i = 0; i < n; i++) {
    ssTot += (v[i] - mean) ** 2;
    ssRes += (v[i] - (intercept + slope * i)) ** 2;
  }
  return { slope, intercept, r2: ssTot ? 1 - ssRes / ssTot : 0 };
}

/** Simple pivot-based support and resistance from the last `look` sessions. */
export function supportResistance(h: number[], l: number[], look = 60) {
  const hs = h.slice(-look),
    ls = l.slice(-look);
  const res: number[] = [],
    sup: number[] = [];
  for (let i = 2; i < hs.length - 2; i++) {
    if (hs[i] >= Math.max(hs[i - 1], hs[i - 2], hs[i + 1], hs[i + 2])) res.push(hs[i]);
    if (ls[i] <= Math.min(ls[i - 1], ls[i - 2], ls[i + 1], ls[i + 2])) sup.push(ls[i]);
  }
  const last = (a: number[]) => [...a].sort((x, y) => y - x).slice(0, 2);
  return { resistance: last(res), support: last(sup.map((x) => -x)).map((x) => -x) };
}

export function beta(asset: number[], market: number[]) {
  const n = Math.min(asset.length, market.length);
  if (n < 5) return null;
  const a = asset.slice(-n),
    m = market.slice(-n);
  const ma = a.reduce((x, y) => x + y, 0) / n,
    mm = m.reduce((x, y) => x + y, 0) / n;
  let cov = 0,
    vm = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i] - ma) * (m[i] - mm);
    vm += (m[i] - mm) ** 2;
  }
  return vm ? cov / vm : null;
}
