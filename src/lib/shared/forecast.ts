// Forecasting models for daily closing prices. Every model is fitted on the series it is given (oldest first)
// and returns `h` future values with a 95% band. Backtests fit on data before a cutoff and compare with what
// actually happened, so a student can see which model has worked for a given company.

import { linearTrend, stdev } from "./indicators";

export interface ForecastOut {
  values: number[];
  lo: number[];
  hi: number[];
  fitted?: number[]; // the model's one-step-ahead fit over the training data (smoothing models)
}

export interface ModelDef {
  id: string;
  name: string;
  family: "baseline" | "smoothing" | "regression" | "time series" | "simulation" | "pattern" | "combined";
  about: string;
  params: { key: string; label: string; min: number; max: number; step: number; default: number }[];
  run: (y: number[], h: number, p: Record<string, number>) => ForecastOut;
}

const Z95 = 1.96;

function band(values: number[], sigma: number, growth: (k: number) => number = Math.sqrt): ForecastOut {
  return {
    values,
    lo: values.map((v, i) => Math.max(0, v - Z95 * sigma * growth(i + 1))),
    hi: values.map((v, i) => v + Z95 * sigma * growth(i + 1)),
  };
}

function diffStd(y: number[]) {
  const d: number[] = [];
  for (let i = 1; i < y.length; i++) d.push(y[i] - y[i - 1]);
  return stdev(d);
}

/* -------- smoothing -------- */

function sesFit(y: number[], a: number) {
  let level = y[0],
    sse = 0;
  const fitted = [y[0]];
  for (let i = 1; i < y.length; i++) {
    fitted.push(level);
    const e = y[i] - level;
    sse += e * e;
    level = level + a * e;
  }
  return { level, sse, fitted };
}

/** Additive Holt-Winters with a damped trend and a season of `m` sessions (5 = one DSE week). */
function hwFit(y: number[], a: number, b: number, g: number, phi: number, m: number) {
  const n0 = Math.min(y.length, m * 2);
  const base = y.slice(0, m).reduce((p, q) => p + q, 0) / m;
  const season = y.slice(0, m).map((v) => v - base);
  let level = base,
    trend = n0 >= 2 * m ? (y.slice(m, 2 * m).reduce((p, q) => p + q, 0) / m - base) / m : 0,
    sse = 0;
  const fitted: number[] = [];
  for (let i = 0; i < y.length; i++) {
    const s = season[i % m];
    const f = level + phi * trend + s;
    fitted.push(f);
    if (i >= m) sse += (y[i] - f) ** 2;
    const nl = a * (y[i] - s) + (1 - a) * (level + phi * trend);
    trend = b * (nl - level) + (1 - b) * phi * trend;
    season[i % m] = g * (y[i] - nl) + (1 - g) * s;
    level = nl;
  }
  return { level, trend, season, sse, fitted, n: y.length };
}

function holtFit(y: number[], a: number, b: number, phi: number) {
  let level = y[0],
    trend = y.length > 1 ? y[1] - y[0] : 0,
    sse = 0;
  const fitted = [y[0]];
  for (let i = 1; i < y.length; i++) {
    const f = level + phi * trend;
    fitted.push(f);
    const e = y[i] - f;
    sse += e * e;
    const nl = f + a * e;
    trend = b * (nl - level) + (1 - b) * phi * trend;
    level = nl;
  }
  return { level, trend, sse, fitted };
}

/* -------- regression helpers -------- */

function polyFit(x: number[], y: number[], deg: number) {
  // Normal equations, small degree only.
  const m = deg + 1;
  const A = Array.from({ length: m }, () => new Array(m).fill(0));
  const B = new Array(m).fill(0);
  for (let i = 0; i < x.length; i++) {
    const pw = [1];
    for (let k = 1; k < 2 * m; k++) pw.push(pw[k - 1] * x[i]);
    for (let r = 0; r < m; r++) {
      B[r] += y[i] * pw[r];
      for (let c = 0; c < m; c++) A[r][c] += pw[r + c];
    }
  }
  return solve(A, B);
}

function solve(A: number[][], B: number[]): number[] {
  const n = B.length;
  const M = A.map((row, i) => [...row, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

/* -------- seeded random for reproducible simulations -------- */

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}
function gauss(r: () => number) {
  const u = Math.max(r(), 1e-9),
    v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const logRet = (y: number[]) => {
  const r: number[] = [];
  for (let i = 1; i < y.length; i++) if (y[i] > 0 && y[i - 1] > 0) r.push(Math.log(y[i] / y[i - 1]));
  return r;
};

/* -------- models -------- */

export const MODELS: ModelDef[] = [
  {
    id: "naive",
    name: "Naive (last price)",
    family: "baseline",
    about: "Tomorrow equals today. The benchmark every other model must beat; prices close to a random walk are hard to beat.",
    params: [],
    run: (y, h) => band(new Array(h).fill(y[y.length - 1]), diffStd(y)),
  },
  {
    id: "drift",
    name: "Random walk with drift",
    family: "baseline",
    about: "Extends the average daily change of the training window in a straight line.",
    params: [{ key: "window", label: "Look-back sessions", min: 20, max: 500, step: 10, default: 120 }],
    run: (y, h, p) => {
      const w = y.slice(-Math.min(p.window ?? 120, y.length));
      const d = w.length > 1 ? (w[w.length - 1] - w[0]) / (w.length - 1) : 0;
      return band(Array.from({ length: h }, (_, k) => y[y.length - 1] + d * (k + 1)), diffStd(w));
    },
  },
  {
    id: "sma",
    name: "Moving average",
    family: "baseline",
    about: "Projects the average of the last N closes. Smooths noise but lags turning points.",
    params: [{ key: "window", label: "Average of last N", min: 3, max: 200, step: 1, default: 20 }],
    run: (y, h, p) => {
      const w = y.slice(-Math.min(p.window ?? 20, y.length));
      const m = w.reduce((a, b) => a + b, 0) / w.length;
      return band(new Array(h).fill(m), stdev(w), () => 1);
    },
  },
  {
    id: "ses",
    name: "Simple exponential smoothing",
    family: "smoothing",
    about:
      "Weights recent prices more heavily to estimate today's underlying price level, with the smoothing factor fitted to the history. It has no trend or pattern, so its forecast is a flat line at that level by design: it means “the best guess for every future day is the smoothed current price”. The dashed fit on the chart shows it tracking the past. For a forecast that slopes or wiggles, use Theta, Holt or Holt-Winters.",
    params: [],
    run: (y, h) => {
      let best = { a: 0.5, sse: Infinity, level: y[y.length - 1], fitted: [] as number[] };
      for (let a = 0.05; a <= 1.0001; a += 0.05) {
        const f = sesFit(y, a);
        if (f.sse < best.sse) best = { a, sse: f.sse, level: f.level, fitted: f.fitted };
      }
      return { ...band(new Array(h).fill(best.level), Math.sqrt(best.sse / Math.max(1, y.length - 1))), fitted: best.fitted };
    },
  },
  {
    id: "theta",
    name: "Theta method",
    family: "smoothing",
    about:
      "Exponential smoothing plus half of the long-run trend (the method that won the M3 forecasting competition). Smoothing captures the current level; the trend line gives the direction.",
    params: [{ key: "window", label: "Trend from last N sessions", min: 30, max: 750, step: 10, default: 250 }],
    run: (y, h, p) => {
      const w = y.slice(-Math.min(p.window ?? 250, y.length));
      let best = { a: 0.5, sse: Infinity, level: w[w.length - 1], fitted: [] as number[] };
      for (let a = 0.05; a <= 1.0001; a += 0.05) {
        const f = sesFit(w, a);
        if (f.sse < best.sse) best = { a, sse: f.sse, level: f.level, fitted: f.fitted };
      }
      const { slope } = linearTrend(w);
      const vals = Array.from({ length: h }, (_, k) => Math.max(0, best.level + (slope / 2) * (k + 1 / best.a)));
      const pad = new Array(y.length - w.length).fill(NaN);
      return { ...band(vals, Math.sqrt(best.sse / Math.max(1, w.length - 1))), fitted: [...pad, ...best.fitted] };
    },
  },
  {
    id: "holt",
    name: "Holt's trend (damped)",
    family: "smoothing",
    about: "Smoothing with a trend that fades over time. Good for stocks that drift steadily up or down.",
    params: [{ key: "phi", label: "Trend damping (0.8 to 1)", min: 0.8, max: 1, step: 0.01, default: 0.95 }],
    run: (y, h, p) => {
      const phi = p.phi ?? 0.95;
      let best = { a: 0.5, b: 0.1, sse: Infinity, level: y[y.length - 1], trend: 0, fitted: [] as number[] };
      for (let a = 0.1; a <= 1.0001; a += 0.1)
        for (let b = 0.02; b <= 0.5; b += 0.06) {
          const f = holtFit(y, a, b, phi);
          if (f.sse < best.sse) best = { a, b, ...f };
        }
      const vals: number[] = [];
      let damp = 0;
      for (let k = 1; k <= h; k++) {
        damp += phi ** k;
        vals.push(Math.max(0, best.level + damp * best.trend));
      }
      return { ...band(vals, Math.sqrt(best.sse / Math.max(1, y.length - 1))), fitted: best.fitted };
    },
  },
  {
    id: "hw",
    name: "Holt-Winters (weekly)",
    family: "smoothing",
    about:
      "Smoothing with a fading trend and a repeating weekly pattern (DSE trades five days a week), so the forecast can rise and dip on particular weekdays. Fitted automatically; works best with a year or more of history.",
    params: [
      { key: "phi", label: "Trend damping (0.8 to 1)", min: 0.8, max: 1, step: 0.01, default: 0.95 },
      { key: "window", label: "Fit on last N sessions", min: 60, max: 750, step: 10, default: 250 },
    ],
    run: (y, h, p) => {
      const m = 5;
      const w = y.slice(-Math.min(p.window ?? 250, y.length));
      if (w.length < m * 4) return MODELS.find((x) => x.id === "holt")!.run(y, h, { phi: p.phi ?? 0.95 });
      const phi = p.phi ?? 0.95;
      let best: ReturnType<typeof hwFit> | null = null;
      for (const a of [0.1, 0.3, 0.5, 0.7, 0.9])
        for (const b of [0.01, 0.05, 0.15])
          for (const g of [0.05, 0.15, 0.3]) {
            const f = hwFit(w, a, b, g, phi, m);
            if (!best || f.sse < best.sse) best = f;
          }
      const f = best!;
      const vals: number[] = [];
      let damp = 0;
      for (let k = 1; k <= h; k++) {
        damp += phi ** k;
        vals.push(Math.max(0, f.level + damp * f.trend + f.season[(f.n + k - 1) % m]));
      }
      const pad = new Array(y.length - w.length).fill(NaN);
      return { ...band(vals, Math.sqrt(f.sse / Math.max(1, w.length - m))), fitted: [...pad, ...f.fitted] };
    },
  },
  {
    id: "linreg",
    name: "Linear regression",
    family: "regression",
    about: "Fits a straight trend line to the last N sessions and extends it.",
    params: [{ key: "window", label: "Fit on last N sessions", min: 10, max: 500, step: 5, default: 60 }],
    run: (y, h, p) => {
      const w = y.slice(-Math.min(p.window ?? 60, y.length));
      const { slope, intercept } = linearTrend(w);
      const res = w.map((v, i) => v - (intercept + slope * i));
      return band(
        Array.from({ length: h }, (_, k) => Math.max(0, intercept + slope * (w.length - 1 + k + 1))),
        stdev(res),
        (k) => Math.sqrt(1 + k / w.length)
      );
    },
  },
  {
    id: "poly",
    name: "Polynomial regression",
    family: "regression",
    about: "Fits a curve (degree 2 or 3) to catch a bend in the trend. Can overshoot far ahead; keep horizons short.",
    params: [
      { key: "window", label: "Fit on last N sessions", min: 20, max: 500, step: 5, default: 90 },
      { key: "degree", label: "Degree", min: 2, max: 3, step: 1, default: 2 },
    ],
    run: (y, h, p) => {
      const w = y.slice(-Math.min(p.window ?? 90, y.length));
      const n = w.length;
      const x = w.map((_, i) => i / n);
      const c = polyFit(x, w, Math.round(p.degree ?? 2));
      const f = (t: number) => c.reduce((a, ci, i) => a + ci * t ** i, 0);
      const res = w.map((v, i) => v - f(x[i]));
      return band(Array.from({ length: h }, (_, k) => Math.max(0, f((n - 1 + k + 1) / n))), stdev(res), (k) => Math.sqrt(1 + k / 5));
    },
  },
  {
    id: "logtrend",
    name: "Exponential growth trend",
    family: "regression",
    about: "Regression on the logarithm of price, so it models a steady percentage growth rate rather than a fixed Taka amount.",
    params: [{ key: "window", label: "Fit on last N sessions", min: 20, max: 750, step: 10, default: 120 }],
    run: (y, h, p) => {
      const w = y.slice(-Math.min(p.window ?? 120, y.length)).map((v) => Math.log(Math.max(v, 0.01)));
      const { slope, intercept } = linearTrend(w);
      const sd = stdev(w.map((v, i) => v - (intercept + slope * i)));
      const vals = Array.from({ length: h }, (_, k) => intercept + slope * (w.length + k));
      return {
        values: vals.map(Math.exp),
        lo: vals.map((v) => Math.exp(v - Z95 * sd)),
        hi: vals.map((v) => Math.exp(v + Z95 * sd)),
      };
    },
  },
  {
    id: "ar",
    name: "ARIMA(p,1,0)",
    family: "time series",
    about: "Autoregression on daily returns: tomorrow's return is predicted from the last p returns (momentum or mean reversion).",
    params: [
      { key: "p", label: "Lags (p)", min: 1, max: 10, step: 1, default: 3 },
      { key: "window", label: "Fit on last N sessions", min: 60, max: 1000, step: 10, default: 250 },
    ],
    run: (y, h, prm) => {
      const p = Math.round(prm.p ?? 3);
      const r = logRet(y.slice(-Math.min(prm.window ?? 250, y.length)));
      if (r.length < p + 10) return MODELS[0].run(y, h, {});
      const X: number[][] = [],
        Y: number[] = [];
      for (let i = p; i < r.length; i++) {
        X.push([1, ...r.slice(i - p, i).reverse()]);
        Y.push(r[i]);
      }
      const m = p + 1;
      const A = Array.from({ length: m }, () => new Array(m).fill(0));
      const B = new Array(m).fill(0);
      X.forEach((row, i) => {
        for (let a = 0; a < m; a++) {
          B[a] += row[a] * Y[i];
          for (let b = 0; b < m; b++) A[a][b] += row[a] * row[b];
        }
      });
      for (let a = 1; a < m; a++) A[a][a] += 1e-4; // small ridge for stability
      const coef = solve(A, B);
      const resid = X.map((row, i) => Y[i] - row.reduce((s, v, j) => s + v * coef[j], 0));
      const sd = stdev(resid);
      const hist = [...r];
      let price = y[y.length - 1];
      const vals: number[] = [],
        lo: number[] = [],
        hi: number[] = [];
      let cum = 0;
      for (let k = 1; k <= h; k++) {
        const lags = hist.slice(-p).reverse();
        const next = coef[0] + lags.reduce((s, v, j) => s + v * coef[j + 1], 0);
        hist.push(next);
        cum += next;
        price = y[y.length - 1] * Math.exp(cum);
        vals.push(price);
        lo.push(y[y.length - 1] * Math.exp(cum - Z95 * sd * Math.sqrt(k)));
        hi.push(y[y.length - 1] * Math.exp(cum + Z95 * sd * Math.sqrt(k)));
      }
      return { values: vals, lo, hi };
    },
  },
  {
    id: "gbm",
    name: "Monte Carlo (GBM)",
    family: "simulation",
    about: "Simulates 1,000 possible price paths from the stock's historical return and volatility. Shows the median path and the range 95% of paths stay within.",
    params: [
      { key: "window", label: "Estimate from last N sessions", min: 30, max: 1000, step: 10, default: 250 },
      { key: "paths", label: "Simulated paths", min: 200, max: 3000, step: 100, default: 1000 },
    ],
    run: (y, h, p) => {
      const r = logRet(y.slice(-Math.min(p.window ?? 250, y.length)));
      const mu = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0;
      const sd = stdev(r);
      const N = Math.round(p.paths ?? 1000);
      const rand = rng(Math.round(y[y.length - 1] * 1000) + y.length);
      const sims: number[][] = Array.from({ length: h }, () => []);
      for (let s = 0; s < N; s++) {
        let lp = Math.log(y[y.length - 1]);
        for (let k = 0; k < h; k++) {
          lp += mu - (sd * sd) / 2 + sd * gauss(rand);
          sims[k].push(Math.exp(lp));
        }
      }
      const q = (a: number[], t: number) => {
        const s = [...a].sort((x, z) => x - z);
        return s[Math.min(s.length - 1, Math.floor(t * s.length))];
      };
      return { values: sims.map((a) => q(a, 0.5)), lo: sims.map((a) => q(a, 0.025)), hi: sims.map((a) => q(a, 0.975)) };
    },
  },
  {
    id: "analog",
    name: "Pattern match (k nearest)",
    family: "pattern",
    about: "Finds the k past stretches whose shape most resembles the last N sessions and averages what happened next. A simple machine-learning approach.",
    params: [
      { key: "window", label: "Pattern length", min: 5, max: 60, step: 1, default: 15 },
      { key: "k", label: "Matches to average", min: 1, max: 20, step: 1, default: 7 },
    ],
    run: (y, h, p) => {
      const L = Math.round(p.window ?? 15),
        K = Math.round(p.k ?? 7);
      if (y.length < L + h + 20) return MODELS[0].run(y, h, {});
      const norm = (a: number[]) => a.map((v) => v / a[a.length - 1] - 1);
      const target = norm(y.slice(-L));
      const cands: { d: number; path: number[] }[] = [];
      for (let s = 0; s + L + h <= y.length - L; s++) {
        const win = y.slice(s, s + L);
        const nw = norm(win);
        let d = 0;
        for (let i = 0; i < L; i++) d += (nw[i] - target[i]) ** 2;
        const base = win[L - 1];
        cands.push({ d, path: y.slice(s + L, s + L + h).map((v) => v / base) });
      }
      cands.sort((a, b) => a.d - b.d);
      const top = cands.slice(0, K);
      const last = y[y.length - 1];
      const vals: number[] = [],
        lo: number[] = [],
        hi: number[] = [];
      for (let k = 0; k < h; k++) {
        const xs = top.map((c) => c.path[k] * last);
        const m = xs.reduce((a, b) => a + b, 0) / xs.length;
        const sd = stdev(xs);
        vals.push(m);
        lo.push(Math.max(0, m - Z95 * sd));
        hi.push(m + Z95 * sd);
      }
      return { values: vals, lo, hi };
    },
  },
  {
    id: "ensemble",
    name: "Ensemble average",
    family: "combined",
    about: "The average of Holt, Theta, linear regression, ARIMA and drift. Combining models often beats any single one.",
    params: [],
    run: (y, h) => {
      const ids = ["holt", "theta", "linreg", "ar", "drift"];
      const outs = ids.map((id) => {
        const m = MODELS.find((x) => x.id === id)!;
        return m.run(y, h, defaults(m));
      });
      const avg = (k: "values" | "lo" | "hi") => Array.from({ length: h }, (_, i) => outs.reduce((a, o) => a + o[k][i], 0) / outs.length);
      return { values: avg("values"), lo: avg("lo"), hi: avg("hi") };
    },
  },
];

export function defaults(m: ModelDef) {
  return Object.fromEntries(m.params.map((p) => [p.key, p.default]));
}

export function runModel(id: string, y: number[], h: number, params?: Record<string, number>): ForecastOut {
  const m = MODELS.find((x) => x.id === id) ?? MODELS[0];
  const clean = y.filter((v) => Number.isFinite(v) && v > 0);
  if (clean.length < 3) return { values: new Array(h).fill(clean[clean.length - 1] ?? 0), lo: new Array(h).fill(0), hi: new Array(h).fill(0) };
  return m.run(clean, h, { ...defaults(m), ...(params || {}) });
}

export interface Metrics {
  mae: number;
  rmse: number;
  mape: number;
  direction: number; // share of origins where the predicted direction was right (0-1)
  coverage: number; // share of actual prices inside the 95% band
  n: number;
}

export function score(actual: number[], f: ForecastOut, base: number): Metrics {
  const n = Math.min(actual.length, f.values.length);
  let ae = 0,
    se = 0,
    pe = 0,
    inside = 0;
  for (let i = 0; i < n; i++) {
    const e = actual[i] - f.values[i];
    ae += Math.abs(e);
    se += e * e;
    pe += Math.abs(e) / Math.max(actual[i], 1e-9);
    if (actual[i] >= f.lo[i] && actual[i] <= f.hi[i]) inside++;
  }
  const dirOk = n ? Math.sign(actual[n - 1] - base) === Math.sign(f.values[n - 1] - base) : false;
  return { mae: ae / (n || 1), rmse: Math.sqrt(se / (n || 1)), mape: (pe / (n || 1)) * 100, direction: dirOk ? 1 : 0, coverage: n ? inside / n : 0, n };
}

/** Walk-forward evaluation: forecast from several past dates and average the errors. */
export function rollingBacktest(y: number[], id: string, h: number, origins = 8, params?: Record<string, number>, minTrain = 60): Metrics | null {
  const clean = y.filter((v) => v > 0);
  const last = clean.length - h;
  if (last < minTrain + 1) return null;
  const step = Math.max(1, Math.floor((last - minTrain) / origins));
  const all: Metrics[] = [];
  for (let c = last; c >= minTrain && all.length < origins; c -= step) {
    const f = runModel(id, clean.slice(0, c), h, params);
    all.push(score(clean.slice(c, c + h), f, clean[c - 1]));
  }
  if (!all.length) return null;
  const avg = (k: keyof Metrics) => all.reduce((a, m) => a + (m[k] as number), 0) / all.length;
  return { mae: avg("mae"), rmse: avg("rmse"), mape: avg("mape"), direction: avg("direction"), coverage: avg("coverage"), n: all.length };
}

/** Next `h` DSE trading dates after `from` (Sunday to Thursday; public holidays are not known in advance). */
export function futureDates(from: string, h: number, tradingDays = [0, 1, 2, 3, 4]) {
  const out: string[] = [];
  const d = new Date(from + "T00:00:00Z");
  while (out.length < h) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (tradingDays.includes(d.getUTCDay())) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
