/**
 * Offers (server only).
 *
 * Flow: a request comes in → the owner picks a Quartier, adjusts price or extras
 * if needed → "Angebot senden". The guest gets a plain email (no PDF) with the
 * stay, the price and two buttons: "Angebot annehmen" / "Ablehnen", like a
 * calendar invitation. The buttons open a public page (signed link, no login)
 * where one more tap records the answer; mail scanners open links on their own,
 * so a plain link click never books anything.
 *
 * Accepted: the request becomes a confirmed booking right away if the offered
 * Quartier is still free and nothing was changed since; otherwise it waits in
 * "Angenommen" for the owner. Declined: the request is closed as declined.
 * Either way the owner gets an email. Access codes and the guest folder follow
 * later with the booking confirmation.
 *
 * The request stays a request (status "request") while the offer is open, so it
 * does not show up under Buchungen and does not block the Quartier.
 */
import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { addDays, formatDate, nightsBetween, nightsLabel, todayIso } from "./dates";
import { getIssuer } from "./invoices";
import { appUrl, fromAddress, guestMailHtml, sendMail, type MailBox } from "./mail";
import { calculateQuote, formatMoney } from "./pricing";
import * as repo from "./repo";
import { greeting, type Booking, type OfferSnapshot } from "./types";

export const OFFER_TOKEN = "[Angebot]";
const OFFER_TITLE = "Ihr Angebot";

// --- Settings (Einstellungen → Angebote) -------------------------------------------------
export const DEFAULT_OFFER_SUBJECT = "Ihr Angebot – {quartier}, {zeitraum}";
export const DEFAULT_OFFER_TEXT = `{anrede},

vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen folgenden Aufenthalt an:

${OFFER_TOKEN}

Das Angebot gilt bis {gueltig_bis}. Wenn Sie unten auf „Angebot annehmen“ klicken, buchen Sie verbindlich. Die Zugangscodes und alle Informationen zu Ihrem Aufenthalt erhalten Sie anschließend mit der Buchungsbestätigung.

Bei Fragen antworten Sie einfach auf diese E-Mail.

Freundliche Grüße`;

export type OfferSettings = { subject: string; text: string; validDays: number };
export function getOfferSettings(): OfferSettings {
  return {
    subject: repo.getSetting("offer_subject", "") || DEFAULT_OFFER_SUBJECT,
    text: repo.getSetting("offer_text", "") || DEFAULT_OFFER_TEXT,
    validDays: Math.min(60, Math.max(1, Number(repo.getSetting("offer_valid_days", "7")) || 7)),
  };
}
export function saveOfferSettings(x: OfferSettings) {
  repo.setSetting("offer_subject", x.subject === DEFAULT_OFFER_SUBJECT ? "" : x.subject);
  repo.setSetting("offer_text", x.text === DEFAULT_OFFER_TEXT ? "" : x.text);
  repo.setSetting("offer_valid_days", String(x.validDays));
}

// --- Building the offer ------------------------------------------------------------------
type B = Booking & { totalCents: number };

/** What would be offered for this booking in this Quartier, with today's prices. */
export function buildOffer(b: B, apartmentId: number, validDays = getOfferSettings().validDays): OfferSnapshot {
  const apt = repo.listApartments().find((a) => a.id === apartmentId);
  const quote = calculateQuote({ ...b, apartmentId, rates: repo.listRates(), seasons: repo.listSeasons() });
  return {
    apartmentId,
    apartment: apt?.name ?? "Quartier",
    arrival: b.arrival,
    departure: b.departure,
    guests: b.guests,
    lines: quote.lines,
    totalCents: quote.totalCents,
    depositCents: b.depositCents,
    validUntil: addDays(todayIso(), validDays),
  };
}

const persons = (n: number) => `${n} ${n === 1 ? "Person" : "Personen"}`;
const zeitraum = (o: Pick<OfferSnapshot, "arrival" | "departure">) => `${formatDate(o.arrival)} – ${formatDate(o.departure)}`;

/** Subject and text with the placeholders filled in; the text keeps OFFER_TOKEN where the price box goes. */
export function offerDraft(b: B, offer: OfferSnapshot) {
  const cfg = getOfferSettings();
  const issuer = getIssuer();
  const fill = (t: string) =>
    t
      .replaceAll("{anrede}", greeting(b))
      .replaceAll("{vorname}", b.firstName)
      .replaceAll("{name}", `${b.firstName} ${b.lastName}`.trim())
      .replaceAll("{quartier}", offer.apartment)
      .replaceAll("{zeitraum}", zeitraum(offer))
      .replaceAll("{gueltig_bis}", formatDate(offer.validUntil));
  const signature = [issuer.owner, issuer.name, issuer.phone ? `Tel. ${issuer.phone}` : ""].filter(Boolean).join("\n");
  const text = fill(cfg.text).trimEnd();
  return { subject: fill(cfg.subject), text: signature && !text.endsWith(issuer.name) ? `${text}\n${signature}` : text };
}

/** The price box: in the HTML as a table, in the plain text as lines. */
export function offerBox(offer: OfferSnapshot): { box: MailBox; plain: string } {
  const issuer = getIssuer();
  const nights = nightsBetween(offer.arrival, offer.departure);
  const rows = [
    { label: "Quartier", value: offer.apartment },
    { label: "Anreise", value: formatDate(offer.arrival) },
    { label: "Abreise", value: formatDate(offer.departure) },
    { label: "Aufenthalt", value: `${nightsLabel(nights)}, ${persons(offer.guests)}` },
    ...offer.lines.map((l) => ({ label: l.label, value: formatMoney(l.cents) })),
    { label: "Gesamtpreis", value: formatMoney(offer.totalCents), strong: true },
    ...(offer.depositCents > 0 ? [{ label: "Kaution (wird zurückerstattet)", value: formatMoney(offer.depositCents) }] : []),
  ];
  const note = issuer.smallBusiness ? "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet." : "Alle Preise inkl. MwSt.";
  const plain = `${OFFER_TITLE.toUpperCase()}\n${rows.map((r) => `${r.label}: ${r.value}`).join("\n")}\n${note}`;
  return { box: { title: OFFER_TITLE, rows, note }, plain };
}

/** Puts the price box into the (edited) text, as its own paragraph (or at the end without the token). */
function withOffer(raw: string, offer: OfferSnapshot) {
  const text = raw.replace(/\r\n?/g, "\n");
  const [first, ...rest] = text.split(OFFER_TOKEN);
  const merged = rest.length ? `${first}\n\n${OFFER_TOKEN}\n\n${rest.join("")}` : `${text.trimEnd()}\n\n${OFFER_TOKEN}`;
  const body = merged.replace(/[ \t]*\n[ \t]*\n\s*/g, "\n\n").trim();
  const { box, plain } = offerBox(offer);
  return { body, plain: body.replace(OFFER_TOKEN, plain), boxes: { [OFFER_TOKEN]: box } };
}

// --- Signed answer links -----------------------------------------------------------------
function secret(): string {
  let v = repo.getSetting("offer_secret", "");
  if (!v) {
    v = randomBytes(32).toString("hex");
    repo.setSetting("offer_secret", v);
  }
  return v;
}
// Signed together with the time the offer was sent: a new offer makes the old links invalid.
const sign = (id: number, sentAt: string) => createHmac("sha256", secret()).update(`offer:${id}:${sentAt}`).digest("base64url").slice(0, 32);
export const offerUrl = (id: number, sentAt: string, answer?: "annehmen" | "ablehnen") =>
  `${appUrl()}/angebot?b=${id}&t=${sign(id, sentAt)}${answer ? `&a=${answer}` : ""}`;

export type OfferLink =
  | { state: "invalid" }
  | { state: "expired" | "answered" | "open"; booking: B; offer: OfferSnapshot };

/** Checks a link from an offer email and tells the public page what to show. */
export function checkOfferLink(b: string, t: string): OfferLink {
  const id = Math.trunc(Number(b));
  const booking = id ? repo.getBooking(id) : null;
  if (!booking || !t) return { state: "invalid" };
  if (!booking.offerSentAt || !booking.offer) return { state: "invalid" };
  // Links of an earlier offer no longer match (signed with the old send time). Shows no details.
  const x = Buffer.from(sign(id, booking.offerSentAt)), y = Buffer.from(String(t));
  if (x.length !== y.length || !timingSafeEqual(x, y)) return { state: "invalid" };
  if (booking.offerResponse || booking.status !== "request") return { state: "answered", booking, offer: booking.offer };
  if (todayIso() > booking.offer.validUntil) return { state: "expired", booking, offer: booking.offer };
  return { state: "open", booking, offer: booking.offer };
}

// --- Sending -----------------------------------------------------------------------------
export type SendOfferInput = { to: string; subject: string; text: string; bcc?: string };

/** Sends the offer for the booking's current Quartier and price and records it. */
export async function sendOffer(bookingId: number, input?: Partial<SendOfferInput>): Promise<{ to: string }> {
  const b = repo.getBooking(bookingId);
  if (!b) throw new Error("Diese Anfrage gibt es nicht mehr.");
  if (b.status !== "request") throw new Error("Ein Angebot kann nur für offene Anfragen gesendet werden.");
  if (!b.apartmentId) throw new Error("Bitte zuerst ein Quartier zuteilen.");
  const conflicts = repo.findConflicts(b.apartmentId, b.arrival, b.departure, b.id);
  if (conflicts.length) throw new Error("Das Quartier ist in diesem Zeitraum inzwischen belegt. Bitte ein anderes wählen.");
  const offer = buildOffer(b, b.apartmentId);
  if (offer.totalCents <= 0) throw new Error("Für dieses Angebot ist kein Preis berechnet. Bitte Preis prüfen (Bearbeiten).");

  const draft = offerDraft(b, offer);
  const to = (input?.to ?? b.email).trim();
  if (!to) throw new Error("Für diese Anfrage ist keine E-Mail-Adresse hinterlegt.");
  const subject = input?.subject?.trim() || draft.subject;
  const mail = withOffer(input?.text?.trim() || draft.text, offer);
  const sentAt = new Date().toISOString();
  const accept = offerUrl(b.id, sentAt, "annehmen");
  const decline = offerUrl(b.id, sentAt, "ablehnen");
  const issuer = getIssuer();

  await sendMail({
    to,
    bcc: input?.bcc,
    replyTo: issuer.email || undefined,
    subject,
    text: `${mail.plain}\n\nAngebot annehmen: ${accept}\nAngebot ablehnen: ${decline}`,
    html: guestMailHtml(mail.body, {
      boxes: mail.boxes,
      buttons: [
        { label: "✓ Angebot annehmen", url: accept, variant: "success" },
        { label: "Ablehnen", url: decline, variant: "outline" },
      ],
    }),
    logo: true,
  });
  repo.markOfferSent(b.id, offer, sentAt, `Angebot an ${to} gesendet: ${offer.apartment}, ${formatMoney(offer.totalCents)}, gültig bis ${formatDate(offer.validUntil)}`);
  return { to };
}

// --- The guest's answer ------------------------------------------------------------------
export const INVALID_LINK = "Dieser Link ist nicht mehr gültig. Falls Sie inzwischen ein neueres Angebot von uns erhalten haben, nutzen Sie bitte die Buttons in der neuesten E-Mail.";
export type OfferAnswerResult = { ok: true; message: string } | { ok: false; message: string };

/** Records accept / decline from the public page. */
export async function answerOffer(b: string, t: string, answer: "accept" | "decline"): Promise<OfferAnswerResult> {
  const link = checkOfferLink(b, t);
  if (link.state === "invalid") return { ok: false, message: INVALID_LINK };
  if (link.state === "expired") return { ok: false, message: "Dieses Angebot ist leider abgelaufen. Bitte kontaktieren Sie uns, wir erstellen Ihnen gern ein neues." };
  if (link.state === "answered") return { ok: false, message: "Sie haben auf dieses Angebot bereits geantwortet. Vielen Dank!" };
  const { booking, offer } = link;

  if (answer === "decline") {
    repo.setOfferResponse(booking.id, "declined", "Angebot vom Gast abgelehnt");
    repo.setBookingStatus(booking.id, "declined", booking.apartmentId, "Status: Anfrage → Abgelehnt (vom Gast)");
    await notifyOwner(booking, offer, "declined", false);
    return { ok: true, message: "Schade! Wir haben Ihre Absage erhalten. Wenn Sie später doch ein Quartier brauchen, melden Sie sich gerne." };
  }

  repo.setOfferResponse(booking.id, "accepted", "Angebot vom Gast angenommen");
  // Confirm right away if nothing changed since the offer and the Quartier is still free.
  const unchanged =
    booking.apartmentId === offer.apartmentId && booking.arrival === offer.arrival && booking.departure === offer.departure &&
    booking.guests === offer.guests && booking.totalCents === offer.totalCents;
  const free = repo.findConflicts(offer.apartmentId, offer.arrival, offer.departure, booking.id).length === 0;
  const confirmed = unchanged && free;
  if (confirmed) repo.setBookingStatus(booking.id, "confirmed", offer.apartmentId, `Status: Anfrage → Bestätigt (Angebot angenommen, ${offer.apartment})`);
  await notifyOwner(booking, offer, "accepted", confirmed);
  return {
    ok: true,
    message: confirmed
      ? "Vielen Dank! Ihre Buchung ist bestätigt. Die Zugangscodes und alle Informationen zu Ihrem Aufenthalt erhalten Sie vor der Anreise per E-Mail."
      : "Vielen Dank! Wir haben Ihre Zusage erhalten und melden uns in Kürze mit der Buchungsbestätigung.",
  };
}

/** Short note to the owner, so an answer is not missed. A failed email does not undo the answer. */
async function notifyOwner(b: B, offer: OfferSnapshot, answer: "accepted" | "declined", confirmed: boolean) {
  const issuer = getIssuer();
  const to = issuer.email || fromAddress();
  if (!to) return;
  const guest = repo.guestName(b);
  const link = `${appUrl()}/buchungen/${b.id}`;
  const what =
    answer === "declined"
      ? `${guest} hat das Angebot abgelehnt. Die Anfrage ist geschlossen.`
      : confirmed
        ? `${guest} hat das Angebot angenommen. Die Buchung ist bestätigt.\n\nNächster Schritt: Zugangscodes eintragen und die Buchungsbestätigung senden.`
        : `${guest} hat das Angebot angenommen. Die Buchung konnte nicht automatisch bestätigt werden, weil sich die Anfrage seit dem Angebot geändert hat oder das Quartier inzwischen belegt ist. Bitte prüfen und bestätigen.`;
  const text = `${what}\n\n${offer.apartment} · ${zeitraum(offer)} · ${persons(offer.guests)} · ${formatMoney(offer.totalCents)}\nBuchungsnummer: ${b.ref}`;
  const subject = `${answer === "accepted" ? "Angebot angenommen" : "Angebot abgelehnt"}: ${guest}, ${zeitraum(offer)}`;
  try {
    await sendMail({
      to,
      subject,
      text: `${text}\n\n${link}`,
      html: guestMailHtml(text, { heading: subject.split(":")[0], cta: { label: "In der Buchungsverwaltung öffnen", url: link } }),
      logo: true,
    });
  } catch (err) {
    console.error(`[angebot] Benachrichtigung für Buchung ${b.id} fehlgeschlagen:`, err);
  }
}
