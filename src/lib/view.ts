/** View helpers shared by server pages (server only). */
import "server-only";
import { addDays, formatDateShort, todayIso } from "./dates";
import { findConflicts, guestName, pendingOffers, listApartments, listBlocks, listBookingsInRange, listExtras, listRates, listSeasons } from "./repo";
import type { AptAvailability } from "@/components/StatusActions";
import type { Occupied } from "@/components/BookingEditor";

export function availabilityFor(arrival: string, departure: string, ignoreId?: number): AptAvailability[] {
  return listApartments(true).map((a) => ({
    id: a.id,
    name: a.name,
    color: a.color,
    maxGuests: a.maxGuests,
    notes: a.notes,
    busy: findConflicts(a.id, arrival, departure, ignoreId).map((c) => `${c.label} (${formatDateShort(c.start)}–${formatDateShort(c.end)})`),
    // Open offers do not block the Quartier; whoever accepts first gets it.
    offered: pendingOffers(a.id, arrival, departure, ignoreId).map((b) => guestName(b)),
  }));
}

/** Everything the booking editor needs (small: only a handful of apartments). */
export function editorData() {
  const today = todayIso();
  const occupied: Occupied[] = [
    ...listBookingsInRange(addDays(today, -400), addDays(today, 3 * 365), ["option", "confirmed"])
      .filter((b) => b.apartmentId)
      .map((b) => ({ apartmentId: b.apartmentId as number, start: b.arrival, end: b.departure, label: `${b.ref} · ${guestName(b)}`, bookingId: b.id })),
    ...listBlocks().map((x) => ({ apartmentId: x.apartmentId, start: x.start, end: x.end, label: x.reason || "Gesperrt", bookingId: null })),
  ];
  return { apartments: listApartments(), rates: listRates(), seasons: listSeasons(), catalog: listExtras(true), occupied };
}
