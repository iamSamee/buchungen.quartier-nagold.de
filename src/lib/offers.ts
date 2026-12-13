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
 *
 * Several Quartiere (e.g. a company needs 4): each Quartier is its own booking in
 * one group (see Booking.groupId). The offer goes out once, from the lead, and lists
 * every Quartier with its price and the total. One "Annehmen" answers for the whole
 * group: all are confirmed together, or all wait in "Angenommen" if one of them
 * cannot be confirmed automatically.
 */
import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { addDays, formatDate, nightsBetween, nightsLabel, todayIso } from "./dates";
import { getIssuer } from "./invoices";
import { appUrl, fromAddress, guestMailHtml, sendMail, type MailBox } from "./mail";
import { calculateQuote, formatMoney } from "./pricing";
import * as repo from "./repo";
import { greeting, type Booking, type OfferItem, type OfferSnapshot } from "./types";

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

/** The booking that holds the offer: the lead of its group (or the booking itself). */
export function offerLead(b: B): B {
  return b.groupId != null && b.groupId !== b.id ? repo.getBooking(b.groupId) ?? b : b;
}

const joinNames = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} und ${names[names.length - 1]}`);

/**
 * The offer for the request and all Quartiere of its group, plus what still stops it from being
 * sent (missing Quartier, Quartier taken or picked twice, no price). offer is null while problems remain.
 */
export function buildGroupOffer(lead: B, validDays = getOfferSettings().validDays): { offer: OfferSnapshot | null; problems: string[] } {
  const members = repo.groupMembers(lead);
  const group = members.length > 1;
  const problems: string[] = [];
  const items: OfferItem[] = [];
  const used = new Set<number>();
  members.forEach((m, i) => {
    const who = group ? `Teil ${i + 1} der Anfrage` : "Die Anfrage";
    if (m.status !== "request") return problems.push(`${who} ist keine offene Anfrage mehr.`);
    if (group && (m.arrival !== lead.arrival || m.departure !== lead.departure))
      problems.push(`${who} hat einen anderen Zeitraum. Alle Quartiere eines Angebots brauchen denselben Zeitraum.`);
    if (!m.apartmentId) return problems.push(group ? `${who}: bitte ein Quartier zuteilen.` : "Bitte zuerst ein Quartier zuteilen.");
    const one = buildOffer(m, m.apartmentId, validDays);
    if (used.has(m.apartmentId)) problems.push(`${one.apartment} ist in dieser Anfrage doppelt gewählt.`);
    used.add(m.apartmentId);
    if (repo.findConflicts(m.apartmentId, m.arrival, m.departure, m.id).length)
      problems.push(`${one.apartment} ist in diesem Zeitraum inzwischen belegt. Bitte ein anderes wählen.`);
    if (one.totalCents <= 0) problems.push(`Für ${one.apartment} ist kein Preis berechnet. Bitte bei „Preis & Zahlung“ prüfen.`);
    // Extras are the last lines of the quote.
    const extras = m.extras.length ? one.lines.slice(-m.extras.length) : [];
    items.push({ bookingId: m.id, apartmentId: one.apartmentId, apartment: one.apartment, guests: one.guests, lines: one.lines, extras, totalCents: one.totalCents, depositCents: one.depositCents });
  });
  if (problems.length) return { offer: null, problems };
  if (!group) return { offer: buildOffer(lead, lead.apartmentId as number, validDays), problems };
  const sum = (f: (x: OfferItem) => number) => items.reduce((t, x) => t + f(x), 0);
  return {
    offer: {
      apartmentId: items[0].apartmentId,
      apartment: joinNames(items.map((x) => x.apartment)),
      arrival: lead.arrival,
      departure: lead.departure,
      guests: sum((x) => x.guests),
      lines: [],
      totalCents: sum((x) => x.totalCents),
      depositCents: sum((x) => x.depositCents),
      validUntil: addDays(todayIso(), validDays),
      items,
    },
    problems,
  };
}

/** One Quartier of a group offer, stored on that booking (for hints like "angeboten an"). */
const itemSnapshot = (offer: OfferSnapshot, x: OfferItem): OfferSnapshot => ({
  apartmentId: x.apartmentId, apartment: x.apartment, arrival: offer.arrival, departure: offer.departure, guests: x.guests,
  lines: x.lines, totalCents: x.totalCents, depositCents: x.depositCents, validUntil: offer.validUntil,
});

const persons = (n: number) => `${n} ${n === 1 ? "Person" : "Personen"}`;
const zeitraum = (o: Pick<OfferSnapshot, "arrival" | "departure">) => `${formatDate(o.arrival)} – ${formatDate(o.departure)}`;

/** Subject and text with the placeholders filled in; the text keeps OFFER_TOKEN where the price box goes. */
export function offerDraft(b: B, offer: OfferSnapshot) {
  const cfg = getOfferSettings();
  const fill = (t: string) =>
    t
      .replaceAll("{anrede}", greeting(b))
      .replaceAll("{vorname}", b.firstName)
      .replaceAll("{name}", `${b.firstName} ${b.lastName}`.trim())
      .replaceAll("{quartier}", offer.apartment)
      .replaceAll("{zeitraum}", zeitraum(offer))
      .replaceAll("{gueltig_bis}", formatDate(offer.validUntil));
  return { subject: fill(cfg.subject), text: repo.withSignature(fill(cfg.text)) };
}

/** The price box: in the HTML as a table, in the plain text as lines. */
export function offerBox(offer: OfferSnapshot): { box: MailBox; plain: string } {
  const issuer = getIssuer();
  const nights = nightsBetween(offer.arrival, offer.departure);
  const items = offer.items ?? [];
  const rows = [
    ...(items.length ? [] : [{ label: "Quartier", value: offer.apartment }]),
    { label: "Anreise", value: formatDate(offer.arrival) },
    { label: "Abreise", value: formatDate(offer.departure) },
    { label: "Aufenthalt", value: `${nightsLabel(nights)}, ${persons(offer.guests)}${items.length ? `, ${items.length} Quartiere` : ""}` },
    ...(items.length
      ? items.flatMap((x) => {
          const extras = x.extras ?? [];
          const stay = x.totalCents - extras.reduce((t, e) => t + e.cents, 0);
          return [
            { label: `${x.apartment} (${persons(x.guests)})`, value: formatMoney(stay) },
            ...extras.map((e) => ({ label: `+ ${e.label}`, value: formatMoney(e.cents) })),
          ];
        })
      : offer.lines.map((l) => ({ label: l.label, value: formatMoney(l.cents) }))),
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
  const found = repo.getBooking(bookingId);
  if (!found) throw new Error("Diese Anfrage gibt es nicht mehr.");
  const b = offerLead(found); // a group's offer always goes out from its lead
  if (b.status !== "request") throw new Error("Ein Angebot kann nur für offene Anfragen gesendet werden.");
  const { offer, problems } = buildGroupOffer(b);
  if (!offer) throw new Error(problems[0]);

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
  for (const x of offer.items ?? []) {
    if (x.bookingId !== b.id) repo.markOfferSent(x.bookingId, itemSnapshot(offer, x), sentAt, `Angebot an ${to} gesendet (zusammen mit Anfrage ${b.ref}): ${x.apartment}, ${formatMoney(x.totalCents)}`);
  }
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
  // Group offers are answered for every Quartier at once; members no longer open are left alone.
  const members = repo.groupMembers(booking).filter((m) => m.id === booking.id || m.status === "request");

  if (answer === "decline") {
    for (const m of members) {
      repo.setOfferResponse(m.id, "declined", "Angebot vom Gast abgelehnt");
      repo.setBookingStatus(m.id, "declined", m.apartmentId, "Status: Anfrage → Abgelehnt (vom Gast)");
    }
    await notifyOwner(booking, offer, "declined", false);
    return { ok: true, message: "Schade! Wir haben Ihre Absage erhalten. Wenn Sie später doch ein Quartier brauchen, melden Sie sich gerne." };
  }

  for (const m of members) repo.setOfferResponse(m.id, "accepted", "Angebot vom Gast angenommen");
  // Confirm right away if nothing changed since the offer and every Quartier is still free.
  const parts: { m: B; x: Pick<OfferItem, "apartmentId" | "apartment" | "guests" | "totalCents"> | undefined }[] = offer.items
    ? members.map((m) => ({ m, x: offer.items?.find((i) => i.bookingId === m.id) }))
    : [{ m: booking, x: offer }];
  const ok = ({ m, x }: (typeof parts)[number]) =>
    !!x && m.status === "request" && m.apartmentId === x.apartmentId && m.arrival === offer.arrival && m.departure === offer.departure &&
    m.guests === x.guests && m.totalCents === x.totalCents && repo.findConflicts(x.apartmentId, offer.arrival, offer.departure, m.id).length === 0;
  const confirmed = parts.length === (offer.items?.length ?? 1) && parts.every(ok);
  if (confirmed) {
    for (const { m, x } of parts) repo.setBookingStatus(m.id, "confirmed", x!.apartmentId, `Status: Anfrage → Bestätigt (Angebot angenommen, ${x!.apartment})`);
  }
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
  const link = `${appUrl()}/${confirmed ? "buchungen" : "anfragen"}/${b.id}`;
  const what =
    answer === "declined"
      ? `${guest} hat das Angebot abgelehnt. Die Anfrage ist geschlossen.`
      : confirmed
        ? `${guest} hat das Angebot angenommen. Die Buchung ist bestätigt.\n\nNächster Schritt: Zugangscodes eintragen und die Buchungsbestätigung senden.`
        : `${guest} hat das Angebot angenommen. Die Buchung konnte nicht automatisch bestätigt werden, weil sich die Anfrage seit dem Angebot geändert hat oder ${offer.items ? "ein Quartier" : "das Quartier"} inzwischen belegt ist. Bitte prüfen und bestätigen.`;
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
