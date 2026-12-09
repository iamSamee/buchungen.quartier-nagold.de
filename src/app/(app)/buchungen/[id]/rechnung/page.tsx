import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { draftFromBooking, getIssuer, missingIssuerFields } from "@/lib/invoices";
import { getBooking, guestName } from "@/lib/repo";
import { InvoiceForm } from "@/components/InvoiceForm";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Rechnung erstellen" };

export default async function NewInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("rechnungen");
  const id = Number((await params).id);
  const booking = getBooking(id);
  const draft = draftFromBooking(id);
  if (!booking || !draft) notFound();
  const issuer = getIssuer();
  return (
    <>
      <PageHead title="Rechnung erstellen" subtitle={`${guestName(booking)} · ${booking.ref}`} />
      <InvoiceForm draft={draft} smallBusiness={issuer.smallBusiness} missing={missingIssuerFields(issuer)} />
    </>
  );
}
