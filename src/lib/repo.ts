/** Data access (server only). Maps DB rows (snake_case) to app types (camelCase). */
import "server-only";
import { randomBytes } from "node:crypto";
import { db, transaction } from "./db";
import { overlaps, todayIso } from "./dates";
import { calculateQuote } from "./pricing";
import { normalizeSalutation, type Apartment, type OfferResponse, type OfferSnapshot, type Block, type Booking, type BookingEvent, type BookingExtra, type BookingStatus, type Extra, type Rate, type Season } from "./types";

type Row = Record<string, unknown>;
const all = (sql: string, ...p: (string | number | null)[]) => db().prepare(sql).all(...p) as Row[];
const one = (sql: string, ...p: (string | number | null)[]) => db().prepare(sql).get(...p) as Row | undefined;
const run = (sql: string, ...p: (string | number | null)[]) => db().prepare(sql).run(...p);

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => Number(v ?? 0);

// --- Mapping ----------------------------------------------------------------------
const toApartment = (r: Row): Apartment => ({
  id: n(r.id), name: s(r.name), color: s(r.color), maxGuests: n(r.max_guests), minNights: n(r.min_nights),
  active: !!r.active, sort: n(r.sort), notes: s(r.notes),
});
const toRate = (r: Row): Rate => ({
  id: n(r.id), apartmentId: r.apartment_id == null ? null : n(r.apartment_id), label: s(r.label), minNights: n(r.min_nights),
  priceCents: n(r.price_cents), unit: s(r.unit) as Rate["unit"], perPerson: !!r.per_person,
});
const toSeason = (r: Row): Season => ({
  id: n(r.id), apartmentId: r.apartment_id == null ? null : n(r.apartment_id), label: s(r.label),
  start: s(r.start), end: s(r.end), priceCents: n(r.price_cents),
});
const toExtra = (r: Row): Extra => ({
  id: n(r.id), name: s(r.name), description: s(r.description), priceCents: n(r.price_cents),
  unit: s(r.unit) as Extra["unit"], active: !!r.active, sort: n(r.sort),
});
const toBlock = (r: Row): Block => ({ id: n(r.id), apartmentId: n(r.apartment_id), start: s(r.start), end: s(r.end), reason: s(r.reason) });
const toBookingExtra = (r: Row): BookingExtra => ({
  extraId: r.extra_id == null ? null : n(r.extra_id), name: s(r.name), unit: s(r.unit) as BookingExtra["unit"],
  priceCents: n(r.price_cents), quantity: n(r.quantity),
});

export type BookingRow = Omit<Booking, "extras"> & { totalCents: number };
const toBookingRow = (r: Row): BookingRow => ({
  id: n(r.id), ref: s(r.ref), status: s(r.status) as BookingStatus, apartmentId: r.apartment_id == null ? null : n(r.apartment_id),
  arrival: s(r.arrival), departure: s(r.departure), guests: n(r.guests), salutation: normalizeSalutation(r.salutation), firstName: s(r.first_name), lastName: s(r.last_name),
  company: s(r.company), email: s(r.email), phone: s(r.phone), message: s(r.message), source: s(r.source),
  inquiryType: s(r.inquiry_type), priceOverrideCents: r.price_override_cents == null ? null : n(r.price_override_cents),
  totalCents: n(r.total_cents), depositCents: n(r.deposit_cents), paymentStatus: s(r.payment_status) as Booking["paymentStatus"],
  paidCents: n(r.paid_cents), notes: s(r.notes), billingAddress: s(r.billing_address), vatId: s(r.vat_id), accessCodes: s(r.access_codes),
  confirmationSentAt: r.confirmation_sent_at == null ? null : s(r.confirmation_sent_at),
  cleaningNotifiedAt: r.cleaning_notified_at == null ? null : s(r.cleaning_notified_at),
  cleaningDoneAt: r.cleaning_done_at == null ? null : s(r.cleaning_done_at),
  offerSentAt: r.offer_sent_at == null ? null : s(r.offer_sent_at), offer: parseOffer(r.offer_json),
  offerResponse: (["accepted", "declined"].includes(s(r.offer_response)) ? s(r.offer_response) : "") as OfferResponse,
  offerRespondedAt: r.offer_responded_at == null ? null : s(r.offer_responded_at),
  groupId: r.group_id == null ? null : n(r.group_id), rooms: Math.max(1, n(r.rooms)),
  createdAt: s(r.created_at), updatedAt: s(r.updated_at),
});
function parseOffer(v: unknown): OfferSnapshot | null {
  if (!v) return null;
  try {
    return JSON.parse(String(v)) as OfferSnapshot;
  } catch {
    return null;
  }
}

// --- Reading ----------------------------------------------------------------------
export const listApartments = (activeOnly = false) =>
  all(`SELECT * FROM apartments ${activeOnly ? "WHERE active = 1" : ""} ORDER BY sort, id`).map(toApartment);
export const listRates = () => all("SELECT * FROM rates ORDER BY apartment_id IS NOT NULL, apartment_id, min_nights").map(toRate);
export const listSeasons = () => all("SELECT * FROM seasons ORDER BY start").map(toSeason);
export const listExtras = (activeOnly = false) =>
  all(`SELECT * FROM extras ${activeOnly ? "WHERE active = 1" : ""} ORDER BY sort, id`).map(toExtra);

export const listBlocks = (from?: string, to?: string) =>
  (from && to ? all("SELECT * FROM blocks WHERE start < ? AND end > ? ORDER BY start", to, from) : all("SELECT * FROM blocks ORDER BY start")).map(toBlock);

export function listBookingsInRange(from: string, to: string, statuses?: BookingStatus[]): BookingRow[] {
  const rows = all("SELECT * FROM bookings WHERE arrival < ? AND departure > ? ORDER BY arrival", to, from).map(toBookingRow);
  return statuses ? rows.filter((b) => statuses.includes(b.status)) : rows;
}

export type BookingFilter = "requests" | "upcoming" | "current" | "past" | "cancelled" | "all";

export function listBookings(filter: BookingFilter, query = ""): BookingRow[] {
  const today = todayIso();
  const where: Record<BookingFilter, string> = {
    requests: "status = 'request' AND (group_id IS NULL OR group_id = id)", // a group shows up once, as its lead
    upcoming: "status IN ('option','confirmed') AND arrival > ?",
    current: "status IN ('option','confirmed') AND arrival <= ? AND departure > ?",
    past: "status IN ('option','confirmed') AND departure <= ?",
    cancelled: "status IN ('declined','cancelled')",
    all: "status != 'request'", // open requests live on the Anfragen page until confirmed
  };
  const params: (string | number)[] = filter === "upcoming" || filter === "past" ? [today] : filter === "current" ? [today, today] : [];
  let sql = `SELECT * FROM bookings WHERE ${where[filter]}`;
  const q = query.trim().toLowerCase();
  if (q) {
    sql += " AND (lower(first_name || ' ' || last_name) LIKE ? OR lower(company) LIKE ? OR lower(email) LIKE ? OR lower(ref) LIKE ? OR phone LIKE ?)";
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  const order = filter === "past" || filter === "cancelled" || filter === "all" ? "arrival DESC" : filter === "requests" ? "created_at DESC" : "arrival ASC";
  return all(`${sql} ORDER BY ${order} LIMIT 500`, ...params).map(toBookingRow);
}

export function getBooking(id: number): (Booking & { totalCents: number }) | null {
  const r = one("SELECT * FROM bookings WHERE id = ?", id);
  if (!r) return null;
  const extras = all("SELECT * FROM booking_extras WHERE booking_id = ? ORDER BY id", id).map(toBookingExtra);
  return { ...toBookingRow(r), extras };
}

export const listEvents = (bookingId: number): BookingEvent[] =>
  all("SELECT * FROM booking_events WHERE booking_id = ? ORDER BY at DESC, id DESC", bookingId).map((r) => ({
    id: n(r.id), bookingId: n(r.booking_id), at: s(r.at), text: s(r.text),
  }));

export const countRequests = () => n(one("SELECT COUNT(*) AS c FROM bookings WHERE status = 'request' AND (group_id IS NULL OR group_id = id)")?.c);

/** All bookings of the group, lead first (just the booking itself when it is not in a group). */
export function groupMembers(b: Booking & { totalCents: number }): (Booking & { totalCents: number })[] {
  if (b.groupId == null) return [b];
  const ids = all("SELECT id FROM bookings WHERE group_id = ? ORDER BY id = ? DESC, id", b.groupId, b.groupId).map((r) => n(r.id));
  return ids.map((id) => getBooking(id)).filter((x): x is Booking & { totalCents: number } => !!x);
}

export function getSetting(key: string, fallback = ""): string {
  return s(one("SELECT value FROM settings WHERE key = ?", key)?.value ?? fallback);
}
export const setSetting = (key: string, value: string) =>
  run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);

/**
 * "Write a review" link of the Google business profile "Appartmenthaus Quartier Nagold"
 * (Place ID derived from the Maps link on the website). Editable in Einstellungen;
 * an empty value turns the review button in guest emails off.
 */
export const DEFAULT_GOOGLE_REVIEW_URL = "https://search.google.com/local/writereview?placeid=ChIJnZljFhlbl0cRoSjPcbpm2oI";
export const googleReviewUrl = () => getSetting("google_review_url", DEFAULT_GOOGLE_REVIEW_URL).trim();

/** Signature below every email to guests (Einstellungen → Standardwerte). */
export const DEFAULT_MAIL_SIGNATURE = "Ihr Team vom Quartier Nagold\nNobre Immobilienverwaltung GmbH\nTel.: 0711 25264624\nE-Mail: info@quartier-nagold.de";
export const mailSignature = () => getSetting("mail_signature", "").trim() || DEFAULT_MAIL_SIGNATURE;
/** Puts the signature under a text that ends with a greeting (or as its own paragraph); never twice. */
export function withSignature(text: string): string {
  const sig = mailSignature();
  let t = text.trimEnd();
  if (t.includes(sig)) return t;
  // The text already ends with the signature's first line (e.g. "Ihr Team vom Quartier Nagold"): replace it.
  const first = sig.split("\n")[0].trim();
  if (first && t.endsWith(`\n${first}`)) t = t.slice(0, -first.length).trimEnd();
  return /(Grüße|Gruß|Grüßen)$/.test(t) ? `${t}\n${sig}` : `${t}\n\n${sig}`;
}
/** Link to the door access system (e.g. SUITEe), shown next to the access codes. */
export const accessSystemUrl = () => getSetting("access_system_url", "").trim();

// --- Availability -----------------------------------------------------------------
export type Conflict = { kind: "booking" | "block"; label: string; start: string; end: string; id: number };

/** Confirmed/reserved bookings and blocks that overlap the range on this apartment. */
export function findConflicts(apartmentId: number, arrival: string, departure: string, ignoreBookingId?: number): Conflict[] {
  const bookings = all(
    "SELECT * FROM bookings WHERE apartment_id = ? AND status IN ('option','confirmed') AND arrival < ? AND departure > ? AND id != ?",
    apartmentId, departure, arrival, ignoreBookingId ?? -1,
  ).map(toBookingRow);
  const blocks = all("SELECT * FROM blocks WHERE apartment_id = ? AND start < ? AND end > ?", apartmentId, departure, arrival).map(toBlock);
  return [
    ...bookings.map((b) => ({ kind: "booking" as const, id: b.id, start: b.arrival, end: b.departure, label: `${b.ref} · ${guestName(b)}` })),
    ...blocks.map((b) => ({ kind: "block" as const, id: b.id, start: b.start, end: b.end, label: b.reason || "Gesperrt" })),
  ];
}

/** Which apartments are free for the given range. */
export function availability(arrival: string, departure: string, ignoreBookingId?: number) {
  return listApartments(true).map((a) => ({ apartment: a, conflicts: findConflicts(a.id, arrival, departure, ignoreBookingId) }));
}

export const guestName = (b: Pick<Booking, "firstName" | "lastName" | "company">) =>
  `${b.firstName} ${b.lastName}`.trim() || b.company || "Ohne Namen";

// --- Writing ----------------------------------------------------------------------
export type BookingInput = Omit<
  Booking,
  "id" | "ref" | "confirmationSentAt" | "cleaningNotifiedAt" | "cleaningDoneAt" | "offerSentAt" | "offer" | "offerResponse" | "offerRespondedAt"
  | "groupId" | "rooms" | "createdAt" | "updatedAt"
>;

/** The editable fields of a stored booking (e.g. to save it again with one field changed). */
export function toInput(b: Booking): BookingInput {
  return {
    status: b.status, apartmentId: b.apartmentId, arrival: b.arrival, departure: b.departure, guests: b.guests, salutation: b.salutation,
    firstName: b.firstName, lastName: b.lastName, company: b.company, email: b.email, phone: b.phone, message: b.message, source: b.source,
    inquiryType: b.inquiryType, priceOverrideCents: b.priceOverrideCents, depositCents: b.depositCents, paymentStatus: b.paymentStatus,
    paidCents: b.paidCents, notes: b.notes, billingAddress: b.billingAddress, vatId: b.vatId, accessCodes: b.accessCodes, extras: b.extras,
  };
}

function newRef(): string {
  const year = todayIso().slice(2, 4);
  for (;;) {
    const ref = `QN${year}-${randomBytes(3).toString("hex").toUpperCase().slice(0, 5)}`;
    if (!one("SELECT 1 FROM bookings WHERE ref = ?", ref)) return ref;
  }
}

function computeTotal(input: BookingInput): number {
  return calculateQuote({ ...input, rates: listRates(), seasons: listSeasons() }).totalCents;
}

export function addEvent(bookingId: number, text: string) {
  run("INSERT INTO booking_events (booking_id, at, text) VALUES (?, ?, ?)", bookingId, new Date().toISOString(), text);
}

function writeExtras(bookingId: number, extras: BookingExtra[]) {
  run("DELETE FROM booking_extras WHERE booking_id = ?", bookingId);
  const ins = db().prepare("INSERT INTO booking_extras (booking_id, extra_id, name, unit, price_cents, quantity) VALUES (?, ?, ?, ?, ?, ?)");
  for (const e of extras) ins.run(bookingId, e.extraId, e.name, e.unit, e.priceCents, e.quantity);
}

export function createBooking(input: BookingInput, eventText = "Buchung angelegt"): number {
  const d = db();
  return transaction(d, () => {
    const now = new Date().toISOString();
    const res = run(
      `INSERT INTO bookings (ref, status, apartment_id, arrival, departure, guests, first_name, last_name, company, email, phone, message,
        source, inquiry_type, price_override_cents, total_cents, deposit_cents, payment_status, paid_cents, notes, billing_address, vat_id, access_codes,
        salutation, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newRef(), input.status, input.apartmentId, input.arrival, input.departure, input.guests, input.firstName, input.lastName,
      input.company, input.email, input.phone, input.message, input.source, input.inquiryType, input.priceOverrideCents,
      computeTotal(input), input.depositCents, input.paymentStatus, input.paidCents, input.notes, input.billingAddress, input.vatId, input.accessCodes, input.salutation, now, now,
    );
    const id = Number(res.lastInsertRowid);
    writeExtras(id, input.extras);
    addEvent(id, eventText);
    return id;
  });
}

export function updateBooking(id: number, input: BookingInput, eventText = "Buchung bearbeitet") {
  const d = db();
  transaction(d, () => {
    run(
      `UPDATE bookings SET status = ?, apartment_id = ?, arrival = ?, departure = ?, guests = ?, first_name = ?, last_name = ?, company = ?,
        email = ?, phone = ?, message = ?, source = ?, inquiry_type = ?, price_override_cents = ?, total_cents = ?, deposit_cents = ?,
        payment_status = ?, paid_cents = ?, notes = ?, billing_address = ?, vat_id = ?, access_codes = ?, salutation = ?, updated_at = ? WHERE id = ?`,
      input.status, input.apartmentId, input.arrival, input.departure, input.guests, input.firstName, input.lastName, input.company,
      input.email, input.phone, input.message, input.source, input.inquiryType, input.priceOverrideCents, computeTotal(input),
      input.depositCents, input.paymentStatus, input.paidCents, input.notes, input.billingAddress, input.vatId, input.accessCodes,
      input.salutation, new Date().toISOString(), id,
    );
    writeExtras(id, input.extras);
    addEvent(id, eventText);
  });
}

export function setBookingStatus(id: number, status: BookingStatus, apartmentId: number | null, eventText: string) {
  transaction(db(), () => {
    run("UPDATE bookings SET status = ?, apartment_id = ?, updated_at = ? WHERE id = ?", status, apartmentId, new Date().toISOString(), id);
    addEvent(id, eventText);
  });
}

export const deleteBooking = (id: number) => deleteBookings([id]);
/** Several bookings / requests at once (e.g. test entries). Their invoices stay, without the link. */
export function deleteBookings(ids: number[]): number {
  return transaction(db(), () => {
    const groups = new Set(ids.map((id) => one("SELECT group_id FROM bookings WHERE id = ?", id)?.group_id).filter((g) => g != null).map(n));
    const count = ids.reduce((c, id) => c + Number(run("DELETE FROM bookings WHERE id = ?", id).changes), 0);
    groups.forEach(regroup);
    return count;
  });
}

/** After a member left: the oldest remaining booking becomes the lead; a group of one is no group. */
function regroup(groupId: number) {
  const ids = all("SELECT id FROM bookings WHERE group_id = ? ORDER BY id", groupId).map((r) => n(r.id));
  if (ids.length <= 1) run("UPDATE bookings SET group_id = NULL WHERE group_id = ?", groupId);
  else if (!ids.includes(groupId)) run("UPDATE bookings SET group_id = ? WHERE group_id = ?", ids[0], groupId);
}

/** Number of Quartiere the guest asked for (from the website form). */
export const setRooms = (id: number, rooms: number) => run("UPDATE bookings SET rooms = ? WHERE id = ?", Math.max(1, Math.min(20, rooms)), id);

/**
 * Adds a Quartier to the request: a new request with the same guest and dates (no Quartier yet,
 * no extras), linked to the lead. Returns the new booking's id.
 */
export function addGroupMember(leadId: number, guests: number): number {
  return transaction(db(), () => {
    const lead = getBooking(leadId);
    if (!lead) throw new Error("Diese Anfrage gibt es nicht mehr.");
    const groupId = lead.groupId ?? lead.id;
    const id = createBooking(
      { ...toInput(lead), apartmentId: null, guests: Math.max(1, guests), extras: [], priceOverrideCents: null, paidCents: 0, paymentStatus: "open", accessCodes: "", notes: "" },
      `Weiteres Quartier zur Anfrage ${lead.ref} hinzugefügt`,
    );
    run("UPDATE bookings SET group_id = ? WHERE id IN (?, ?)", groupId, groupId, id);
    addEvent(groupId, "Weiteres Quartier zur Anfrage hinzugefügt");
    return id;
  });
}

/**
 * Splits a request into `want` Quartiere (one linked request each). Persons are spread on the
 * first split (5 in 2 → 3 + 2), at least 1 per Quartier; if the guest asked for more Quartiere
 * than persons, an internal note says so (please check before sending the offer).
 */
export function splitIntoGroup(leadId: number, want: number) {
  transaction(db(), () => {
    const lead = getBooking(leadId);
    if (!lead) return;
    const have = groupMembers(lead).length;
    want = Math.min(10, want);
    if (want <= have) return;
    if (have === 1) {
      const sizes = Array.from({ length: want }, (_, i) => Math.max(1, Math.floor(lead.guests / want) + (i < lead.guests % want ? 1 : 0)));
      const note = lead.guests < want ? `Laut Anfrage ${lead.guests} ${lead.guests === 1 ? "Person" : "Personen"} für ${want} Quartiere: bitte Personen je Quartier prüfen (Preis ist pro Person).` : "";
      if (sizes[0] !== lead.guests || note) {
        updateBooking(lead.id, { ...toInput(lead), guests: sizes[0], notes: [lead.notes, note].filter(Boolean).join("\n") }, `Anfrage auf ${want} Quartiere aufgeteilt`);
      }
      for (let i = 1; i < want; i++) addGroupMember(lead.id, sizes[i]);
    } else {
      for (let i = have; i < want; i++) addGroupMember(lead.id, 1);
    }
  });
}

/** Takes a Quartier out of the group again (the booking itself is deleted: it was only a copy of the request). */
export function removeGroupMember(id: number) {
  const b = getBooking(id);
  if (!b?.groupId || b.groupId === b.id) throw new Error("Die Hauptanfrage kann nicht entfernt werden.");
  transaction(db(), () => {
    addEvent(b.groupId as number, `Quartier aus der Anfrage entfernt (${b.ref})`);
    deleteBookings([id]);
  });
}

export function setBookingPayment(id: number, paidCents: number, status: Booking["paymentStatus"], eventText: string) {
  transaction(db(), () => {
    run("UPDATE bookings SET paid_cents = ?, payment_status = ?, updated_at = ? WHERE id = ?", paidCents, status, new Date().toISOString(), id);
    addEvent(id, eventText);
  });
}

export function markConfirmationSent(id: number, eventText: string) {
  transaction(db(), () => {
    run("UPDATE bookings SET confirmation_sent_at = ? WHERE id = ?", new Date().toISOString(), id);
    addEvent(id, eventText);
  });
}

/** Stores what was offered; a new offer replaces the old one (and its links) and clears an earlier answer. */
export function markOfferSent(id: number, offer: OfferSnapshot, sentAt: string, eventText: string) {
  transaction(db(), () => {
    run("UPDATE bookings SET offer_sent_at = ?, offer_json = ?, offer_response = '', offer_responded_at = NULL, updated_at = ? WHERE id = ?",
      sentAt, JSON.stringify(offer), sentAt, id);
    addEvent(id, eventText);
  });
}

export function setOfferResponse(id: number, response: OfferResponse, eventText: string) {
  transaction(db(), () => {
    const now = new Date().toISOString();
    run("UPDATE bookings SET offer_response = ?, offer_responded_at = ?, updated_at = ? WHERE id = ?", response, response ? now : null, now, id);
    addEvent(id, eventText);
  });
}

/** Requests with an open offer for this apartment in the period (they do not block it, but are worth a hint). */
export function pendingOffers(apartmentId: number, arrival: string, departure: string, ignoreBookingId?: number): BookingRow[] {
  return all(
    `SELECT * FROM bookings WHERE status = 'request' AND offer_sent_at IS NOT NULL AND offer_response = '' AND apartment_id = ?
       AND arrival < ? AND departure > ? AND id != ?`,
    apartmentId, departure, arrival, ignoreBookingId ?? -1,
  ).map(toBookingRow);
}

export const setBillingAddress = (id: number, address: string) => run("UPDATE bookings SET billing_address = ? WHERE id = ?", address, id);

// Apartments, rates, seasons, extras, blocks: small CRUD helpers.
export function saveApartment(a: Omit<Apartment, "id"> & { id?: number }) {
  if (a.id) {
    run("UPDATE apartments SET name = ?, color = ?, max_guests = ?, min_nights = ?, active = ?, sort = ?, notes = ? WHERE id = ?",
      a.name, a.color, a.maxGuests, a.minNights, a.active ? 1 : 0, a.sort, a.notes, a.id);
    return a.id;
  }
  return Number(run("INSERT INTO apartments (name, color, max_guests, min_nights, active, sort, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
    a.name, a.color, a.maxGuests, a.minNights, a.active ? 1 : 0, a.sort, a.notes).lastInsertRowid);
}

/** apartmentId null = the standard prices for all apartments. */
export function replaceRates(apartmentId: number | null, rates: Omit<Rate, "id" | "apartmentId">[]) {
  transaction(db(), () => {
    run("DELETE FROM rates WHERE apartment_id IS ?", apartmentId);
    const ins = db().prepare("INSERT INTO rates (apartment_id, label, min_nights, price_cents, unit, per_person) VALUES (?, ?, ?, ?, ?, ?)");
    for (const r of rates) ins.run(apartmentId, r.label, r.minNights, r.priceCents, r.unit, r.perPerson ? 1 : 0);
  });
}

export const addSeason = (x: Omit<Season, "id">) =>
  run("INSERT INTO seasons (apartment_id, label, start, end, price_cents) VALUES (?, ?, ?, ?, ?)", x.apartmentId, x.label, x.start, x.end, x.priceCents);
export const deleteSeason = (id: number) => run("DELETE FROM seasons WHERE id = ?", id);

export function saveExtra(x: Omit<Extra, "id"> & { id?: number }) {
  if (x.id) run("UPDATE extras SET name = ?, description = ?, price_cents = ?, unit = ?, active = ?, sort = ? WHERE id = ?",
    x.name, x.description, x.priceCents, x.unit, x.active ? 1 : 0, x.sort, x.id);
  else run("INSERT INTO extras (name, description, price_cents, unit, active, sort) VALUES (?, ?, ?, ?, ?, ?)",
    x.name, x.description, x.priceCents, x.unit, x.active ? 1 : 0, x.sort);
}
export const deleteExtra = (id: number) => run("DELETE FROM extras WHERE id = ?", id);

export const addBlock = (b: Omit<Block, "id">) =>
  run("INSERT INTO blocks (apartment_id, start, end, reason) VALUES (?, ?, ?, ?)", b.apartmentId, b.start, b.end, b.reason);
export const deleteBlock = (id: number) => run("DELETE FROM blocks WHERE id = ?", id);

// --- Dashboard figures --------------------------------------------------------------
export function occupancy(from: string, to: string): { apartmentId: number; nights: number }[] {
  const bookings = listBookingsInRange(from, to, ["option", "confirmed"]);
  return listApartments(true).map((a) => {
    let nights = 0;
    for (const b of bookings.filter((x) => x.apartmentId === a.id)) {
      const start = b.arrival > from ? b.arrival : from;
      const end = b.departure < to ? b.departure : to;
      if (overlaps(start, end, from, to)) nights += Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
    }
    return { apartmentId: a.id, nights };
  });
}
