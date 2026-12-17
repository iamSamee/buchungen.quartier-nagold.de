"use server";
/** Server actions. Every action checks the session itself. */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { changePassword, checkCredentials, createResetToken, createUser, endSession, getUser, isBlocked, MIN_PASSWORD, newInvite, recordHit, removeUser, requireAdmin, requireAuth, requireBookings, requirePage, resetPassword, startSession, updateUser } from "@/lib/auth";
import { appUrl, guestMailHtml, inviteEmail, resetEmail, reviewText, sendMail } from "@/lib/mail";
import { formatDate, isIsoDate, nightsBetween } from "@/lib/dates";
import { formatMoney, parseMoney } from "@/lib/pricing";
import * as repo from "@/lib/repo";
import { db, transaction } from "@/lib/db";
import * as invoices from "@/lib/invoices";
import * as camp from "@/lib/campaigns";
import * as guestFolder from "@/lib/guestFolder";
import * as contacts from "@/lib/contacts";
import * as cleaning from "@/lib/cleaning";
import * as offers from "@/lib/offers";
import { DEFAULT_REVIEW_SUBJECT, DEFAULT_REVIEW_TEXT, saveReviewSettings } from "@/lib/reviews";
import { withCodes } from "@/lib/confirmation";
import { canSee, PAGES, PAGE_KEYS, type PageKey, type Role } from "@/lib/permissions";
import { BLOCKING_STATUSES, bookingPath, normalizeSalutation, STATUS_LABEL, type BookingExtra, type BookingStatus, type ExtraUnit, type PaymentStatus, type RateUnit } from "@/lib/types";

// Textareas send CRLF line breaks; keep plain \n everywhere (PDF fonts cannot encode \r).
const str = (fd: FormData, k: string, max = 2000) => String(fd.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const int = (fd: FormData, k: string, fallback = 0) => {
  const v = Math.trunc(Number(fd.get(k)));
  return isFinite(v) ? v : fallback;
};
const refreshAll = () => revalidatePath("/", "layout");
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(e);
/** BCC for "Kopie an das Team": the team addresses (Einstellungen), else the signed-in user. */
const teamCopy = (fallback: string) => invoices.teamEmails().join(", ") || fallback;

// --- Login & password ------------------------------------------------------------------
export type FormState = { error?: string; fieldErrors?: Record<string, string>; ok?: string };

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "unknown").split(",")[0].trim();
}
const passwordProblem = (pw: string, repeat: string) =>
  pw.length < MIN_PASSWORD ? `Das Passwort muss mindestens ${MIN_PASSWORD} Zeichen haben.` : pw !== repeat ? "Die beiden Passwörter stimmen nicht überein." : null;

export async function login(_prev: FormState, fd: FormData): Promise<FormState> {
  const ip = await clientIp();
  const email = str(fd, "email", 200).toLowerCase();
  // 5 failed attempts per IP or per account in 15 minutes.
  if (isBlocked(`login-ip:${ip}`, 5, 15) || isBlocked(`login-user:${email}`, 5, 15)) {
    return { error: "Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen oder das Passwort zurücksetzen." };
  }
  const user = await checkCredentials(email, String(fd.get("password") ?? ""));
  if (!user) {
    recordHit(`login-ip:${ip}`);
    recordHit(`login-user:${email}`);
    return { error: "E-Mail oder Passwort ist falsch." };
  }
  await startSession(user.id);
  // Staff without the overview start on their first page.
  redirect(PAGES.find((p) => canSee(user, p.key))?.href ?? "/einstellungen");
}

export async function logout() {
  await endSession();
  redirect("/login");
}

export async function requestPasswordReset(_prev: FormState, fd: FormData): Promise<FormState> {
  const ip = await clientIp();
  const email = str(fd, "email", 200).toLowerCase();
  // Same answer whether or not the account exists, so nobody can probe for emails.
  const done: FormState = { ok: "Falls ein Konto mit dieser E-Mail-Adresse existiert, haben wir einen Link zum Zurücksetzen geschickt. Bitte auch im Spam-Ordner nachsehen." };
  if (!email) return { error: "Bitte E-Mail-Adresse angeben." };
  if (isBlocked(`reset-ip:${ip}`, 5, 15) || isBlocked(`reset-user:${email}`, 3, 60)) return done;
  recordHit(`reset-ip:${ip}`);
  recordHit(`reset-user:${email}`);

  const reset = createResetToken(email);
  if (reset) {
    try {
      const link = `${appUrl()}/passwort-neu?token=${reset.token}`;
      await sendMail({ to: reset.user.email, ...resetEmail(reset.user.name, link) });
    } catch (err) {
      console.error("[auth] Passwort-Mail konnte nicht gesendet werden:", err);
      return { error: "Die E-Mail konnte gerade nicht gesendet werden. Bitte später erneut versuchen." };
    }
  }
  return done;
}

export async function setNewPassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password, String(fd.get("repeat") ?? ""));
  if (problem) return { error: problem };
  if (!(await resetPassword(str(fd, "token", 200), password))) {
    return { error: "Der Link ist abgelaufen oder wurde schon benutzt. Bitte einen neuen anfordern." };
  }
  redirect("/login?neu=1");
}

export async function changePasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireAuth();
  const next = String(fd.get("password") ?? "");
  const problem = passwordProblem(next, String(fd.get("repeat") ?? ""));
  if (problem) return { error: problem };
  if ((await changePassword(user.id, String(fd.get("current") ?? ""), next)) === "wrong") return { error: "Das aktuelle Passwort ist falsch." };
  // All sessions were ended (also on other devices); start a fresh one here.
  await startSession(user.id);
  return { ok: "Passwort geändert. Andere Geräte wurden abgemeldet." };
}

// --- Bookings --------------------------------------------------------------------------
const STATUSES: BookingStatus[] = ["request", "option", "confirmed", "declined", "cancelled"];
const PAYMENTS: PaymentStatus[] = ["open", "partial", "paid"];
const EXTRA_UNITS: ExtraUnit[] = ["once", "night", "person", "person_night", "use"];

function parseExtras(raw: string): BookingExtra[] {
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .map((e) => ({
        extraId: e.extraId == null ? null : Number(e.extraId),
        name: String(e.name ?? "").slice(0, 120),
        unit: EXTRA_UNITS.includes(e.unit) ? e.unit : "once",
        priceCents: Math.max(0, Math.round(Number(e.priceCents) || 0)),
        quantity: Math.min(999, Math.max(1, Math.trunc(Number(e.quantity) || 1))),
      }))
      .filter((e) => e.name);
  } catch {
    return [];
  }
}

function readBooking(fd: FormData): { input: repo.BookingInput; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const status = str(fd, "status") as BookingStatus;
  const payment = str(fd, "paymentStatus") as PaymentStatus;
  const aptRaw = str(fd, "apartmentId");
  const input: repo.BookingInput = {
    status: STATUSES.includes(status) ? status : "request",
    apartmentId: aptRaw ? Number(aptRaw) : null,
    arrival: str(fd, "arrival", 10),
    departure: str(fd, "departure", 10),
    guests: int(fd, "guests", 1),
    salutation: normalizeSalutation(str(fd, "salutation", 10)),
    firstName: str(fd, "firstName", 80),
    lastName: str(fd, "lastName", 80),
    company: str(fd, "company", 120),
    email: str(fd, "email", 200),
    phone: str(fd, "phone", 60),
    message: str(fd, "message"),
    source: str(fd, "source", 60),
    inquiryType: str(fd, "inquiryType", 30),
    priceOverrideCents: str(fd, "priceOverride") ? parseMoney(fd.get("priceOverride")) : null,
    depositCents: parseMoney(fd.get("deposit")) ?? 0,
    paymentStatus: PAYMENTS.includes(payment) ? payment : "open",
    paidCents: parseMoney(fd.get("paid")) ?? 0,
    notes: str(fd, "notes", 5000),
    billingAddress: str(fd, "billingAddress", 500),
    vatId: str(fd, "vatId", 40).replace(/\s+/g, "").toUpperCase(),
    accessCodes: str(fd, "accessCodes", 1000).replace(/\r\n?/g, "\n"),
    extras: parseExtras(String(fd.get("extras") ?? "[]")),
  };

  if (!isIsoDate(input.arrival)) errors.arrival = "Bitte ein gültiges Anreisedatum angeben.";
  if (!isIsoDate(input.departure)) errors.departure = "Bitte ein gültiges Abreisedatum angeben.";
  else if (!errors.arrival && nightsBetween(input.arrival, input.departure) <= 0) errors.departure = "Die Abreise muss nach der Anreise liegen.";
  if (input.guests < 1 || input.guests > 50) errors.guests = "Bitte Personenzahl angeben.";
  if (!input.firstName && !input.lastName && !input.company) errors.lastName = "Bitte Name oder Firma angeben.";
  if (!input.email) errors.email = "Bitte E-Mail-Adresse angeben.";
  else if (!validEmail(input.email)) errors.email = "Diese E-Mail-Adresse sieht nicht vollständig aus.";
  if (!input.phone) errors.phone = "Bitte Telefonnummer angeben.";
  else if (input.phone.replace(/\D/g, "").length < 6) errors.phone = "Bitte eine vollständige Telefonnummer angeben.";
  if (str(fd, "priceOverride") && input.priceOverrideCents == null) errors.priceOverride = "Bitte einen gültigen Betrag angeben.";
  if (BLOCKING_STATUSES.includes(input.status) && !input.apartmentId) errors.apartmentId = "Für eine bestätigte oder reservierte Buchung bitte ein Quartier wählen.";
  if (input.apartmentId && !repo.listApartments().some((a) => a.id === input.apartmentId)) errors.apartmentId = "Unbekanntes Quartier.";
  return { input, errors };
}

const conflictText = (c: repo.Conflict[]) =>
  "Das Quartier ist in diesem Zeitraum belegt: " + c.map((x) => `${x.label} (${formatDate(x.start)}–${formatDate(x.end)})`).join(", ");

export async function saveBooking(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const id = int(fd, "id");
  const { input, errors } = readBooking(fd);
  if (Object.keys(errors).length) return { error: "Bitte die markierten Felder prüfen.", fieldErrors: errors };

  if (input.apartmentId && BLOCKING_STATUSES.includes(input.status)) {
    const conflicts = repo.findConflicts(input.apartmentId, input.arrival, input.departure, id || undefined);
    if (conflicts.length) return { error: conflictText(conflicts), fieldErrors: { apartmentId: "Belegt" } };
  }

  let bookingId = id;
  if (id) {
    const before = repo.getBooking(id);
    if (!before) return { error: "Diese Buchung gibt es nicht mehr." };
    const statusNote = before.status !== input.status ? ` · Status: ${STATUS_LABEL[before.status]} → ${STATUS_LABEL[input.status]}` : "";
    repo.updateBooking(id, input, `Buchung bearbeitet${statusNote}`);
  } else {
    bookingId = repo.createBooking(input, `Angelegt als „${STATUS_LABEL[input.status]}“`);
  }
  refreshAll();
  // "Speichern & Angebot senden": the booking is saved either way; a failed send is shown on the booking page.
  if (str(fd, "intent") === "offer") {
    let result = "angebot=gesendet";
    try {
      await offers.sendOffer(bookingId);
    } catch (err) {
      console.error("[angebot] Versand fehlgeschlagen:", err);
      result = `angebotFehler=${encodeURIComponent((err as Error).message)}`;
    }
    refreshAll();
    redirect(`${bookingPath({ id: bookingId, status: input.status })}?gespeichert=1&${result}#angebot`);
  }
  redirect(`${bookingPath({ id: bookingId, status: input.status })}?gespeichert=1`);
}

// ---------------------------------------------------------------------------
// Inline editing on the booking page: one action per card.

const GONE: FormState = { error: "Diese Buchung gibt es nicht mehr." };
const CHECK = "Bitte die Angaben prüfen.";
const isClosed = (s: BookingStatus) => s === "declined" || s === "cancelled";

/** Aufenthalt & Quartiere: dates for all parts of a request, Quartier and persons per part. */
export async function saveStayAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const b = repo.getBooking(int(fd, "id"));
  if (!b) return GONE;
  const arrival = str(fd, "arrival", 10);
  const departure = str(fd, "departure", 10);
  const errors: Record<string, string> = {};
  if (!isIsoDate(arrival)) errors.arrival = "Bitte ein gültiges Anreisedatum angeben.";
  if (!isIsoDate(departure)) errors.departure = "Bitte ein gültiges Abreisedatum angeben.";
  else if (!errors.arrival && nightsBetween(arrival, departure) <= 0) errors.departure = "Die Abreise muss nach der Anreise liegen.";

  const members = repo.groupMembers(b);
  const memberIds = new Set(members.map((m) => m.id));
  const apartments = repo.listApartments();
  const parts = new Set(fd.getAll("part").map(Number));
  const plan = members.map((m, i) => {
    // Single booking: plain field names. Group: one row per part (closed parts have none and only get the dates).
    const single = members.length === 1;
    const has = single || parts.has(m.id);
    const aptRaw = has ? str(fd, single ? "apartmentId" : `apt_${m.id}`) : "";
    return {
      m, n: i + 1,
      apartmentId: has ? (aptRaw ? Number(aptRaw) : null) : m.apartmentId,
      guests: has ? int(fd, single ? "guests" : `guests_${m.id}`, 0) : m.guests,
    };
  });
  for (const p of plan) {
    const what = members.length > 1 ? `Teil ${p.n}: ` : "";
    if (p.guests < 1 || p.guests > 50) errors[`guests${p.n}`] = `${what}Bitte Personenzahl angeben (1 bis 50).`;
    if (p.apartmentId && !apartments.some((a) => a.id === p.apartmentId)) errors[`apt${p.n}`] = `${what}Unbekanntes Quartier.`;
    if (BLOCKING_STATUSES.includes(p.m.status) && !p.apartmentId) errors[`apt${p.n}`] = `${what}Für eine bestätigte oder reservierte Buchung bitte ein Quartier wählen.`;
    if (!isClosed(p.m.status) && p.apartmentId && plan.some((o) => o !== p && o.apartmentId === p.apartmentId && !isClosed(o.m.status)))
      errors.dup = "Ein Quartier ist in mehreren Teilen gewählt. Jedes Quartier nur einmal.";
  }
  if (Object.keys(errors).length) return { error: CHECK, fieldErrors: errors };
  for (const p of plan) {
    if (!p.apartmentId || !BLOCKING_STATUSES.includes(p.m.status)) continue;
    const conflicts = repo.findConflicts(p.apartmentId, arrival, departure, p.m.id).filter((c) => !(c.kind === "booking" && memberIds.has(c.id)));
    if (conflicts.length) return { error: (members.length > 1 ? `Teil ${p.n}: ` : "") + conflictText(conflicts) };
  }

  transaction(db(), () => {
    for (const p of plan) {
      const m = p.m;
      if (m.arrival === arrival && m.departure === departure && m.apartmentId === p.apartmentId && m.guests === p.guests) continue;
      const apt = apartments.find((a) => a.id === p.apartmentId);
      const what = [
        m.arrival !== arrival || m.departure !== departure ? `${formatDate(arrival)}–${formatDate(departure)}` : "",
        m.guests !== p.guests ? `${p.guests} Pers.` : "",
        m.apartmentId !== p.apartmentId ? (apt ? apt.name : "Quartier entfernt") : "",
      ].filter(Boolean).join(", ");
      repo.updateBooking(m.id, { ...repo.toInput(m), arrival, departure, apartmentId: p.apartmentId, guests: p.guests }, `Aufenthalt geändert: ${what}`);
    }
  });
  refreshAll();
  return { ok: "Gespeichert." };
}

/** Gast: contact data goes to every part of the request, internal notes only to this one. */
export async function saveGuestAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const b = repo.getBooking(int(fd, "id"));
  if (!b) return GONE;
  const guest = {
    salutation: normalizeSalutation(str(fd, "salutation", 10)),
    firstName: str(fd, "firstName", 80),
    lastName: str(fd, "lastName", 80),
    company: str(fd, "company", 120),
    inquiryType: str(fd, "inquiryType", 30),
    email: str(fd, "email", 200),
    phone: str(fd, "phone", 60),
    vatId: str(fd, "vatId", 40).replace(/\s+/g, "").toUpperCase(),
    source: str(fd, "source", 60),
    message: str(fd, "message"),
    billingAddress: str(fd, "billingAddress", 500),
  };
  const errors: Record<string, string> = {};
  if (!guest.firstName && !guest.lastName && !guest.company) errors.lastName = "Bitte Name oder Firma angeben.";
  if (!guest.email) errors.email = "Bitte E-Mail-Adresse angeben.";
  else if (!validEmail(guest.email)) errors.email = "Diese E-Mail-Adresse sieht nicht vollständig aus.";
  if (!guest.phone) errors.phone = "Bitte Telefonnummer angeben.";
  else if (guest.phone.replace(/\D/g, "").length < 6) errors.phone = "Bitte eine vollständige Telefonnummer angeben.";
  if (Object.keys(errors).length) return { error: CHECK, fieldErrors: errors };

  const notes = str(fd, "notes", 5000);
  transaction(db(), () => {
    for (const m of repo.groupMembers(b)) {
      repo.updateBooking(m.id, { ...repo.toInput(m), ...guest, notes: m.id === b.id ? notes : m.notes }, "Gastdaten geändert");
    }
  });
  refreshAll();
  return { ok: "Gespeichert." };
}

/** Zusatzleistungen of one booking (in a group: of this part). */
export async function saveExtrasAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const b = repo.getBooking(int(fd, "id"));
  if (!b) return GONE;
  repo.updateBooking(b.id, { ...repo.toInput(b), extras: parseExtras(String(fd.get("extras") ?? "[]")) }, "Zusatzleistungen geändert");
  refreshAll();
  return { ok: "Gespeichert." };
}

/** Preis & Zahlung of one booking (in a group: of this part). */
export async function savePriceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const b = repo.getBooking(int(fd, "id"));
  if (!b) return GONE;
  const overrideRaw = str(fd, "priceOverride");
  const priceOverrideCents = overrideRaw ? parseMoney(overrideRaw) : null;
  if (overrideRaw && priceOverrideCents == null) return { error: "Bitte einen gültigen Übernachtungspreis angeben." };
  const payment = str(fd, "paymentStatus") as PaymentStatus;
  const paid = parseMoney(fd.get("paid"));
  const deposit = parseMoney(fd.get("deposit"));
  if (str(fd, "paid") && paid == null) return { error: "Bitte einen gültigen Betrag bei „Bezahlt“ angeben." };
  if (str(fd, "deposit") && deposit == null) return { error: "Bitte einen gültigen Betrag bei „Kaution“ angeben." };
  repo.updateBooking(b.id, {
    ...repo.toInput(b),
    priceOverrideCents,
    paymentStatus: PAYMENTS.includes(payment) ? payment : b.paymentStatus,
    paidCents: paid ?? 0,
    depositCents: deposit ?? 0,
  }, "Preis / Zahlung geändert");
  refreshAll();
  return { ok: "Gespeichert." };
}

/** Zugangscodes of one booking (sent with the booking confirmation). */
export async function saveCodesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const b = repo.getBooking(int(fd, "id"));
  if (!b) return GONE;
  const accessCodes = str(fd, "accessCodes", 1000);
  repo.updateBooking(b.id, { ...repo.toInput(b), accessCodes }, accessCodes ? "Zugangscodes geändert" : "Zugangscodes entfernt");
  refreshAll();
  return { ok: "Gespeichert." };
}

/**
 * Sends the offer for a request. From the request list (with the Quartier picked there)
 * or from the booking page (with the edited text).
 */
export async function sendOfferAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireBookings();
  const id = int(fd, "id");
  const booking = repo.getBooking(id);
  if (!booking) return { error: "Diese Anfrage gibt es nicht mehr." };
  if (booking.status !== "request") return { error: "Ein Angebot kann nur für offene Anfragen gesendet werden." };
  const aptRaw = str(fd, "apartmentId");
  if (aptRaw && Number(aptRaw) !== booking.apartmentId) {
    const apt = repo.listApartments().find((a) => a.id === Number(aptRaw));
    if (!apt) return { error: "Unbekanntes Quartier." };
    repo.updateBooking(id, { ...repo.toInput(booking), apartmentId: apt.id }, `Quartier für das Angebot zugeteilt: ${apt.name}`);
  }
  const to = str(fd, "to", 200);
  if (to && !validEmail(to)) return { error: "Bitte eine gültige Empfänger-Adresse angeben." };
  try {
    const r = await offers.sendOffer(id, {
      to: to || undefined,
      subject: str(fd, "subject", 200) || undefined,
      text: str(fd, "text", 5000) || undefined,
      bcc: fd.get("copy") === "on" ? teamCopy(user.email) : undefined,
    });
    refreshAll();
    return { ok: `Angebot an ${r.to} gesendet.` };
  } catch (err) {
    console.error("[angebot] Versand fehlgeschlagen:", err);
    refreshAll();
    return { error: `Angebot nicht gesendet: ${(err as Error).message}` };
  }
}

// --- Several Quartiere in one request (booking groups, see Booking.groupId) ------------------
const groupLead = (id: number) => {
  const b = repo.getBooking(id);
  return b ? offers.offerLead(b) : null;
};

/** Adds one more Quartier (a linked request with the same guest and dates) to the request. */
export async function addGroupMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const lead = groupLead(int(fd, "id"));
  if (!lead || lead.status !== "request") return { error: "Quartiere können nur bei offenen Anfragen hinzugefügt werden." };
  if (repo.groupMembers(lead).length >= 10) return { error: "Mehr als 10 Quartiere pro Anfrage sind nicht möglich." };
  repo.addGroupMember(lead.id, 1);
  refreshAll();
  return { ok: "Weiteres Quartier hinzugefügt. Bitte unten ein Quartier zuteilen." };
}

/** Splits the request into as many Quartiere as the guest asked for, with the persons spread over them. */
export async function splitGroupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const lead = groupLead(int(fd, "id"));
  if (!lead || lead.status !== "request") return { error: "Nur bei offenen Anfragen möglich." };
  const have = repo.groupMembers(lead).length;
  const want = Math.min(10, Math.max(lead.rooms, int(fd, "rooms", lead.rooms)));
  if (want <= have) return { ok: "Die Anfrage hat bereits so viele Quartiere." };
  repo.splitIntoGroup(lead.id, want);
  refreshAll();
  return { ok: `Die Anfrage hat jetzt ${want} Quartiere. Bitte jedem ein Quartier zuteilen.` };
}

export async function removeGroupMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const b = repo.getBooking(int(fd, "id"));
  if (!b || b.status !== "request") return { error: "Nur offene Anfragen können entfernt werden." };
  try {
    repo.removeGroupMember(b.id);
  } catch (err) {
    return { error: (err as Error).message };
  }
  refreshAll();
  return { ok: "Quartier aus der Anfrage entfernt." };
}

/** Confirm or decline all open Quartiere of a group at once (e.g. after the guest accepted). */
export async function groupStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const lead = groupLead(int(fd, "id"));
  const status = str(fd, "status") as BookingStatus;
  if (!lead || !["confirmed", "declined"].includes(status)) return { error: "Aktion nicht möglich." };
  const open = repo.groupMembers(lead).filter((m) => m.status === "request" || m.status === "option");
  if (!open.length) return { error: "In dieser Anfrage ist nichts mehr offen." };
  if (status === "confirmed") {
    const used = new Set<number>();
    for (const m of open) {
      if (!m.apartmentId) return { error: "Bitte zuerst jedem Teil der Anfrage ein Quartier zuteilen." };
      if (used.has(m.apartmentId)) return { error: "Ein Quartier ist doppelt gewählt." };
      used.add(m.apartmentId);
      const conflicts = repo.findConflicts(m.apartmentId, m.arrival, m.departure, m.id);
      if (conflicts.length) return { error: conflictText(conflicts) };
    }
  }
  const apts = new Map(repo.listApartments().map((a) => [a.id, a.name]));
  for (const m of open) {
    repo.setBookingStatus(m.id, status, m.apartmentId, `Status: ${STATUS_LABEL[m.status]} → ${STATUS_LABEL[status]}${status === "confirmed" ? ` (${apts.get(m.apartmentId as number)})` : ""}`);
  }
  refreshAll();
  return { ok: `${open.length} ${open.length === 1 ? "Quartier" : "Quartiere"}: ${STATUS_LABEL[status]}` };
}

export async function saveOfferSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("einstellungen");
  offers.saveOfferSettings({
    subject: str(fd, "subject", 200) || offers.DEFAULT_OFFER_SUBJECT,
    text: str(fd, "text", 5000).replace(/\r\n?/g, "\n") || offers.DEFAULT_OFFER_TEXT,
    validDays: Math.min(60, Math.max(1, int(fd, "validDays", 7))),
  });
  refreshAll();
  return { ok: "Gespeichert. Gilt für alle neuen Angebote." };
}

/** Quick status changes from lists and the detail page (accept, reserve, decline, cancel). */
export async function changeStatus(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const id = int(fd, "id");
  const status = str(fd, "status") as BookingStatus;
  const booking = repo.getBooking(id);
  if (!booking || !STATUSES.includes(status)) return { error: "Aktion nicht möglich." };

  const aptRaw = str(fd, "apartmentId");
  const apartmentId = aptRaw ? Number(aptRaw) : booking.apartmentId;
  if (BLOCKING_STATUSES.includes(status)) {
    if (!apartmentId) return { error: "Bitte zuerst ein Quartier wählen." };
    const conflicts = repo.findConflicts(apartmentId, booking.arrival, booking.departure, id);
    if (conflicts.length) return { error: conflictText(conflicts) };
  }
  const apt = repo.listApartments().find((a) => a.id === apartmentId);
  repo.setBookingStatus(id, status, apartmentId, `Status: ${STATUS_LABEL[booking.status]} → ${STATUS_LABEL[status]}${apt && BLOCKING_STATUSES.includes(status) ? ` (${apt.name})` : ""}`);
  refreshAll();
  return { ok: `Status geändert: ${STATUS_LABEL[status]}` };
}

export async function addNote(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const id = int(fd, "id");
  const text = str(fd, "text", 1000);
  if (!text || !repo.getBooking(id)) return {};
  repo.addEvent(id, `Notiz: ${text}`);
  refreshAll();
  return { ok: "Notiz gespeichert" };
}

/** Booking confirmation to the guest, with the access codes and the guest folder. */
export async function sendConfirmationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireBookings();
  const id = int(fd, "id");
  const booking = repo.getBooking(id);
  if (!booking) return { error: "Diese Buchung gibt es nicht mehr." };
  if (booking.status !== "confirmed") return { error: "Eine Bestätigung kann nur für bestätigte Buchungen gesendet werden." };
  if (!booking.accessCodes.trim()) return { error: "Bitte zuerst die Zugangscodes in der Buchung eintragen (Karte „Zugangscodes“)." };
  const to = str(fd, "to", 200);
  const subject = str(fd, "subject", 200);
  const text = str(fd, "text", 5000);
  if (!validEmail(to)) return { error: "Bitte eine gültige Empfänger-Adresse angeben." };
  if (!subject || !text) return { error: "Bitte Betreff und Text ausfüllen." };

  const attachFolder = fd.get("guestFolder") === "on";
  const folder = attachFolder ? guestFolder.readGuestFolder() : null;
  if (attachFolder && !folder) return { error: "Es ist keine Gästemappe hinterlegt (Einstellungen)." };

  const mail = withCodes(text, booking.accessCodes.trim());
  const issuer = invoices.getIssuer();
  try {
    await sendMail({
      to,
      bcc: fd.get("copy") === "on" ? teamCopy(user.email) : undefined,
      replyTo: issuer.email || undefined,
      subject,
      text: mail.plain,
      html: guestMailHtml(mail.body, { boxes: mail.boxes }),
      logo: true,
      attachments: folder ? [{ filename: guestFolder.GUEST_FOLDER_FILENAME, content: folder, contentType: "application/pdf" }] : [],
    });
  } catch (err) {
    console.error("[bestaetigung] Versand fehlgeschlagen:", err);
    return { error: `Die E-Mail konnte nicht gesendet werden: ${(err as Error).message}` };
  }
  repo.markConfirmationSent(id, `Buchungsbestätigung an ${to} gesendet${folder ? " (mit Gästemappe)" : ""}`);
  refreshAll();
  return { ok: `Buchungsbestätigung an ${to} gesendet.` };
}

export async function removeBooking(fd: FormData) {
  await requireAdmin();
  const booking = repo.getBooking(int(fd, "id"));
  repo.deleteBooking(int(fd, "id"));
  refreshAll();
  redirect(booking?.status === "request" ? "/anfragen?geloescht=1" : "/buchungen?tab=all&geloescht=1");
}

/** Deletes the ticked bookings or requests (e.g. all test entries before going live). */
export async function deleteBookingsAction(fd: FormData) {
  await requireAdmin();
  const ids = fd.getAll("id").map((v) => Math.trunc(Number(v))).filter((n) => n > 0);
  const n = ids.length ? repo.deleteBookings(ids) : 0;
  refreshAll();
  const back = str(fd, "back", 200);
  const base = back.startsWith("/") && !back.startsWith("//") ? back : "/buchungen";
  redirect(`${base}${base.includes("?") ? "&" : "?"}geloescht=${n}`);
}

// --- Availability (blocks) -------------------------------------------------------------------
export async function addBlockAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("verfuegbarkeit");
  const apartmentIds = fd.getAll("apartmentId").map(Number).filter(Boolean);
  const start = str(fd, "start", 10);
  const lastNight = str(fd, "end", 10);
  if (!apartmentIds.length) return { error: "Bitte mindestens ein Quartier wählen." };
  if (!isIsoDate(start) || !isIsoDate(lastNight) || lastNight < start) return { error: "Bitte einen gültigen Zeitraum angeben." };
  // The form asks for the last blocked day; stored as exclusive end.
  const end = new Date(Date.parse(lastNight) + 86_400_000).toISOString().slice(0, 10);
  for (const apartmentId of apartmentIds) repo.addBlock({ apartmentId, start, end, reason: str(fd, "reason", 200) });
  refreshAll();
  return { ok: "Zeitraum gesperrt." };
}

export async function deleteBlockAction(fd: FormData) {
  await requirePage("verfuegbarkeit");
  repo.deleteBlock(int(fd, "id"));
  refreshAll();
}

// --- Apartments & prices -----------------------------------------------------------------
export async function saveApartmentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("preise");
  const id = int(fd, "id");
  const name = str(fd, "name", 80);
  if (!name) return { error: "Bitte einen Namen angeben." };
  const color = /^#[0-9a-f]{6}$/i.test(str(fd, "color")) ? str(fd, "color") : "#2563eb";
  repo.saveApartment({
    id: id || undefined,
    name,
    color,
    maxGuests: Math.max(1, int(fd, "maxGuests", 2)),
    minNights: Math.max(1, int(fd, "minNights", 1)),
    active: fd.get("active") === "on",
    sort: int(fd, "sort"),
    notes: str(fd, "notes", 1000),
  });

  refreshAll();
  return { ok: "Gespeichert." };
}

/** Price tiers of one apartment, or the standard tiers (empty apartmentId). They come as parallel arrays. */
export async function saveRatesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("preise");
  const raw = str(fd, "apartmentId");
  const apartmentId = raw ? Number(raw) : null;
  if (apartmentId != null && !repo.listApartments().some((a) => a.id === apartmentId)) return { error: "Unbekanntes Quartier." };
  const labels = fd.getAll("rateLabel").map(String);
  const mins = fd.getAll("rateMin").map(Number);
  const prices = fd.getAll("ratePrice");
  const units = fd.getAll("rateUnit").map(String);
  const perPerson = fd.getAll("ratePerPerson").map(String);
  const rates = labels
    .map((label, i) => ({
      label: label.trim().slice(0, 60),
      minNights: Math.max(1, Math.trunc(mins[i] || 1)),
      priceCents: parseMoney(prices[i]),
      unit: (units[i] === "month" ? "month" : "night") as RateUnit,
      perPerson: perPerson[i] === "1",
    }))
    .filter((r): r is typeof r & { priceCents: number } => r.priceCents != null);
  if (apartmentId == null && rates.length === 0) return { error: "Die Standardpreise brauchen mindestens eine Stufe." };
  repo.replaceRates(apartmentId, rates);
  refreshAll();
  return { ok: apartmentId == null ? "Standardpreise gespeichert." : rates.length ? "Eigene Preise gespeichert." : "Eigene Preise entfernt – es gelten die Standardpreise." };
}

export async function addSeasonAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("preise");
  const start = str(fd, "start", 10);
  const lastNight = str(fd, "end", 10);
  const price = parseMoney(fd.get("price"));
  if (!isIsoDate(start) || !isIsoDate(lastNight) || lastNight < start) return { error: "Bitte einen gültigen Zeitraum angeben." };
  if (price == null) return { error: "Bitte einen Preis angeben." };
  const end = new Date(Date.parse(lastNight) + 86_400_000).toISOString().slice(0, 10);
  const apt = str(fd, "apartmentId");
  repo.addSeason({ apartmentId: apt ? Number(apt) : null, label: str(fd, "label", 60) || "Saison", start, end, priceCents: price });
  refreshAll();
  return { ok: "Saisonpreis hinzugefügt." };
}

export async function deleteSeasonAction(fd: FormData) {
  await requirePage("preise");
  repo.deleteSeason(int(fd, "id"));
  refreshAll();
}

export async function saveExtraAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("preise");
  const name = str(fd, "name", 120);
  const price = parseMoney(fd.get("price"));
  const unit = str(fd, "unit") as ExtraUnit;
  if (!name) return { error: "Bitte einen Namen angeben." };
  if (price == null) return { error: "Bitte einen gültigen Preis angeben." };
  repo.saveExtra({
    id: int(fd, "id") || undefined,
    name,
    description: str(fd, "description", 300),
    priceCents: price,
    unit: EXTRA_UNITS.includes(unit) ? unit : "once",
    active: fd.get("active") === "on",
    sort: int(fd, "sort"),
  });
  refreshAll();
  return { ok: "Gespeichert." };
}

export async function deleteExtraAction(fd: FormData) {
  await requirePage("preise");
  repo.deleteExtra(int(fd, "id"));
  refreshAll();
}

export async function saveSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("einstellungen");
  const deposit = parseMoney(fd.get("defaultDeposit"));
  if (deposit == null) return { error: "Bitte einen gültigen Betrag angeben." };
  const review = str(fd, "googleReviewUrl", 500);
  if (review && !/^https:\/\/[^\s]+$/.test(review)) return { error: "Der Bewertungslink muss mit https:// beginnen." };
  const access = str(fd, "accessSystemUrl", 500);
  if (access && !/^https?:\/\/[^\s]+$/.test(access)) return { error: "Der Link zum Zugangssystem muss mit https:// beginnen." };
  repo.setSetting("default_deposit_cents", String(deposit));
  repo.setSetting("google_review_url", review);
  repo.setSetting("access_system_url", access);
  const team = str(fd, "teamEmails", 500).split(/[\s,;]+/).filter(Boolean);
  const badTeam = team.find((e) => !validEmail(e));
  if (badTeam) return { error: `Die Team-Adresse „${badTeam}“ sieht nicht vollständig aus.` };
  repo.setSetting("team_emails", team.join(", "));
  const signature = str(fd, "mailSignature", 1000);
  repo.setSetting("mail_signature", signature === repo.DEFAULT_MAIL_SIGNATURE ? "" : signature);
  refreshAll();
  return { ok: "Gespeichert." };
}

export async function saveReviewSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("einstellungen");
  const enabled = fd.get("enabled") === "on";
  const subject = str(fd, "subject", 200) || DEFAULT_REVIEW_SUBJECT;
  const text = str(fd, "text", 5000).replace(/\r\n?/g, "\n") || DEFAULT_REVIEW_TEXT;
  if (enabled && !repo.googleReviewUrl()) return { error: "Bitte zuerst oben den Google-Bewertungslink eintragen." };
  saveReviewSettings({ enabled, subject, text });
  refreshAll();
  return { ok: enabled ? "Gespeichert. Gäste bekommen die Bewertungsanfrage am Tag nach der Abreise." : "Gespeichert. Die automatische Bewertungsanfrage ist aus." };
}

export async function saveCleaningSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("einstellungen");
  const recipients = cleaning.parseRecipients(str(fd, "recipients", 1000));
  const bad = cleaning.invalidRecipients(recipients);
  if (bad.length) return { error: `Ungültige E-Mail-Adresse: ${bad.join(", ")}` };
  const enabled = fd.get("enabled") === "on";
  if (enabled && !recipients.length) return { error: "Bitte mindestens eine E-Mail-Adresse angeben." };
  cleaning.saveCleaningSettings({ enabled, recipients, fromHour: Math.min(20, Math.max(5, int(fd, "fromHour", 8))) });
  refreshAll();
  return { ok: enabled ? "Gespeichert. Am Abreisetag geht automatisch ein Reinigungsauftrag raus." : "Gespeichert. Automatische Reinigungsaufträge sind aus." };
}

export async function sendCleaningJobAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireBookings();
  const id = int(fd, "id");
  const booking = repo.getBooking(id);
  if (!booking) return { error: "Diese Buchung gibt es nicht mehr." };
  const { recipients } = cleaning.getCleaningSettings();
  try {
    await cleaning.sendCleaningJob(id, recipients);
  } catch (err) {
    return { error: `Nicht gesendet: ${(err as Error).message}` };
  }
  refreshAll();
  return { ok: `Reinigungsauftrag an ${recipients.join(", ")} gesendet.` };
}

// --- Guest folder ---------------------------------------------------------------------------
export async function uploadGuestFolderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("einstellungen");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine PDF-Datei auswählen." };
  if (file.size > guestFolder.GUEST_FOLDER_MAX_BYTES) return { error: "Die Datei ist zu groß (höchstens 10 MB)." };
  const problem = guestFolder.saveGuestFolder(Buffer.from(await file.arrayBuffer()));
  if (problem) return { error: problem };
  refreshAll();
  return { ok: "Gästemappe gespeichert. Sie hängt ab jetzt an jeder Buchungsbestätigung." };
}

export async function deleteGuestFolderAction() {
  await requireAdmin();
  guestFolder.deleteGuestFolder();
  refreshAll();
}

// --- Invoices ------------------------------------------------------------------------------
const VAT_RATES = [0, 7, 19];

export async function createInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("rechnungen");
  const bookingId = int(fd, "bookingId");
  const booking = repo.getBooking(bookingId);
  if (!booking) return { error: "Diese Buchung gibt es nicht mehr." };

  const descriptions = fd.getAll("lineDescription").map((v) => String(v).trim().slice(0, 500));
  const amounts = fd.getAll("lineAmount");
  const rates = fd.getAll("lineVat").map(Number);
  const lines = descriptions
    .map((description, i) => ({ description, amountCents: parseMoney(amounts[i]), vatRate: VAT_RATES.includes(rates[i]) ? rates[i] : 0 }))
    .filter((l) => l.description || l.amountCents);
  if (!lines.length) return { error: "Die Rechnung braucht mindestens eine Position." };
  if (lines.some((l) => !l.description || l.amountCents == null)) return { error: "Bitte bei jeder Position Beschreibung und Betrag angeben." };

  const recipient = str(fd, "recipient", 600);
  const recipientEmail = str(fd, "recipientEmail", 200);
  const issueDate = str(fd, "issueDate", 10);
  const dueDate = str(fd, "dueDate", 10);
  const serviceStart = str(fd, "serviceStart", 10);
  const serviceEnd = str(fd, "serviceEnd", 10);
  if (!recipient) return { error: "Bitte den Rechnungsempfänger angeben." };
  if (recipientEmail && !validEmail(recipientEmail)) return { error: "Die E-Mail-Adresse sieht nicht vollständig aus." };
  if (!isIsoDate(issueDate) || !isIsoDate(dueDate)) return { error: "Bitte Rechnungsdatum und Zahlungsziel angeben." };
  if ((serviceStart && !isIsoDate(serviceStart)) || (serviceEnd && !isIsoDate(serviceEnd))) return { error: "Bitte einen gültigen Leistungszeitraum angeben." };

  const inv = invoices.createInvoice({
    bookingId,
    recipient,
    recipientEmail,
    issueDate,
    dueDate,
    serviceStart,
    serviceEnd,
    lines: lines as { description: string; amountCents: number; vatRate: number }[],
    paidBeforeCents: parseMoney(fd.get("paidBefore")) ?? 0,
    note: str(fd, "note", 2000),
  });
  if (fd.get("saveAddress") === "on") {
    // Keep the address lines (without the name/company lines) on the booking for next time.
    const nameLines = new Set([booking.company, `${booking.firstName} ${booking.lastName}`.trim()].filter(Boolean));
    repo.setBillingAddress(bookingId, recipient.split("\n").filter((l) => !nameLines.has(l.trim()) && !l.trim().startsWith(invoices.VAT_ID_LABEL)).join("\n"));
  }
  repo.addEvent(bookingId, `Rechnung ${inv.number} erstellt (${formatMoney(inv.totalCents)})`);
  refreshAll();
  redirect(`/rechnungen/${inv.id}?neu=1`);
}

export async function sendInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePage("rechnungen");
  const inv = invoices.getInvoice(int(fd, "id"));
  if (!inv) return { error: "Diese Rechnung gibt es nicht mehr." };
  const to = str(fd, "to", 200);
  const subject = str(fd, "subject", 200);
  const text = str(fd, "text", 5000);
  if (!validEmail(to)) return { error: "Bitte eine gültige Empfänger-Adresse angeben." };
  if (!subject || !text) return { error: "Bitte Betreff und Text ausfüllen." };
  const taxBcc = invoices.getInvoiceSettings().bcc;
  const bcc = [fd.get("copy") === "on" ? teamCopy(user.email) : "", fd.get("taxCopy") === "on" ? taxBcc : ""].filter(Boolean);
  try {
    const pdf = await invoices.renderInvoicePdf(inv);
    await sendMail({
      to,
      bcc: bcc.length ? bcc.join(", ") : undefined,
      replyTo: inv.issuer.email || undefined,
      subject,
      text: text + reviewText(repo.googleReviewUrl()),
      html: guestMailHtml(text, { reviewUrl: repo.googleReviewUrl() }),
      logo: true,
      attachments: [{ filename: `Rechnung-${inv.number}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" }],
    });
  } catch (err) {
    console.error("[rechnung] Versand fehlgeschlagen:", err);
    return { error: `Die E-Mail konnte nicht gesendet werden: ${(err as Error).message}` };
  }
  invoices.markInvoiceSent(inv.id, to);
  if (inv.bookingId) repo.addEvent(inv.bookingId, `Rechnung ${inv.number} per E-Mail an ${to} gesendet`);
  refreshAll();
  return { ok: `Rechnung an ${to} gesendet.` };
}

/** Test invoices only (see invoices.deleteInvoice). */
export async function deleteInvoiceAction(fd: FormData) {
  await requireAdmin();
  const inv = invoices.getInvoice(int(fd, "id"));
  if (inv) {
    invoices.deleteInvoice(inv.id);
    if (inv.bookingId && repo.getBooking(inv.bookingId)) repo.addEvent(inv.bookingId, `Rechnung ${inv.number} gelöscht`);
  }
  refreshAll();
  redirect("/rechnungen?geloescht=1");
}

export async function invoiceStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("rechnungen");
  const inv = invoices.getInvoice(int(fd, "id"));
  const status = str(fd, "status");
  if (!inv || !["issued", "paid", "cancelled"].includes(status)) return { error: "Aktion nicht möglich." };
  invoices.setInvoiceStatus(inv.id, status as "issued" | "paid" | "cancelled");
  const booking = inv.bookingId ? repo.getBooking(inv.bookingId) : null;
  if (booking) {
    if (status === "paid") {
      // Record the payment on the booking too.
      const paid = Math.max(booking.paidCents, inv.totalCents);
      repo.setBookingPayment(booking.id, paid, paid >= booking.totalCents ? "paid" : "partial", `Rechnung ${inv.number} als bezahlt markiert`);
    } else {
      repo.addEvent(booking.id, status === "cancelled" ? `Rechnung ${inv.number} storniert` : `Rechnung ${inv.number} wieder auf „offen“ gesetzt`);
    }
  }
  refreshAll();
  return { ok: status === "paid" ? "Als bezahlt markiert." : status === "cancelled" ? "Rechnung storniert." : "Wieder offen." };
}

export async function saveInvoiceSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("einstellungen");
  const vat = (k: string, fallback: number) => (VAT_RATES.includes(int(fd, k, fallback)) ? int(fd, k, fallback) : fallback);
  const email = str(fd, "email", 200);
  if (email && !validEmail(email)) return { error: "Die E-Mail-Adresse sieht nicht vollständig aus." };
  const bcc = str(fd, "bcc", 200);
  if (bcc && !validEmail(bcc)) return { error: "Die Adresse für die Rechnungskopie sieht nicht vollständig aus." };
  invoices.saveIssuer({
    name: str(fd, "name", 120),
    owner: str(fd, "owner", 120),
    address: str(fd, "address", 300),
    phone: str(fd, "phone", 60),
    email,
    website: str(fd, "website", 120),
    taxNumber: str(fd, "taxNumber", 40),
    vatId: str(fd, "vatId", 40),
    bank: str(fd, "bank", 80),
    iban: str(fd, "iban", 40).replace(/\s+/g, " ").toUpperCase(),
    bic: str(fd, "bic", 20).toUpperCase(),
    smallBusiness: fd.get("smallBusiness") === "on",
  });
  invoices.saveInvoiceSettings({
    prefix: str(fd, "prefix", 12).replace(/[^\w-]/g, ""),
    dueDays: Math.min(90, Math.max(0, int(fd, "dueDays", 14))),
    vatAccommodation: vat("vatAccommodation", 7),
    vatExtras: vat("vatExtras", 19),
    note: str(fd, "note", 1000),
    bcc,
  });
  refreshAll();
  return { ok: "Rechnungsdaten gespeichert." };
}

// --- Promotional emails ---------------------------------------------------------------------------
export async function sendCampaignAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePage("werbung");
  const subject = str(fd, "subject", 200);
  const body = str(fd, "body", 10000);
  const mode = str(fd, "mode");
  if (!subject || !body) return { error: "Bitte Betreff und Text ausfüllen." };
  const ctaLabel = str(fd, "ctaLabel", 60);
  const ctaUrl = str(fd, "ctaUrl", 500);
  if (ctaLabel && !/^(https:\/\/|mailto:|tel:)[^\s]+$/.test(ctaUrl)) return { error: "Der Button-Link muss mit https://, mailto: oder tel: beginnen." };
  const cta = ctaLabel && ctaUrl ? { label: ctaLabel, url: ctaUrl } : null;

  if (mode === "test") {
    try {
      await sendMail(camp.campaignMail(`[Test] ${subject}`, body, { email: user.email, firstName: user.name.split(" ")[0] ?? "", name: user.name }, cta, subject));
    } catch (err) {
      return { error: `Testmail fehlgeschlagen: ${(err as Error).message}` };
    }
    return { ok: `Testmail an ${user.email} gesendet. So sieht sie für Ihre Gäste aus.` };
  }

  const chosen = new Set(fd.getAll("email").map((e) => String(e).toLowerCase()));
  const recipients = camp.listRecipients(fd.get("onlyPast") === "1").filter((r) => chosen.has(r.email));
  if (!recipients.length) return { error: "Bitte mindestens einen Empfänger auswählen." };
  camp.createCampaign(subject, body, user.email, recipients, cta);
  camp.kickCampaigns();
  revalidatePath("/werbung");
  return { ok: `Versand gestartet: ${recipients.length} E-Mail${recipients.length === 1 ? "" : "s"}. Der Fortschritt steht unten bei „Bisherige Werbemails“.` };
}

export async function importContactsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("werbung");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine CSV-Datei auswählen." };
  if (file.size > 5 * 1024 * 1024) return { error: "Die Datei ist zu groß (höchstens 5 MB)." };
  if (/\.xlsx?$/i.test(file.name)) return { error: "Bitte die Liste in Excel als CSV speichern (Datei → Speichern unter → CSV UTF-8) und diese Datei hochladen." };
  const r = contacts.importContactsCsv(Buffer.from(await file.arrayBuffer()));
  if (r.error) return { error: r.error };
  revalidatePath("/werbung");
  const parts = [`${r.added} neu`, `${r.updated} aktualisiert`];
  if (r.skipped) parts.push(`${r.skipped} übersprungen (ohne gültige E-Mail-Adresse)`);
  return { ok: `Gästeliste importiert: ${parts.join(", ")}.` };
}

export async function deleteContactAction(fd: FormData) {
  await requireAdmin();
  contacts.deleteContact(int(fd, "id"));
  revalidatePath("/werbung");
}

export async function deleteCampaignAction(fd: FormData) {
  await requireAdmin();
  camp.deleteCampaign(int(fd, "id"));
  revalidatePath("/werbung");
}

export async function deleteContactsAction() {
  await requireAdmin();
  contacts.deleteAllContacts();
  revalidatePath("/werbung");
}

export async function stopCampaignAction(fd: FormData) {
  await requirePage("werbung");
  camp.stopCampaign(int(fd, "id"));
  revalidatePath("/werbung");
}

export async function optOutAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requirePage("werbung");
  const email = str(fd, "email", 200).toLowerCase();
  if (!validEmail(email)) return { error: "Bitte eine gültige E-Mail-Adresse angeben." };
  camp.addOptOut(email, "manuell");
  revalidatePath("/werbung");
  return { ok: `${email} bekommt keine Werbemails mehr.` };
}

export async function removeOptOutAction(fd: FormData) {
  await requirePage("werbung");
  camp.removeOptOut(str(fd, "email", 200));
  revalidatePath("/werbung");
}

// --- Users (administrators only) -----------------------------------------------------------
function readUser(fd: FormData) {
  const role: Role = str(fd, "role") === "editor" ? "editor" : "admin";
  const pages = fd.getAll("pages").map(String).filter((p): p is PageKey => (PAGE_KEYS as string[]).includes(p));
  return { email: str(fd, "email", 200).toLowerCase(), name: str(fd, "name", 80), role, pages };
}

async function sendInvite(id: number, token: string): Promise<string | null> {
  const u = getUser(id);
  if (!u) return "Benutzer nicht gefunden.";
  try {
    await sendMail({ to: u.email, ...inviteEmail(u.name, u.email, `${appUrl()}/passwort-neu?token=${token}`), logo: true });
    return null;
  } catch (err) {
    console.error("[benutzer] Einladung konnte nicht gesendet werden:", err);
    return (err as Error).message;
  }
}

export async function saveUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const id = int(fd, "id");
  const u = readUser(fd);
  if (!validEmail(u.email)) return { error: "Bitte eine gültige E-Mail-Adresse angeben." };
  if (u.role === "editor" && !u.pages.length) return { error: "Bitte mindestens eine Seite freigeben." };

  if (!id) {
    const r = createUser(u);
    if (r === "exists") return { error: "Für diese E-Mail-Adresse gibt es schon einen Benutzer." };
    const problem = await sendInvite(r.id, r.token);
    refreshAll();
    return problem
      ? { error: `Benutzer angelegt, aber die Einladung wurde nicht gesendet: ${problem}. Später über „Einladung erneut senden“ nachholen.` }
      : { ok: `Benutzer angelegt. ${u.email} bekommt eine E-Mail, um das Passwort festzulegen.` };
  }
  if (id === me.id && u.role !== "admin") return { error: "Sie können sich nicht selbst die Administrator-Rechte entziehen." };
  const r = updateUser(id, u);
  if (r === "exists") return { error: "Für diese E-Mail-Adresse gibt es schon einen Benutzer." };
  if (r === "last-admin") return { error: "Es muss mindestens ein Administrator bleiben." };
  refreshAll();
  return { ok: "Gespeichert." };
}

export async function resendInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const id = int(fd, "id");
  const problem = await sendInvite(id, newInvite(id));
  return problem ? { error: `Nicht gesendet: ${problem}` } : { ok: "Einladung gesendet (7 Tage gültig)." };
}

export async function deleteUserAction(fd: FormData) {
  const me = await requireAdmin();
  const id = int(fd, "id");
  if (id !== me.id) removeUser(id); // removeUser keeps the last administrator
  refreshAll();
}
