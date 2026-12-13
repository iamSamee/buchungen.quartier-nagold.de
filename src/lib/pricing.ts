/**
 * Price calculation. Pure functions, used for the live preview in the browser and
 * for the stored total on the server, so both always agree.
 */
import { addDays, nightsBetween } from "./dates";
import type { BookingExtra, ExtraUnit, Rate, Season } from "./types";

export const DAYS_PER_MONTH = 30;

export function formatMoney(cents: number | null | undefined): string {
  if (cents == null || !isFinite(cents)) return "–";
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
}

/** Accepts "62", "62,50", "1.180,00", "1180.5". Returns cents or null. */
export function parseMoney(input: unknown): number | null {
  let s = String(input ?? "").trim().replace(/\s|€/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
export const centsToInput = (cents: number | null | undefined) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/** The price tiers of an apartment: its own, or else the standard tiers (apartmentId null). None while unassigned. */
export function ratesFor(rates: Rate[], apartmentId: number | null): Rate[] {
  if (apartmentId == null) return [];
  const own = rates.filter((r) => r.apartmentId === apartmentId);
  return own.length ? own : rates.filter((r) => r.apartmentId == null);
}

/** VAT contained in a gross amount. */
export const vatOfGross = (grossCents: number, rate: number) => (rate > 0 ? Math.round((grossCents * rate) / (100 + rate)) : 0);

/** The tier that applies to a stay: the one with the highest minimum length that is still reached. */
export function pickRate(rates: Rate[], nights: number): Rate | null {
  if (rates.length === 0) return null;
  const sorted = [...rates].sort((a, b) => a.minNights - b.minNights);
  return sorted.filter((r) => r.minNights <= nights).pop() ?? sorted[0];
}

export function extraMultiplier(unit: ExtraUnit, nights: number, guests: number): number {
  switch (unit) {
    case "night":
      return nights;
    case "person":
      return guests;
    case "person_night":
      return guests * nights;
    default:
      return 1;
  }
}

export type PriceLine = { label: string; cents: number };
export type Quote = {
  nights: number;
  rate: Rate | null;
  accommodationCents: number;
  calculatedAccommodationCents: number;
  extrasCents: number;
  totalCents: number;
  lines: PriceLine[];
  overridden: boolean;
};

export function calculateQuote(input: {
  arrival: string;
  departure: string;
  guests: number;
  apartmentId: number | null;
  rates: Rate[];
  seasons: Season[];
  extras: BookingExtra[];
  priceOverrideCents?: number | null;
}): Quote {
  const nights = Math.max(0, nightsBetween(input.arrival, input.departure));
  const guests = Math.max(1, input.guests || 1);
  const rates = ratesFor(input.rates, input.apartmentId);
  const rate = nights > 0 ? pickRate(rates, nights) : null;
  const lines: PriceLine[] = [];
  let calculated = 0;

  if (rate) {
    const factor = rate.perPerson ? guests : 1;
    const who = rate.perPerson ? ` × ${guests} Pers.` : "";
    if (rate.unit === "month") {
      calculated = Math.round(((rate.priceCents * nights) / DAYS_PER_MONTH) * factor);
      lines.push({ label: `${rate.label || "Monatspreis"}: ${formatMoney(rate.priceCents)} × ${nights}/${DAYS_PER_MONTH} Monat${who}`, cents: calculated });
    } else {
      // Nightly: seasonal prices replace the base price for the nights they cover.
      const seasons = input.seasons.filter((s) => s.apartmentId === null || s.apartmentId === input.apartmentId);
      const groups = new Map<string, { price: number; count: number }>();
      for (let i = 0; i < nights; i++) {
        const night = addDays(input.arrival, i);
        const season = seasons.find((s) => s.start <= night && night < s.end);
        const key = season ? season.label || "Saison" : rate.label || "Grundpreis";
        const price = season ? season.priceCents : rate.priceCents;
        const g = groups.get(`${key}|${price}`) ?? { price, count: 0 };
        g.count++;
        groups.set(`${key}|${price}`, g);
      }
      for (const [key, g] of groups) {
        const cents = g.price * g.count * factor;
        calculated += cents;
        lines.push({ label: `${key.split("|")[0]}: ${g.count} × ${formatMoney(g.price)}${who}`, cents });
      }
    }
  }

  const overridden = input.priceOverrideCents != null;
  const accommodation = overridden ? (input.priceOverrideCents as number) : calculated;
  // A manual price replaces the calculated lines (otherwise the guest would see both).
  if (overridden) lines.splice(0, lines.length, { label: "Übernachtung", cents: accommodation });

  let extrasCents = 0;
  for (const e of input.extras) {
    const cents = e.priceCents * e.quantity * extraMultiplier(e.unit, nights, guests);
    extrasCents += cents;
    lines.push({ label: `${e.name}${e.quantity > 1 ? ` (${e.quantity}×)` : ""}`, cents });
  }

  return {
    nights,
    rate,
    accommodationCents: accommodation,
    calculatedAccommodationCents: calculated,
    extrasCents,
    totalCents: accommodation + extrasCents,
    lines,
    overridden,
  };
}
