// Number formatting in the Bangladeshi style: lakh/crore grouping (1,00,000) and short forms like 12.4 Cr.

const inr = (min: number, max: number) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: min, maximumFractionDigits: max });
const f0 = inr(0, 0),
  f2 = inr(2, 2),
  f1 = inr(1, 1);

export function n0(v: number | null | undefined) {
  return v == null || !Number.isFinite(v) ? "—" : f0.format(v);
}
export function n2(v: number | null | undefined) {
  return v == null || !Number.isFinite(v) ? "—" : f2.format(v);
}
export function n1(v: number | null | undefined) {
  return v == null || !Number.isFinite(v) ? "—" : f1.format(v);
}
export function tk(v: number | null | undefined, digits = 2) {
  if (v == null || !Number.isFinite(v)) return "—";
  const s = (digits === 0 ? f0 : f2).format(Math.abs(v));
  return `${v < 0 ? "−" : ""}৳${s}`;
}
export function pct(v: number | null | undefined, digits = 2, sign = true) {
  if (v == null || !Number.isFinite(v)) return "—";
  const s = Math.abs(v).toFixed(digits);
  return `${v > 0 && sign ? "+" : v < 0 ? "−" : ""}${s}%`;
}
export function signed(v: number | null | undefined, digits = 2) {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${inr(digits, digits).format(Math.abs(v))}`;
}
/** Taka amount in short form: 3.25 Cr, 48.1 Lac, 12.3 K. */
export function short(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v),
    s = v < 0 ? "−" : "";
  if (a >= 1e7) return `${s}${a >= 1e9 ? f0.format(a / 1e7) : (a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(2)} Lac`;
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(1)} K`;
  return `${s}${a.toFixed(0)}`;
}
/** Value given in million Taka -> short Taka string. */
export function mn(v: number | null | undefined) {
  return v == null ? "—" : short(v * 1e6);
}
export function tone(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 1e-9) return "flat";
  return v > 0 ? "up" : "down";
}
export function date(d: string | null | undefined, withYear = true) {
  if (!d) return "—";
  const x = new Date(d.length === 10 ? d + "T00:00:00" : d);
  if (isNaN(+x)) return d;
  return x.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
}
export function dateTime(d: string | null | undefined) {
  if (!d) return "—";
  const x = new Date(d);
  return x.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });
}
export function ago(d: string | null | undefined) {
  if (!d) return "never";
  const s = (Date.now() - Date.parse(d)) / 1000;
  if (s < 60) return `${Math.max(1, Math.round(s))}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
