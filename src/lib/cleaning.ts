/**
 * Cleaning job for the caretaker / cleaner (server only).
 *
 * On the departure day (from a set hour, German time) one email per departing
 * Quartier goes to the addresses in Einstellungen: which Quartier, the departure
 * and the next arrival there. The "Erledigt melden" button opens a public page
 * (signed link, no login) where one tap marks the cleaning as done. The page
 * needs the tap on purpose: mail scanners open links on their own.
 */
import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { addDays, formatDate, formatDateTime, todayIso } from "./dates";
import { appUrl, guestMailHtml, sendMail } from "./mail";
import { addEvent, getBooking, getSetting, listApartments, setSetting } from "./repo";

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(e);

// --- Settings --------------------------------------------------------------------------------
export type CleaningSettings = { enabled: boolean; recipients: string[]; fromHour: number };
export function getCleaningSettings(): CleaningSettings {
  return {
    enabled: getSetting("cleaning_enabled", "0") === "1",
    recipients: parseRecipients(getSetting("cleaning_recipients", "")),
    fromHour: Math.min(20, Math.max(5, Number(getSetting("cleaning_from_hour", "8")) || 8)),
  };
}
export function saveCleaningSettings(x: CleaningSettings) {
  setSetting("cleaning_enabled", x.enabled ? "1" : "0");
  setSetting("cleaning_recipients", x.recipients.join(", "));
  setSetting("cleaning_from_hour", String(x.fromHour));
}
export const parseRecipients = (raw: string) => raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
export const invalidRecipients = (list: string[]) => list.filter((e) => !validEmail(e));

// --- Signed "done" links ---------------------------------------------------------------------
function secret(): string {
  let v = getSetting("cleaning_secret", "");
  if (!v) {
    v = randomBytes(32).toString("hex");
    setSetting("cleaning_secret", v);
  }
  return v;
}
const sign = (bookingId: number) => createHmac("sha256", secret()).update(`cleaning:${bookingId}`).digest("base64url").slice(0, 32);
export const doneUrl = (bookingId: number) => `${appUrl()}/erledigt?b=${bookingId}&t=${sign(bookingId)}`;
export function verifyDone(b: string, t: string): number | null {
  const id = Math.trunc(Number(b));
  if (!id || !t) return null;
  const x = Buffer.from(sign(id)), y = Buffer.from(String(t));
  return x.length === y.length && timingSafeEqual(x, y) ? id : null;
}

// --- The job ---------------------------------------------------------------------------------
/** Next confirmed or reserved arrival in the Quartier from the departure day on. */
function nextArrival(apartmentId: number, from: string): string | null {
  const r = db()
    .prepare("SELECT arrival FROM bookings WHERE apartment_id = ? AND status IN ('option','confirmed') AND arrival >= ? ORDER BY arrival LIMIT 1")
    .get(apartmentId, from) as { arrival: string } | undefined;
  return r?.arrival ?? null;
}

export function cleaningMail(bookingId: number) {
  const b = getBooking(bookingId);
  if (!b || !b.apartmentId) return null;
  const apt = listApartments().find((a) => a.id === b.apartmentId)?.name ?? "Quartier";
  const next = nextArrival(b.apartmentId, b.departure);
  const today = todayIso();
  const when = b.departure === today ? `heute, ${formatDate(b.departure)}` : formatDate(b.departure);
  const nextLine = next ? `Nächste Anreise: ${next === b.departure ? `am selben Tag (${formatDate(next)})` : formatDate(next)}` : "Nächste Anreise: noch keine Buchung";
  const subject = `Reinigung ${apt} – Abreise ${when}`;
  const text = `Hallo,

${apt} wird frei. Bitte reinigen.

Abreise: ${when}
${nextLine}

Wenn alles erledigt ist, bitte auf den Button „Erledigt melden“ tippen.

Danke!
Quartier Nagold`;
  const url = doneUrl(b.id);
  return {
    subject,
    text: `${text}\n\nErledigt melden: ${url}`,
    html: guestMailHtml(text, { heading: `${apt} reinigen`, cta: { label: "Erledigt melden", url } }),
  };
}

/** Sends the job for one booking (also used by the button on the booking page). */
export async function sendCleaningJob(bookingId: number, recipients: string[]): Promise<void> {
  const mail = cleaningMail(bookingId);
  if (!mail) throw new Error("Für diese Buchung ist kein Quartier zugeteilt.");
  if (!recipients.length) throw new Error("Es ist keine E-Mail-Adresse für Hausmeister/Reinigung hinterlegt.");
  await sendMail({ to: recipients.join(", "), subject: mail.subject, text: mail.text, html: mail.html, logo: true });
  db().prepare("UPDATE bookings SET cleaning_notified_at = ? WHERE id = ?").run(new Date().toISOString(), bookingId);
  addEvent(bookingId, `Reinigungsauftrag an ${recipients.join(", ")} gesendet`);
}

export function markCleaningDone(bookingId: number): { apartment: string; already: string | null } | null {
  const b = getBooking(bookingId);
  if (!b) return null;
  const apartment = listApartments().find((a) => a.id === b.apartmentId)?.name ?? "Quartier";
  if (b.cleaningDoneAt) return { apartment, already: formatDateTime(b.cleaningDoneAt) };
  db().prepare("UPDATE bookings SET cleaning_done_at = ? WHERE id = ?").run(new Date().toISOString(), bookingId);
  addEvent(bookingId, `Reinigung von ${apartment} als erledigt gemeldet`);
  return { apartment, already: null };
}

const berlinHour = () => Number(new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "numeric", hourCycle: "h23" }).format(new Date()));

let running = false;

/** Departures of today (and yesterday, if the server was down) that have no job yet. */
export async function sendDueCleaningJobs(): Promise<number> {
  const cfg = getCleaningSettings();
  if (running || !cfg.enabled || !cfg.recipients.length || berlinHour() < cfg.fromHour) return 0;
  running = true;
  let sent = 0;
  try {
    const today = todayIso();
    const due = db()
      .prepare(
        `SELECT id FROM bookings WHERE status = 'confirmed' AND apartment_id IS NOT NULL AND cleaning_notified_at IS NULL
           AND departure <= ? AND departure >= ? ORDER BY departure, apartment_id`,
      )
      .all(today, addDays(today, -1)) as { id: number }[];
    for (const { id } of due) {
      try {
        await sendCleaningJob(id, cfg.recipients);
        sent++;
      } catch (err) {
        console.error(`[reinigung] Auftrag für Buchung ${id} fehlgeschlagen:`, err);
      }
      await new Promise((res) => setTimeout(res, 2500));
    }
  } finally {
    running = false;
  }
  return sent;
}
