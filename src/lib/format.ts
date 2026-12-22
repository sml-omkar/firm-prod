// One date format everywhere: 21-Dec-2026 (IST).
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function istParts(d: Date) {
  const ist = new Date(d.getTime() + 330 * 60000);
  return { y: ist.getUTCFullYear(), m: ist.getUTCMonth(), d: ist.getUTCDate(), h: ist.getUTCHours(), mi: ist.getUTCMinutes() };
}
export function fmtDate(v?: string | Date | null): string {
  if (!v) return "—";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split("-").map(Number);
    return `${String(d).padStart(2, "0")}-${MONTHS[m - 1]}-${y}`;
  }
  const p = istParts(new Date(v));
  return `${String(p.d).padStart(2, "0")}-${MONTHS[p.m]}-${p.y}`;
}
export function fmtDateTime(v?: string | Date | null): string {
  if (!v) return "—";
  const p = istParts(new Date(v));
  return `${fmtDate(new Date(v))} ${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")} IST`;
}
/** Today's date in IST as YYYY-MM-DD. */
export function todayIST(): string {
  const p = istParts(new Date());
  return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}
export function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso + "T00:00:00Z") - Date.parse(fromIso + "T00:00:00Z")) / 86400000);
}
export function inr(n?: number | string | null): string {
  if (n === null || n === undefined || n === "") return "—";
  const v = Math.round(Number(n));
  return "₹" + v.toLocaleString("en-IN");
}
export function pct(n?: number | string | null, digits = 1): string {
  if (n === null || n === undefined || n === "") return "—";
  return Number(n).toFixed(digits) + "%";
}
export function signedPct(n: number): string {
  return (n >= 0 ? "+" : "") + n.toFixed(1) + "%";
}

/** Money text for a quote: "₹ 1.2 Cr", or "USD 250,000 (₹ 2.3 Cr)" for a foreign-currency quote. */
export function quoteMoney(q: { value: string | number; currency?: string | null; amount?: string | number | null }): string {
  if (!q.currency || q.currency === "INR" || q.amount === null || q.amount === undefined) return inr(q.value);
  return `${q.currency} ${Number(q.amount).toLocaleString("en-IN")} (${inr(q.value)})`;
}

