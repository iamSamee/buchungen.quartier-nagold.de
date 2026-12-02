import { formatDate, formatDateTime } from "@/lib/dates";
import { verifyDone } from "@/lib/cleaning";
import { getBooking, listApartments } from "@/lib/repo";
import { DoneForm } from "./DoneForm";

export const metadata = { title: "Reinigung erledigt" };

/** Opened from the cleaning email. Shows only the Quartier and the date, no guest data. */
export default async function CleaningDonePage({ searchParams }: { searchParams: Promise<{ b?: string; t?: string }> }) {
  const { b = "", t = "" } = await searchParams;
  const id = verifyDone(b, t);
  const booking = id ? getBooking(id) : null;
  const apartment = booking ? listApartments().find((a) => a.id === booking.apartmentId)?.name ?? "Quartier" : "";
  return (
    <main className="login">
      <div className="card login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Quartier Nagold" width={180} height={140} className="login-logo" />
        {booking ? (
          <>
            <h1>{apartment} reinigen</h1>
            <p className="muted">Abreise am {formatDate(booking.departure)}</p>
            {booking.cleaningDoneAt ? (
              <p className="alert alert-success" style={{ marginTop: 16 }}>✓ Schon als erledigt gemeldet ({formatDateTime(booking.cleaningDoneAt)}).</p>
            ) : (
              <DoneForm b={b} t={t} apartment={apartment} />
            )}
          </>
        ) : (
          <p className="alert alert-error" style={{ marginTop: 16 }}>Dieser Link ist ungültig oder unvollständig.</p>
        )}
      </div>
    </main>
  );
}
