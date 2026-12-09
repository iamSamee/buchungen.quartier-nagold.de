import { notFound } from "next/navigation";
import { requireBookings } from "@/lib/auth";
import { getBooking, guestName } from "@/lib/repo";
import { editorData } from "@/lib/view";
import { BookingEditor } from "@/components/BookingEditor";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Buchung bearbeiten" };

export default async function EditBookingPage({ params }: { params: Promise<{ id: string }> }) {
  await requireBookings();
  const booking = getBooking(Number((await params).id));
  if (!booking) notFound();
  return (
    <>
      <PageHead title={`${guestName(booking)} bearbeiten`} subtitle={booking.ref} />
      <BookingEditor {...editorData()} booking={booking} />
    </>
  );
}
