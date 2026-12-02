/**
 * Automatic review request after checkout (server only).
 *
 * The day after departure (from 10:00 German time) every confirmed booking gets
 * one email asking for a Google review. In Germany a feedback request counts as
 * advertising, so it follows the same rules as the promotional emails: only
 * addresses that have not unsubscribed, with an unsubscribe link in every email.
 *
 * Only departures of the last 7 days are considered, so switching the feature on
 * does not mail every former guest, and a few days of downtime are caught up.
 * Off until switched on in Einstellungen.
 */
import "server-only";
import { db } from "./db";
import { addDays, todayIso } from "./dates";
import { campaignMail, isOptedOut } from "./campaigns";
import { sendMail } from "./mail";
import { addEvent, getSetting, googleReviewUrl, setSetting } from "./repo";
import { greeting } from "./types";

export const DEFAULT_REVIEW_SUBJECT = "Danke für Ihren Aufenthalt im Quartier Nagold";
export const DEFAULT_REVIEW_TEXT = `{anrede},

vielen Dank, dass Sie bei uns im Quartier Nagold gewohnt haben. Wir hoffen, Sie hatten einen angenehmen Aufenthalt.

Wir würden uns sehr freuen, wenn Sie uns kurz auf Google bewerten. Das dauert nur eine Minute und hilft uns sehr.

Freundliche Grüße
Quartier Nagold`;

const LOOKBACK_DAYS = 7;
const SEND_FROM_HOUR = 10;

export type ReviewSettings = { enabled: boolean; subject: string; text: string };
export function getReviewSettings(): ReviewSettings {
  return {
    enabled: getSetting("review_mail_enabled", "0") === "1",
    subject: getSetting("review_mail_subject", DEFAULT_REVIEW_SUBJECT),
    text: getSetting("review_mail_text", DEFAULT_REVIEW_TEXT),
  };
}
export function saveReviewSettings(x: ReviewSettings) {
  setSetting("review_mail_enabled", x.enabled ? "1" : "0");
  setSetting("review_mail_subject", x.subject);
  setSetting("review_mail_text", x.text);
}

const berlinHour = () => Number(new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "numeric", hourCycle: "h23" }).format(new Date()));

type Due = { id: number; email: string; salutation: string; first_name: string; last_name: string; company: string };

/** Bookings whose guests should get the review request now. */
export function dueReviewRequests(): Due[] {
  const today = todayIso();
  return db()
    .prepare(
      `SELECT id, email, salutation, first_name, last_name, company FROM bookings
       WHERE status = 'confirmed' AND review_sent_at IS NULL AND email LIKE '%@%'
         AND departure < ? AND departure >= ?
       ORDER BY departure`,
    )
    .all(today, addDays(today, -LOOKBACK_DAYS)) as Due[];
}

let running = false;

/** Sends what is due. Safe to call often; does nothing while switched off or before 10:00. */
export async function sendDueReviewRequests(): Promise<number> {
  const cfg = getReviewSettings();
  if (running || !cfg.enabled || !googleReviewUrl() || berlinHour() < SEND_FROM_HOUR) return 0;
  running = true;
  let sent = 0;
  try {
    for (const b of dueReviewRequests()) {
      const mark = (text: string) => {
        db().prepare("UPDATE bookings SET review_sent_at = ? WHERE id = ?").run(new Date().toISOString(), b.id);
        addEvent(b.id, text);
      };
      if (isOptedOut(b.email)) {
        mark("Bewertungsanfrage nicht gesendet (Gast hat Werbemails abbestellt)");
        continue;
      }
      const name = `${b.first_name} ${b.last_name}`.trim();
      try {
        const hello = greeting({ salutation: b.salutation, firstName: b.first_name, lastName: b.last_name });
        await sendMail(campaignMail(cfg.subject, cfg.text, { email: b.email.trim(), firstName: b.first_name, name, greeting: hello }));
        mark(`Bewertungsanfrage an ${b.email.trim()} gesendet`);
        sent++;
      } catch (err) {
        // Not marked: tried again on the next run (until the departure is older than 7 days).
        console.error(`[bewertung] Versand an Buchung ${b.id} fehlgeschlagen:`, err);
      }
      await new Promise((res) => setTimeout(res, 2500));
    }
  } finally {
    running = false;
  }
  return sent;
}
