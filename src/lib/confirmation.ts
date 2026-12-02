/**
 * Booking confirmation email to the guest (server only).
 *
 * The text is a suggestion that can be edited before sending. The access codes
 * are not part of the editable text: the line CODES_TOKEN marks where they go,
 * and they are always taken from the booking when the email is sent, so a
 * changed code can never be sent out stale. Without the token they are added
 * at the end of the text.
 */
import "server-only";
import { formatDate, nightsBetween, nightsLabel } from "./dates";
import { getIssuer } from "./invoices";
import { formatMoney } from "./pricing";
import { listApartments } from "./repo";
import type { Booking } from "./types";

export const CODES_TOKEN = "[Zugangscodes]";
const CODES_TITLE = "Ihre Zugangscodes";

type B = Booking & { totalCents: number };

export function confirmationDraft(b: B, withGuestFolder: boolean) {
  const issuer = getIssuer();
  const apt = listApartments().find((a) => a.id === b.apartmentId);
  const nights = nightsBetween(b.arrival, b.departure);
  const name = `${b.firstName} ${b.lastName}`.trim();
  const hello = name ? `Guten Tag ${name},` : "Guten Tag,";
  const address = issuer.address.split("\n").map((l) => l.trim()).filter(Boolean).join(", ");

  const details = [
    `Buchungsnummer: ${b.ref}`,
    `Quartier: ${apt?.name ?? "–"}`,
    `Anreise: ${formatDate(b.arrival)}`,
    `Abreise: ${formatDate(b.departure)} (${nightsLabel(nights)}, ${b.guests} ${b.guests === 1 ? "Person" : "Personen"})`,
    b.totalCents > 0 ? `Gesamtpreis: ${formatMoney(b.totalCents)}` : "",
    b.depositCents > 0 ? `Kaution: ${formatMoney(b.depositCents)}` : "",
    address ? `Adresse: ${address}` : "",
  ].filter(Boolean).join("\n");

  const text = `${hello}

vielen Dank für Ihre Buchung. Hiermit bestätigen wir Ihren Aufenthalt im ${issuer.name}:

${details}

Mit diesen Codes gelangen Sie in Ihr Quartier:

${CODES_TOKEN}

${withGuestFolder ? "Alle wichtigen Informationen zu Ihrem Aufenthalt finden Sie in der angehängten Gästemappe.\n\n" : ""}Bei Fragen sind wir gerne für Sie da. Wir wünschen Ihnen eine gute Anreise!

Freundliche Grüße
${issuer.owner ? `${issuer.owner}\n` : ""}${issuer.name}${issuer.phone ? `\nTel. ${issuer.phone}` : ""}`;

  return { subject: `Buchungsbestätigung ${b.ref} – ${issuer.name}`, text };
}

/** Puts the current codes into the (edited) text: plain-text version and the box for the HTML version. */
export function withCodes(raw: string, codes: string) {
  const text = raw.replace(/\r\n?/g, "\n"); // browsers send textarea line breaks as CRLF
  // The token always stands as its own paragraph (only once), so the HTML version can swap it for the box.
  const [first, ...rest] = text.split(CODES_TOKEN);
  const merged = rest.length ? `${first}\n\n${CODES_TOKEN}\n\n${rest.join("")}` : `${text.trimEnd()}\n\n${CODES_TOKEN}`;
  const body = merged.replace(/[ \t]*\n[ \t]*\n\s*/g, "\n\n").trim();
  return {
    body,
    plain: body.replace(CODES_TOKEN, `${CODES_TITLE}:\n${codes}`),
    boxes: { [CODES_TOKEN]: { title: CODES_TITLE, text: codes } },
  };
}
