/**
 * Date helpers. All dates are plain "YYYY-MM-DD" strings (no time zone), so they
 * compare correctly as strings. A stay occupies [arrival, departure): the
 * departure day is free again for the next arrival.
 */
const pad = (n: number) => String(n).padStart(2, "0");
const DAY = 86_400_000;

export const isIsoDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const toTs = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromTs = (ts: number) => {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** Today in Germany, independent of the server's time zone. */
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
}

export const addDays = (iso: string, days: number) => fromTs(toTs(iso) + days * DAY);
export const nightsBetween = (a: string, b: string) => (isIsoDate(a) && isIsoDate(b) ? Math.round((toTs(b) - toTs(a)) / DAY) : 0);
export const weekday = (iso: string) => (new Date(toTs(iso)).getUTCDay() + 6) % 7; // 0 = Monday

/** Half-open ranges [a1, a2) and [b1, b2) overlap. */
export const overlaps = (a1: string, a2: string, b1: string, b2: string) => a1 < b2 && b1 < a2;

// --- Months ("YYYY-MM") -------------------------------------------------------
export const monthOf = (iso: string) => iso.slice(0, 7);
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const firstOfMonth = (month: string) => `${month}-01`;
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export const daysInMonth = (month: string) => nightsBetween(firstOfMonth(month), firstOfMonth(addMonths(month, 1)));
export function monthDays(month: string): string[] {
  const first = firstOfMonth(month);
  return Array.from({ length: daysInMonth(month) }, (_, i) => addDays(first, i));
}

// --- Formatting (German) ------------------------------------------------------
export function formatDate(iso: string | null | undefined): string {
  if (!iso || !isIsoDate(iso.slice(0, 10))) return iso ?? "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}
export const formatDateShort = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export const WEEKDAYS_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
export function formatDateTime(isoTs: string): string {
  const d = new Date(isoTs);
  if (isNaN(d.getTime())) return isoTs;
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" }).format(d);
}
export const nightsLabel = (n: number) => `${n} ${n === 1 ? "Nacht" : "Nächte"}`;
