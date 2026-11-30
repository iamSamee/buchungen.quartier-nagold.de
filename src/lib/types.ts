/** Shared types (browser + server). Money is always stored in cents. */

export type BookingStatus = "request" | "option" | "confirmed" | "declined" | "cancelled";
export type PaymentStatus = "open" | "partial" | "paid";
export type RateUnit = "night" | "month";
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
  apartmentId: number;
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
  createdAt: string;
  updatedAt: string;
  extras: BookingExtra[];
};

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
