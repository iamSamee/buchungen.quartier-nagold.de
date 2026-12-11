/**
 * Intake for new requests from outside (e.g. the website's inquiry form).
 *
 *   POST /api/anfragen
 *   Authorization: Bearer <INTAKE_API_KEY>
 *   Content-Type: application/json
 *
 * Accepts the same field names the website already sends to its /api/anfrage
 * (arrivalDate, departureDate, guests, rooms, firstName, lastName, company,
 * phone, email, message, inquiryType, source) plus optional vatId and salutation
 * ("Herr" / "Frau"). Phone and
 * email are required. Creates a booking with status "Anfrage". Disabled while
 * INTAKE_API_KEY is empty.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { isIsoDate, nightsBetween } from "@/lib/dates";
import { createBooking, getSetting, setRooms, splitIntoGroup } from "@/lib/repo";
import { normalizeSalutation } from "@/lib/types";

const json = (status: number, body: unknown) => Response.json(body, { status });
const hash = (v: string) => createHash("sha256").update(v).digest();

function authorized(request: Request): boolean {
  const key = process.env.INTAKE_API_KEY ?? "";
  if (key.length < 16) return false;
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return timingSafeEqual(hash(given), hash(key));
}

export async function POST(request: Request) {
  if (!authorized(request)) return json(401, { success: false, error: "unauthorized" });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch {
    return json(400, { success: false, error: "invalid_json" });
  }

  const s = (k: string, max = 2000) => String(body[k] ?? "").trim().slice(0, max);
  const arrival = s("arrivalDate", 10);
  const departure = s("departureDate", 10);
  if (!isIsoDate(arrival) || !isIsoDate(departure) || nightsBetween(arrival, departure) <= 0) {
    return json(422, { success: false, error: "invalid_dates" });
  }
  const email = s("email", 200);
  const phone = s("phone", 60);
  const contactErrors: Record<string, string> = {};
  if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email)) contactErrors.email = "required";
  if (phone.replace(/\D/g, "").length < 6) contactErrors.phone = "required";
  if (Object.keys(contactErrors).length) return json(422, { success: false, error: "missing_contact", errors: contactErrors });

  const guests = Math.min(50, Math.max(1, Math.trunc(Number(body.guests)) || 1));
  const rooms = Math.max(1, Math.trunc(Number(body.rooms)) || 1);

  const id = createBooking(
    {
      status: "request",
      apartmentId: null,
      arrival,
      departure,
      guests,
      salutation: normalizeSalutation(s("salutation", 10) || s("anrede", 10)),
      firstName: s("firstName", 80),
      lastName: s("lastName", 80),
      company: s("company", 120),
      email,
      phone,
      message: s("message"),
      source: s("source", 60) || "website",
      inquiryType: s("inquiryType", 30),
      priceOverrideCents: null,
      depositCents: Number(getSetting("default_deposit_cents", "0")) || 0,
      paymentStatus: "open",
      paidCents: 0,
      notes: "",
      billingAddress: "",
      vatId: s("vatId", 40).replace(/\s+/g, "").toUpperCase(),
      accessCodes: "",
      extras: [],
    },
    rooms > 1 ? `Anfrage über die Website eingegangen (${rooms} Quartiere)` : "Anfrage über die Website eingegangen",
  );
  if (rooms > 1) {
    // Several Quartiere: split right away into one linked request per Quartier (see Booking.groupId).
    setRooms(id, rooms);
    splitIntoGroup(id, rooms);
  }
  return json(201, { success: true, id });
}

export function GET() {
  return json(405, { success: false, error: "method_not_allowed" });
}
