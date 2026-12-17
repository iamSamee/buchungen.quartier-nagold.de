/**
 * Invoices (server only): numbering, drafts from a booking, storage and the PDF.
 *
 * - Numbers run per year without gaps: <Präfix><Jahr>-0001.
 * - An issued invoice never changes. It stores its lines and a snapshot of the
 *   sender data, so the PDF looks the same years later. Corrections: cancel and
 *   issue a new one.
 * - Amounts are gross (incl. VAT), like all prices in the app. The VAT contained
 *   is shown per rate, or nothing at all for small businesses (§ 19 UStG).
 */
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { db, transaction } from "./db";
import { addDays, formatDate, nightsBetween, nightsLabel, todayIso } from "./dates";
import { extraMultiplier, formatMoney, vatOfGross } from "./pricing";
import { getBooking, getSetting, groupMembers, guestName, listApartments, mailSignature, setSetting } from "./repo";
import { greeting, type Invoice, type InvoiceLine, type InvoiceStatus, type Issuer } from "./types";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => Number(v ?? 0);

// --- Settings ----------------------------------------------------------------------------
/** Defaults from the website (src/config/site.ts there). Legal name and tax data are still open. */
const ISSUER_DEFAULTS: Issuer = {
  name: "Quartier Nagold",
  owner: "",
  address: "Kernenstraße 6\n72202 Nagold",
  phone: "0711 25264624",
  email: "info@quartier-nagold.de",
  website: "www.quartier-nagold.de",
  taxNumber: "",
  vatId: "",
  bank: "",
  iban: "",
  bic: "",
  smallBusiness: false,
};

export function getIssuer(): Issuer {
  const raw = getSetting("invoice_issuer", "");
  try {
    return raw ? { ...ISSUER_DEFAULTS, ...JSON.parse(raw) } : ISSUER_DEFAULTS;
  } catch {
    return ISSUER_DEFAULTS;
  }
}
/**
 * Team inbox(es): get the note when a guest accepts or declines an offer, and the copy (BCC)
 * of offers, confirmations and invoices. Setting "team_emails"; falls back to the Rechnungsdaten email.
 */
export function teamEmails(): string[] {
  const list = getSetting("team_emails", "").split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
  if (list.length) return [...new Set(list.map((e) => e.toLowerCase()))];
  const own = getIssuer().email.trim();
  return own ? [own] : [];
}
export const saveIssuer = (i: Issuer) => setSetting("invoice_issuer", JSON.stringify(i));

/** bcc: copy of every sent invoice, e.g. the tax advisor's upload address. */
export type InvoiceSettings = { prefix: string; dueDays: number; vatAccommodation: number; vatExtras: number; note: string; bcc: string };
export function getInvoiceSettings(): InvoiceSettings {
  return {
    prefix: getSetting("invoice_prefix", "RE-"),
    dueDays: Number(getSetting("invoice_due_days", "14")) || 0,
    vatAccommodation: Number(getSetting("invoice_vat_accommodation", "7")),
    vatExtras: Number(getSetting("invoice_vat_extras", "19")),
    note: getSetting("invoice_note", "Vielen Dank für Ihren Aufenthalt im Quartier Nagold!"),
    bcc: getSetting("invoice_bcc", ""),
  };
}
export function saveInvoiceSettings(x: InvoiceSettings) {
  setSetting("invoice_prefix", x.prefix);
  setSetting("invoice_due_days", String(x.dueDays));
  setSetting("invoice_vat_accommodation", String(x.vatAccommodation));
  setSetting("invoice_vat_extras", String(x.vatExtras));
  setSetting("invoice_note", x.note);
  setSetting("invoice_bcc", x.bcc);
}

/** Mandatory details (§ 14 UStG) that are still missing in the settings. */
export function missingIssuerFields(i: Issuer): string[] {
  const missing: string[] = [];
  if (!i.name.trim()) missing.push("Name / Firma");
  if (!i.address.trim()) missing.push("Anschrift");
  if (!i.taxNumber.trim() && !i.vatId.trim()) missing.push("Steuernummer oder USt-IdNr.");
  if (!i.iban.trim()) missing.push("IBAN");
  return missing;
}

// --- Reading -----------------------------------------------------------------------------
const toInvoice = (r: Row): Invoice => {
  let lines: InvoiceLine[] = [];
  let issuer: Issuer = ISSUER_DEFAULTS;
  try { lines = JSON.parse(s(r.lines_json)); } catch { /* keep empty */ }
  try { issuer = { ...ISSUER_DEFAULTS, ...JSON.parse(s(r.issuer_json)) }; } catch { /* keep defaults */ }
  return {
    id: n(r.id), number: s(r.number), bookingId: r.booking_id == null ? null : n(r.booking_id), status: s(r.status) as InvoiceStatus,
    issueDate: s(r.issue_date), dueDate: s(r.due_date), serviceStart: s(r.service_start), serviceEnd: s(r.service_end),
    recipient: s(r.recipient), recipientEmail: s(r.recipient_email), lines, totalCents: n(r.total_cents),
    paidBeforeCents: n(r.paid_before_cents), note: s(r.note), issuer, sentAt: r.sent_at == null ? null : s(r.sent_at),
    sentTo: s(r.sent_to), paidAt: r.paid_at == null ? null : s(r.paid_at), cancelledAt: r.cancelled_at == null ? null : s(r.cancelled_at),
    createdAt: s(r.created_at),
  };
};

export const listInvoices = (limit = 500) =>
  (db().prepare("SELECT * FROM invoices ORDER BY issue_date DESC, id DESC LIMIT ?").all(limit) as Row[]).map(toInvoice);
export const invoicesForBooking = (bookingId: number) =>
  (db().prepare("SELECT * FROM invoices WHERE booking_id = ? ORDER BY id DESC").all(bookingId) as Row[]).map(toInvoice);
export function getInvoice(id: number): Invoice | null {
  const r = db().prepare("SELECT * FROM invoices WHERE id = ?").get(id) as Row | undefined;
  return r ? toInvoice(r) : null;
}

/** Line with the guest's VAT ID at the end of the recipient block. */
export const VAT_ID_LABEL = "USt-IdNr.:";

// --- Draft from a booking ---------------------------------------------------------------------
export type InvoiceDraft = {
  bookingId: number;
  recipient: string;
  recipientEmail: string;
  issueDate: string;
  dueDate: string;
  serviceStart: string;
  serviceEnd: string;
  lines: InvoiceLine[];
  paidBeforeCents: number;
  note: string;
};

/**
 * Lines add up to the booking's stored total: extras as stored, accommodation = the rest.
 * A group (several Quartiere in one request) gets one invoice with the lines of every Quartier
 * that is not declined or cancelled; it is filed under the group's lead.
 */
export function draftFromBooking(bookingId: number): InvoiceDraft | null {
  const found = getBooking(bookingId);
  if (!found) return null;
  const lead = found.groupId != null && found.groupId !== found.id ? getBooking(found.groupId) ?? found : found;
  const members = groupMembers(lead).filter((m) => m.id === found.id || !["declined", "cancelled"].includes(m.status));
  const b = lead;
  const cfg = getInvoiceSettings();
  const apartments = listApartments();

  const linesFor = (m: typeof b): InvoiceLine[] => {
    const apt = apartments.find((a) => a.id === m.apartmentId);
    const nights = Math.max(0, nightsBetween(m.arrival, m.departure));
    const guests = Math.max(1, m.guests);
    const extraLines: InvoiceLine[] = m.extras.map((e) => {
      const count = e.quantity * extraMultiplier(e.unit, nights, guests);
      const name = members.length > 1 ? `${e.name} (${apt?.name ?? "Quartier"})` : e.name;
      return {
        description: count > 1 ? `${name} (${count} × ${formatMoney(e.priceCents)})` : name,
        amountCents: e.priceCents * count,
        vatRate: cfg.vatExtras,
      };
    });
    const extrasTotal = extraLines.reduce((sum, l) => sum + l.amountCents, 0);
    const stay = `${formatDate(m.arrival)} – ${formatDate(m.departure)} (${nightsLabel(nights)}, ${guests} ${guests === 1 ? "Person" : "Personen"})`;
    return [
      { description: `Übernachtung ${apt?.name ?? "Quartier"}, ${stay}`, amountCents: Math.max(0, m.totalCents - extrasTotal), vatRate: cfg.vatAccommodation },
      ...extraLines,
    ];
  };
  const lines = members.flatMap(linesFor);

  const name = `${b.firstName} ${b.lastName}`.trim();
  const vatLine = b.vatId ? `${VAT_ID_LABEL} ${b.vatId}` : "";
  const recipient = [b.company, name, b.billingAddress, vatLine].filter((x) => x.trim()).join("\n");
  const today = todayIso();
  return {
    bookingId: b.id,
    recipient: recipient && recipient !== vatLine ? recipient : [guestName(b), vatLine].filter(Boolean).join("\n"),
    recipientEmail: b.email,
    issueDate: today,
    dueDate: addDays(today, cfg.dueDays),
    serviceStart: members.reduce((d, m) => (m.arrival < d ? m.arrival : d), b.arrival),
    serviceEnd: members.reduce((d, m) => (m.departure > d ? m.departure : d), b.departure),
    lines,
    paidBeforeCents: members.reduce((t, m) => t + m.paidCents, 0),
    note: cfg.note,
  };
}

// --- Writing -----------------------------------------------------------------------------
function nextNumber(prefix: string, year: string): string {
  const like = `${prefix}${year}-%`;
  const rows = db().prepare("SELECT number FROM invoices WHERE number LIKE ?").all(like) as { number: string }[];
  const max = rows.reduce((m, r) => Math.max(m, Number(r.number.slice(prefix.length + year.length + 1)) || 0), 0);
  return `${prefix}${year}-${String(max + 1).padStart(4, "0")}`;
}

export function createInvoice(d: InvoiceDraft): Invoice {
  const total = d.lines.reduce((sum, l) => sum + l.amountCents, 0);
  const issuer = getIssuer();
  const { prefix } = getInvoiceSettings();
  const id = transaction(db(), () => {
    const number = nextNumber(prefix, d.issueDate.slice(0, 4));
    const res = db()
      .prepare(
        `INSERT INTO invoices (number, booking_id, status, issue_date, due_date, service_start, service_end, recipient, recipient_email,
          lines_json, total_cents, paid_before_cents, note, issuer_json, created_at)
         VALUES (?, ?, 'issued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(number, d.bookingId, d.issueDate, d.dueDate, d.serviceStart, d.serviceEnd, d.recipient, d.recipientEmail,
        JSON.stringify(d.lines), total, Math.min(d.paidBeforeCents, total), d.note, JSON.stringify(issuer), new Date().toISOString());
    return Number(res.lastInsertRowid);
  });
  return getInvoice(id) as Invoice;
}

/**
 * Only for test invoices before going live: real invoices must be kept (GoBD) and are
 * cancelled instead. Deleting the newest ones frees their numbers again.
 */
export const deleteInvoice = (id: number) => db().prepare("DELETE FROM invoices WHERE id = ?").run(id);

export const markInvoiceSent = (id: number, to: string) =>
  db().prepare("UPDATE invoices SET sent_at = ?, sent_to = ? WHERE id = ?").run(new Date().toISOString(), to, id);
export function setInvoiceStatus(id: number, status: InvoiceStatus) {
  const now = new Date().toISOString();
  if (status === "paid") db().prepare("UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?").run(now, id);
  else if (status === "cancelled") db().prepare("UPDATE invoices SET status = 'cancelled', cancelled_at = ? WHERE id = ?").run(now, id);
  else db().prepare("UPDATE invoices SET status = 'issued', paid_at = NULL WHERE id = ?").run(id);
}

// --- Totals --------------------------------------------------------------------------------
export function invoiceTotals(inv: Pick<Invoice, "lines" | "totalCents" | "paidBeforeCents" | "issuer">) {
  const byRate = new Map<number, { gross: number; vat: number }>();
  if (!inv.issuer.smallBusiness) {
    for (const l of inv.lines) {
      const g = byRate.get(l.vatRate) ?? { gross: 0, vat: 0 };
      g.gross += l.amountCents;
      byRate.set(l.vatRate, g);
    }
    for (const [rate, g] of byRate) g.vat = vatOfGross(g.gross, rate);
  }
  const vat = [...byRate.entries()].filter(([rate]) => rate > 0).sort(([a], [b]) => a - b).map(([rate, g]) => ({ rate, ...g }));
  const vatTotal = vat.reduce((sum, v) => sum + v.vat, 0);
  return { vat, net: inv.totalCents - vatTotal, gross: inv.totalCents, due: Math.max(0, inv.totalCents - inv.paidBeforeCents) };
}

// --- Email ----------------------------------------------------------------------------------
export function invoiceEmail(inv: Invoice, guest?: { salutation?: string; firstName?: string; lastName?: string } | null) {
  const hello = `${greeting(guest ?? {})},`;
  const due = invoiceTotals(inv).due;
  const text = `${hello}

anbei erhalten Sie die Rechnung ${inv.number} über ${formatMoney(inv.totalCents)}${inv.serviceStart ? ` für Ihren Aufenthalt vom ${formatDate(inv.serviceStart)} bis ${formatDate(inv.serviceEnd)}` : ""}.

${due > 0 ? `Bitte überweisen Sie den offenen Betrag von ${formatMoney(due)} bis zum ${formatDate(inv.dueDate)} unter Angabe der Rechnungsnummer.` : "Der Betrag ist bereits vollständig bezahlt. Vielen Dank!"}

Bei Fragen sind wir gerne für Sie da.

Freundliche Grüße
${mailSignature()}`;
  return { subject: `Ihre Rechnung ${inv.number} – ${inv.issuer.name}`, text };
}

// --- PDF ------------------------------------------------------------------------------------
// Standard PDF fonts only know WinAnsi (Latin-1 plus a few signs like €, „“, –). Replace the rest.
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
// Line breaks: kept as \n for wrapped paragraphs, otherwise a space (the fonts cannot encode \r or \n;
// stored text may still contain CRLF from older form input).
const pdfText = (t: string, multiline = false) =>
  t
    .replace(/\r\n?/g, "\n")
    .replace(/\n/g, multiline ? "\n" : " ")
    .replace(/\t/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "")
    .replace(/[→⇒]/g, "->")
    .replace(/[  ]/g, " ")
    .split("")
    .map((c) => (c.charCodeAt(0) <= 0xff || WIN_ANSI_EXTRA.includes(c) ? c : "?"))
    .join("");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of pdfText(text, true).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export async function renderInvoicePdf(inv: Invoice): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Rechnung ${inv.number}`);
  doc.setAuthor(inv.issuer.name);
  doc.setLanguage("de-DE");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo = null;
  try {
    logo = await doc.embedPng(readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), "public", "logo.png")));
  } catch { /* PDF without logo */ }

  const W = 595.28, H = 841.89, L = 56, R = W - 56;
  const navy = rgb(0.06, 0.11, 0.24), grey = rgb(0.4, 0.44, 0.52), line = rgb(0.85, 0.87, 0.9), gold = rgb(0.72, 0.58, 0.33);
  const i = inv.issuer;
  const totals = invoiceTotals(inv);

  let page: PDFPage = doc.addPage([W, H]);
  const text = (t: string, x: number, y: number, o: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; align?: "left" | "right" } = {}) => {
    const size = o.size ?? 10, f = o.f ?? font, str = pdfText(t);
    const dx = o.align === "right" ? f.widthOfTextAtSize(str, size) : 0;
    page.drawText(str, { x: x - dx, y, size, font: f, color: o.color ?? navy });
  };

  const footer = () => {
    const y0 = 70;
    page.drawLine({ start: { x: L, y: y0 + 14 }, end: { x: R, y: y0 + 14 }, thickness: 0.5, color: line });
    const cols = [
      [i.name, i.owner ? `Inh. ${i.owner}` : "", ...i.address.split("\n")],
      [i.phone ? `Tel. ${i.phone}` : "", i.email, i.website, i.taxNumber ? `Steuernr. ${i.taxNumber}` : "", i.vatId ? `USt-IdNr. ${i.vatId}` : ""],
      [i.bank, i.iban ? `IBAN ${i.iban}` : "", i.bic ? `BIC ${i.bic}` : ""],
    ].map((c) => c.filter(Boolean));
    const colW = (R - L) / 3;
    cols.forEach((c, ci) => c.slice(0, 5).forEach((t, li) => text(t, L + ci * colW, y0 - li * 9.5, { size: 7.5, color: grey })));
  };

  // Header: logo right, sender line + recipient left (window envelope position, DIN 5008).
  if (logo) {
    const w = 120, h = (logo.height / logo.width) * w;
    page.drawImage(logo, { x: R - w, y: H - 40 - h, width: w, height: h });
  }
  const senderLine = [i.name, ...i.address.split("\n")].filter(Boolean).join(" · ");
  text(senderLine, L, H - 150, { size: 7, color: grey });
  page.drawLine({ start: { x: L, y: H - 153 }, end: { x: L + Math.min(240, font.widthOfTextAtSize(pdfText(senderLine), 7)), y: H - 153 }, thickness: 0.4, color: grey });
  inv.recipient.split("\n").slice(0, 7).forEach((t, li) => text(t, L, H - 170 - li * 13, { size: 10.5, f: li === 0 ? bold : font }));

  // Info block right.
  const info: [string, string][] = [
    ["Rechnungsnummer", inv.number],
    ["Rechnungsdatum", formatDate(inv.issueDate)],
    ...(inv.serviceStart ? ([["Leistungszeitraum", `${formatDate(inv.serviceStart)} – ${formatDate(inv.serviceEnd)}`]] as [string, string][]) : []),
    ["Zahlbar bis", formatDate(inv.dueDate)],
  ];
  info.forEach(([k, v], li) => {
    text(k, R - 120, H - 180 - li * 14, { size: 8.5, color: grey, align: "right" });
    text(v, R, H - 180 - li * 14, { size: 9, f: bold, align: "right" });
  });

  let y = H - 300;
  text(inv.status === "cancelled" ? "Rechnung (storniert)" : "Rechnung", L, y, { size: 20, f: bold });
  page.drawRectangle({ x: L, y: y - 8, width: 36, height: 2.5, color: gold });
  y -= 34;

  // Table.
  const colVat = R - 90, colAmt = R;
  const head = () => {
    page.drawRectangle({ x: L, y: y - 6, width: R - L, height: 20, color: rgb(0.96, 0.965, 0.975) });
    text("Pos.", L + 6, y, { size: 8.5, f: bold, color: grey });
    text("Beschreibung", L + 36, y, { size: 8.5, f: bold, color: grey });
    if (!i.smallBusiness) text("USt", colVat, y, { size: 8.5, f: bold, color: grey, align: "right" });
    text("Betrag", colAmt - 6, y, { size: 8.5, f: bold, color: grey, align: "right" });
    y -= 24;
  };
  const ensure = (need: number) => {
    if (y - need > 120) return;
    footer();
    page = doc.addPage([W, H]);
    y = H - 70;
    head();
  };
  head();
  inv.lines.forEach((l, li) => {
    const rows = wrap(l.description, font, 9.5, colVat - L - 36 - 30);
    ensure(rows.length * 13 + 8);
    text(String(li + 1), L + 6, y, { size: 9.5, color: grey });
    rows.forEach((t, ri) => text(t, L + 36, y - ri * 13, { size: 9.5 }));
    if (!i.smallBusiness) text(`${l.vatRate} %`, colVat, y, { size: 9.5, color: grey, align: "right" });
    text(formatMoney(l.amountCents), colAmt - 6, y, { size: 9.5, align: "right" });
    y -= rows.length * 13 + 6;
    page.drawLine({ start: { x: L, y: y + 2 }, end: { x: R, y: y + 2 }, thickness: 0.4, color: line });
    y -= 10;
  });

  // Totals.
  ensure(130);
  const sum = (label: string, value: string, o: { strong?: boolean } = {}) => {
    text(label, colVat + 10, y, { size: o.strong ? 11 : 9.5, f: o.strong ? bold : font, color: o.strong ? navy : grey, align: "right" });
    text(value, colAmt - 6, y, { size: o.strong ? 11 : 9.5, f: o.strong ? bold : font, align: "right" });
    y -= o.strong ? 18 : 14;
  };
  if (!i.smallBusiness && totals.vat.length) {
    sum("Nettobetrag", formatMoney(totals.net));
    for (const v of totals.vat) sum(`zzgl. ${v.rate} % USt auf ${formatMoney(v.gross - v.vat)}`, formatMoney(v.vat));
  }
  y -= 6;
  page.drawLine({ start: { x: colVat - 120, y: y + 13 }, end: { x: R, y: y + 13 }, thickness: 0.6, color: navy });
  sum("Rechnungsbetrag", formatMoney(totals.gross), { strong: true });
  if (inv.paidBeforeCents > 0) {
    sum("Bereits bezahlt", `– ${formatMoney(inv.paidBeforeCents)}`);
    sum("Offener Betrag", formatMoney(totals.due), { strong: true });
  }
  y -= 14;

  // Payment text and notes.
  const paras = [
    i.smallBusiness ? "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet." : "",
    totals.due > 0
      ? `Bitte überweisen Sie ${inv.paidBeforeCents > 0 ? "den offenen Betrag" : "den Rechnungsbetrag"} bis zum ${formatDate(inv.dueDate)} unter Angabe der Rechnungsnummer ${inv.number}${i.iban ? ` auf das Konto IBAN ${i.iban}${i.bic ? `, BIC ${i.bic}` : ""}${i.bank ? ` (${i.bank})` : ""}` : ""}.`
      : "Der Rechnungsbetrag ist bereits vollständig bezahlt. Vielen Dank!",
    inv.note,
  ].filter(Boolean);
  for (const p of paras) {
    const rows = wrap(p, font, 9.5, R - L);
    ensure(rows.length * 13 + 10);
    rows.forEach((t) => { text(t, L, y, { size: 9.5 }); y -= 13; });
    y -= 8;
  }
  footer();
  return doc.save();
}
