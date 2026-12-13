/**
 * Promotional emails to former guests (server only).
 *
 * Legal frame (Germany, § 7 Abs. 3 UWG): emails to existing customers without
 * explicit consent are only allowed for own, similar offers, if the customer has
 * not objected, and every email offers a simple way to unsubscribe. So:
 * - every email carries a personal unsubscribe link (+ List-Unsubscribe header),
 * - unsubscribed addresses are never mailed again,
 * - sending runs in the background, one email after another (SMTP limits).
 */
import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db, transaction } from "./db";
import { todayIso } from "./dates";
import { appUrl, esc, guestMailHtml, reviewText, sendMail, type MailCta } from "./mail";
import { getSetting, googleReviewUrl, setSetting, withSignature } from "./repo";
import { getIssuer } from "./invoices";
import { listContacts } from "./contacts";
import { greeting } from "./types";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => Number(v ?? 0);

// --- Unsubscribe links ------------------------------------------------------------------
function secret(): string {
  let v = getSetting("unsubscribe_secret", "");
  if (!v) {
    v = randomBytes(32).toString("hex");
    setSetting("unsubscribe_secret", v);
  }
  return v;
}
const sign = (email: string) => createHmac("sha256", secret()).update(email.trim().toLowerCase()).digest("base64url").slice(0, 32);

export function unsubscribeToken(email: string) {
  return { e: Buffer.from(email.trim().toLowerCase()).toString("base64url"), t: sign(email) };
}
/** Returns the email if the link is genuine. */
export function verifyUnsubscribe(e: string, t: string): string | null {
  const email = Buffer.from(String(e || ""), "base64url").toString("utf8");
  if (!email.includes("@") || !t) return null;
  const a = Buffer.from(sign(email)), b = Buffer.from(String(t));
  return a.length === b.length && timingSafeEqual(a, b) ? email : null;
}
export function unsubscribeUrl(email: string, api = false) {
  const { e, t } = unsubscribeToken(email);
  return `${appUrl()}${api ? "/api/abmelden" : "/abmelden"}?e=${e}&t=${t}`;
}

// --- Opt-outs ------------------------------------------------------------------------------
export const isOptedOut = (email: string) => !!db().prepare("SELECT 1 FROM email_optouts WHERE email = ?").get(email.trim());
export const addOptOut = (email: string, source: string) =>
  db().prepare("INSERT INTO email_optouts (email, at, source) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING").run(email.trim().toLowerCase(), new Date().toISOString(), source);
export const removeOptOut = (email: string) => db().prepare("DELETE FROM email_optouts WHERE email = ?").run(email.trim());
export const listOptOuts = () =>
  (db().prepare("SELECT * FROM email_optouts ORDER BY at DESC").all() as Row[]).map((r) => ({ email: s(r.email), at: s(r.at), source: s(r.source) }));

// --- Recipients -----------------------------------------------------------------------------
export type Recipient = {
  email: string;
  firstName: string;
  name: string;
  greeting: string;
  stays: number;
  lastDeparture: string;
  imported: boolean; // only from the imported guest list, no booking in the app
};

/**
 * One entry per email address: guests of confirmed bookings plus the imported guest list
 * (imported contacts count as former guests). Unsubscribed addresses are left out.
 */
export function listRecipients(onlyPast: boolean): Recipient[] {
  const fromBookings = bookingRecipients(onlyPast);
  const known = new Map(fromBookings.map((r) => [r.email, r]));
  const optedOut = new Set(listOptOuts().map((o) => o.email.toLowerCase()));
  const imported: Recipient[] = [];
  for (const c of listContacts()) {
    const email = c.email.toLowerCase();
    if (optedOut.has(email)) continue;
    const existing = known.get(email);
    if (existing) {
      // Booking data wins; the list may still know the salutation.
      if (existing.greeting.startsWith("Guten Tag") && c.salutation && existing.salutation === "") {
        existing.greeting = greeting({ salutation: c.salutation, firstName: existing.firstName, lastName: existing.lastName || c.lastName });
      }
      continue;
    }
    const person = `${c.firstName} ${c.lastName}`.trim();
    imported.push({
      email,
      firstName: c.firstName,
      name: person + (c.company ? (person ? ` (${c.company})` : c.company) : ""),
      greeting: greeting(c),
      stays: 0,
      lastDeparture: "",
      imported: true,
    });
  }
  const strip = (r: (typeof fromBookings)[number]): Recipient => ({
    email: r.email, firstName: r.firstName, name: r.name, greeting: r.greeting, stays: r.stays, lastDeparture: r.lastDeparture, imported: false,
  });
  return [...fromBookings.map(strip), ...imported];
}

function bookingRecipients(onlyPast: boolean) {
  const rows = db()
    .prepare(
      `SELECT lower(trim(email)) AS email, COUNT(*) AS stays, MAX(departure) AS last_departure,
              (SELECT first_name FROM bookings b2 WHERE lower(trim(b2.email)) = lower(trim(b.email)) ORDER BY departure DESC LIMIT 1) AS first_name,
              (SELECT last_name FROM bookings b4 WHERE lower(trim(b4.email)) = lower(trim(b.email)) ORDER BY departure DESC LIMIT 1) AS last_name,
              (SELECT salutation FROM bookings b5 WHERE lower(trim(b5.email)) = lower(trim(b.email)) ORDER BY departure DESC LIMIT 1) AS salutation,
              (SELECT trim(first_name || ' ' || last_name) || CASE WHEN company != '' THEN ' (' || company || ')' ELSE '' END
                 FROM bookings b3 WHERE lower(trim(b3.email)) = lower(trim(b.email)) ORDER BY departure DESC LIMIT 1) AS name
       FROM bookings b
       WHERE status = 'confirmed' AND email LIKE '%@%'
         AND lower(trim(email)) NOT IN (SELECT lower(email) FROM email_optouts)
       GROUP BY lower(trim(email))
       ${onlyPast ? "HAVING MAX(departure) <= ?" : ""}
       ORDER BY last_departure DESC`,
    )
    .all(...(onlyPast ? [todayIso()] : [])) as Row[];
  return rows.map((r) => ({
    email: s(r.email), firstName: s(r.first_name), lastName: s(r.last_name), salutation: s(r.salutation), name: s(r.name).trim(),
    greeting: greeting({ salutation: s(r.salutation), firstName: s(r.first_name), lastName: s(r.last_name) }),
    stays: n(r.stays), lastDeparture: s(r.last_departure), imported: false,
  }));
}

// --- Composing ----------------------------------------------------------------------------------
/**
 * Replaces {anrede} (whole greeting, e.g. "Sehr geehrte Frau Muster"), {vorname} and {name};
 * the greeting falls back gracefully if a name is missing.
 */
export type Personal = { firstName: string; name: string; greeting?: string };
export function personalize(body: string, r: Personal) {
  return body
    .replace(/\{anrede\}/gi, r.greeting || (r.name ? `Guten Tag ${r.name}` : "Guten Tag"))
    .replace(/\{vorname\}/gi, r.firstName || "")
    .replace(/\{name\}/gi, r.name || r.firstName || "")
    .replace(/(Hallo|Guten Tag|Liebe[r]?) +,/g, "$1,");
}

/** Default button of promotional emails: the inquiry form on the website. */
export const DEFAULT_CTA: MailCta = { label: "Jetzt anfragen", url: "https://www.quartier-nagold.de/#anfrage" };

/** `heading` is shown above the text (the subject without a "[Test]" prefix). */
export function campaignMail(subject: string, body: string, to: Personal & { email: string }, cta: MailCta | null = null, heading = subject) {
  // Older templates ended with a plain "Quartier Nagold" line; the signature replaces it.
  const text = withSignature(personalize(body, to).trimEnd().replace(/\n\s*Quartier Nagold$/, ""));
  const replyTo = getIssuer().email || undefined;
  const link = unsubscribeUrl(to.email);
  const footer = `Sie erhalten diese E-Mail, weil Sie bei uns zu Gast waren. Keine weiteren E-Mails dieser Art erhalten? <a href="${esc(link)}" style="color:#667085">Hier abmelden</a>.`;
  return {
    to: to.email,
    subject,
    text: `${text}${cta ? `\n\n${cta.label}: ${cta.url}` : reviewText(googleReviewUrl())}\n\n--\nSie erhalten diese E-Mail, weil Sie bei uns zu Gast waren. Abmelden: ${link}`,
    // With a button the email stays simple (logo, heading, text, button); without one (e.g. the review request) the Google button is shown.
    html: guestMailHtml(text, { heading, cta, reviewUrl: cta ? "" : googleReviewUrl(), footerHtml: footer }),
    logo: true,
    replyTo,
    headers: { "List-Unsubscribe": `<${unsubscribeUrl(to.email, true)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

// --- Campaigns ----------------------------------------------------------------------------------
export type Campaign = { id: number; subject: string; body: string; status: string; createdAt: string; createdBy: string; total: number; sent: number; failed: number; pending: number };

export function createCampaign(subject: string, body: string, createdBy: string, recipients: Recipient[], cta: MailCta | null): number {
  const d = db();
  return transaction(d, () => {
    const id = Number(
      d.prepare("INSERT INTO campaigns (subject, body, cta_label, cta_url, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)")
        .run(subject, body, cta?.label ?? "", cta?.url ?? "", new Date().toISOString(), createdBy).lastInsertRowid,
    );
    const ins = d.prepare("INSERT INTO campaign_recipients (campaign_id, email, first_name, name, greeting) VALUES (?, ?, ?, ?, ?)");
    for (const r of recipients) ins.run(id, r.email, r.firstName, r.name, r.greeting);
    return id;
  });
}

export function listCampaigns(): Campaign[] {
  return (
    db()
      .prepare(
        `SELECT c.*, COUNT(r.id) AS total, SUM(r.status = 'sent') AS sent, SUM(r.status = 'failed') AS failed, SUM(r.status = 'pending') AS pending
         FROM campaigns c LEFT JOIN campaign_recipients r ON r.campaign_id = c.id GROUP BY c.id ORDER BY c.id DESC LIMIT 50`,
      )
      .all() as Row[]
  ).map((r) => ({
    id: n(r.id), subject: s(r.subject), body: s(r.body), status: s(r.status), createdAt: s(r.created_at), createdBy: s(r.created_by),
    total: n(r.total), sent: n(r.sent), failed: n(r.failed), pending: n(r.pending),
  }));
}

export const failedRecipients = (campaignId: number) =>
  (db().prepare("SELECT email, error FROM campaign_recipients WHERE campaign_id = ? AND status = 'failed'").all(campaignId) as Row[]).map((r) => ({ email: s(r.email), error: s(r.error) }));

/** Removes a finished or stopped mailing from the history (recipients included). */
export const deleteCampaign = (id: number) => db().prepare("DELETE FROM campaigns WHERE id = ? AND status != 'sending'").run(id);
export const stopCampaign = (id: number) => {
  db().prepare("UPDATE campaign_recipients SET status = 'skipped' WHERE campaign_id = ? AND status = 'pending'").run(id);
  db().prepare("UPDATE campaigns SET status = 'stopped' WHERE id = ?").run(id);
};

// Background sender: one process-wide loop. Picks up unfinished campaigns again after a restart
// as soon as someone opens the page (kickCampaigns is called there).
const DELAY_MS = 2500;
let running = false;

export function kickCampaigns() {
  if (running) return;
  running = true;
  void (async () => {
    try {
      for (;;) {
        const r = db()
          .prepare(
            `SELECT r.*, c.subject, c.body, c.cta_label, c.cta_url FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
             WHERE r.status = 'pending' AND c.status = 'sending' ORDER BY r.id LIMIT 1`,
          )
          .get() as Row | undefined;
        if (!r) break;
        const id = n(r.id);
        if (isOptedOut(s(r.email))) {
          db().prepare("UPDATE campaign_recipients SET status = 'skipped', error = 'abgemeldet' WHERE id = ?").run(id);
          continue;
        }
        try {
          await sendMail(campaignMail(s(r.subject), s(r.body), { email: s(r.email), firstName: s(r.first_name), name: s(r.name), greeting: s(r.greeting) },
            s(r.cta_label) && s(r.cta_url) ? { label: s(r.cta_label), url: s(r.cta_url) } : null));
          db().prepare("UPDATE campaign_recipients SET status = 'sent', sent_at = ? WHERE id = ?").run(new Date().toISOString(), id);
        } catch (err) {
          db().prepare("UPDATE campaign_recipients SET status = 'failed', error = ? WHERE id = ?").run(String((err as Error).message ?? err).slice(0, 300), id);
        }
        await new Promise((res) => setTimeout(res, DELAY_MS));
      }
      db().exec(
        "UPDATE campaigns SET status = 'done' WHERE status = 'sending' AND NOT EXISTS (SELECT 1 FROM campaign_recipients r WHERE r.campaign_id = campaigns.id AND r.status = 'pending')",
      );
    } catch (err) {
      console.error("[werbung] Versand abgebrochen:", err);
    } finally {
      running = false;
    }
  })();
}
