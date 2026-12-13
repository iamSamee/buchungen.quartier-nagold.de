/** Shared types (browser + server). Money is always stored in cents. */

export type BookingStatus = "request" | "option" | "confirmed" | "declined" | "cancelled";
export type PaymentStatus = "open" | "partial" | "paid";
export type RateUnit = "night" | "month";
export type Salutation = "" | "Herr" | "Frau";
export const SALUTATIONS: Salutation[] = ["Herr", "Frau"];

/**
 * Greeting line for emails: "Sehr geehrte Frau Muster", "Sehr geehrter Herr Muster",
 * or "Guten Tag Max Muster" / "Guten Tag" when the salutation or name is unknown.
 */
export function greeting(p: { salutation?: string; firstName?: string; lastName?: string }): string {
  const last = (p.lastName ?? "").trim();
  if ((p.salutation === "Herr" || p.salutation === "Frau") && last) {
    return `Sehr geehrte${p.salutation === "Herr" ? "r" : ""} ${p.salutation} ${last}`;
  }
  const name = `${p.firstName ?? ""} ${last}`.trim();
  return name ? `Guten Tag ${name}` : "Guten Tag";
}

/** "Herr", "Hr.", "Mr" → Herr; "Frau", "Fr.", "Ms", "Mrs" → Frau; anything else → "". */
export function normalizeSalutation(v: unknown): Salutation {
  const s = String(v ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (["herr", "hr", "mr", "herrn"].includes(s)) return "Herr";
  if (["frau", "fr", "ms", "mrs"].includes(s)) return "Frau";
  return "";
}

export type ExtraUnit = "once" | "night" | "person" | "person_night" | "use";

export type Apartment = {
  id: number;
  name: string;
  color: string;
  maxGuests: number;
  minNights: number;
  active: boolean;
  sort: number;
  notes: string;
};

export type Rate = {
  id: number;
  apartmentId: number | null; // null = standard price for all apartments
  label: string;
  minNights: number;
  priceCents: number;
  unit: RateUnit;
  perPerson: boolean;
};

/** Optional seasonal price: overrides the nightly base for nights inside the range. */
export type Season = {
  id: number;
  apartmentId: number | null; // null = all apartments
  label: string;
  start: string;
  end: string; // exclusive
  priceCents: number; // per night (per person if the matching rate is per person)
};

export type Extra = {
  id: number;
  name: string;
  description: string;
  priceCents: number;
  unit: ExtraUnit;
  active: boolean;
  sort: number;
};

export type Block = {
  id: number;
  apartmentId: number;
  start: string;
  end: string; // exclusive (first free day)
  reason: string;
};

export type BookingExtra = {
  extraId: number | null;
  name: string;
  unit: ExtraUnit;
  priceCents: number;
  quantity: number;
};

export type Booking = {
  id: number;
  ref: string;
  status: BookingStatus;
  apartmentId: number | null;
  arrival: string;
  departure: string;
  guests: number;
  salutation: Salutation;
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  phone: string;
  message: string;
  source: string;
  inquiryType: string;
  priceOverrideCents: number | null;
  depositCents: number;
  paymentStatus: PaymentStatus;
  paidCents: number;
  notes: string;
  billingAddress: string;
  /** VAT ID of a business guest (USt-IdNr.), printed on invoices. */
  vatId: string;
  /** Door / key box codes, entered by hand for each booking; sent in the booking confirmation. */
  accessCodes: string;
  confirmationSentAt: string | null;
  cleaningNotifiedAt: string | null;
  cleaningDoneAt: string | null;
  /** Offer sent to the guest (email with accept / decline buttons). */
  offerSentAt: string | null;
  offer: OfferSnapshot | null;
  offerResponse: OfferResponse;
  offerRespondedAt: string | null;
  /**
   * Group = one request for several Quartiere (e.g. a company needs 4). Every Quartier is its own
   * booking (calendar, cleaning, access codes stay per Quartier); all of them carry the id of the
   * first one (the lead) here. The lead holds the offer for the whole group. null = no group.
   */
  groupId: number | null;
  /** Number of Quartiere the guest asked for (website form). */
  rooms: number;
  createdAt: string;
  updatedAt: string;
  extras: BookingExtra[];
};

/** The guest's answer to an offer. */
export type OfferResponse = "" | "accepted" | "declined";

/** What the guest was offered, stored when the offer is sent (the booking may change later). */
export type OfferSnapshot = {
  apartmentId: number;
  apartment: string;
  arrival: string;
  departure: string;
  guests: number;
  lines: { label: string; cents: number }[];
  totalCents: number;
  depositCents: number;
  validUntil: string; // ISO date, last day the offer can be accepted
  /** Group offers: one entry per Quartier (then apartment lists all names, totals are sums). */
  items?: OfferItem[];
};
export type OfferItem = {
  /** Extras of this Quartier (label and amount), listed below it in the offer. */
  extras?: { label: string; cents: number }[];
  bookingId: number;
  apartmentId: number;
  apartment: string;
  guests: number;
  lines: { label: string; cents: number }[];
  totalCents: number;
  depositCents: number;
};

/** Requests (open or declined) live under "Anfragen"; everything that became a booking under "Buchungen". */
export const bookingPath = (b: Pick<Booking, "id" | "status">) =>
  `/${b.status === "request" || b.status === "declined" ? "anfragen" : "buchungen"}/${b.id}`;

/** Members of a group other than the lead do not show up on their own on the Anfragen page. */
export const isGroupMember = (b: Pick<Booking, "id" | "groupId">) => b.groupId != null && b.groupId !== b.id;

/** Where a request stands; used for the columns on the Anfragen page. */
export type RequestStage = "new" | "offered" | "accepted";
export function requestStage(b: Pick<Booking, "offerSentAt" | "offerResponse">): RequestStage {
  if (b.offerResponse === "accepted") return "accepted";
  return b.offerSentAt ? "offered" : "new";
}

export type BookingEvent = { id: number; bookingId: number; at: string; text: string };

export const STATUS_LABEL: Record<BookingStatus, string> = {
  request: "Anfrage",
  option: "Reserviert",
  confirmed: "Bestätigt",
  declined: "Abgelehnt",
  cancelled: "Storniert",
};

export const PAYMENT_LABEL: Record<PaymentStatus, string> = { open: "Offen", partial: "Teilweise bezahlt", paid: "Bezahlt" };

export const EXTRA_UNIT_LABEL: Record<ExtraUnit, string> = {
  once: "pauschal",
  night: "pro Nacht",
  person: "pro Person",
  person_night: "pro Person & Nacht",
  use: "je Nutzung",
};

export const RATE_UNIT_LABEL: Record<RateUnit, string> = { night: "pro Nacht", month: "pro Monat" };

/** Statuses that occupy the apartment in the calendar. */
export const BLOCKING_STATUSES: BookingStatus[] = ["option", "confirmed"];

// --- Invoices -------------------------------------------------------------------------
export type InvoiceStatus = "issued" | "paid" | "cancelled";
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { issued: "Offen", paid: "Bezahlt", cancelled: "Storniert" };

/** One invoice line. Amounts are gross (incl. VAT), as the prices in the app. */
export type InvoiceLine = { description: string; amountCents: number; vatRate: number };

/** Sender data printed on every invoice (snapshot stored with each invoice). */
export type Issuer = {
  name: string;
  owner: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  taxNumber: string;
  vatId: string;
  bank: string;
  iban: string;
  bic: string;
  smallBusiness: boolean; // § 19 UStG: no VAT shown
};

export type Invoice = {
  id: number;
  number: string;
  bookingId: number | null;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  serviceStart: string;
  serviceEnd: string;
  recipient: string;
  recipientEmail: string;
  lines: InvoiceLine[];
  totalCents: number;
  paidBeforeCents: number;
  note: string;
  issuer: Issuer;
  sentAt: string | null;
  sentTo: string;
  paidAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
};
