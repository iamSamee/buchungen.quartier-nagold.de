import { requireAuth } from "@/lib/auth";
import { addDays, isIsoDate } from "@/lib/dates";
import { getSetting } from "@/lib/repo";
import { editorData } from "@/lib/view";
import { BookingEditor } from "@/components/BookingEditor";
import { PageHead } from "@/components/ui";
import type { BookingStatus } from "@/lib/types";

export const metadata = { title: "Neue Buchung" };

export default async function NewBookingPage({ searchParams }: { searchParams: Promise<{ apt?: string; from?: string; status?: string }> }) {
  await requireAuth();
  const sp = await searchParams;
  const data = editorData();
  const apt = data.apartments.find((a) => a.id === Number(sp.apt));
  const arrival = isIsoDate(sp.from) ? sp.from : "";
  const minNights = apt?.minNights ?? data.apartments[0]?.minNights ?? 1;
  const status: BookingStatus = sp.status === "request" ? "request" : "confirmed";

  return (
    <>
      <PageHead title={status === "request" ? "Anfrage erfassen" : "Neue Buchung"} subtitle="Zum Beispiel eine telefonische Buchung oder eine Anfrage per E-Mail." />
      <BookingEditor
        {...data}
        booking={{
          status,
          apartmentId: apt?.id ?? null,
          arrival,
          departure: arrival ? addDays(arrival, minNights) : "",
          guests: Math.min(2, apt?.maxGuests ?? 2),
          firstName: "", lastName: "", company: "", email: "", phone: "", message: "",
          source: "", inquiryType: "",
          priceOverrideCents: null,
          depositCents: Number(getSetting("default_deposit_cents", "0")) || 0,
          paymentStatus: "open",
          paidCents: 0,
          notes: "",
          billingAddress: "",
          vatId: "",
          accessCodes: "",
          extras: [],
        }}
      />
    </>
  );
}
