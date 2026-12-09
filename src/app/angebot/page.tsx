import { formatDate } from "@/lib/dates";
import { checkOfferLink, INVALID_LINK, offerBox } from "@/lib/offers";
import { greeting } from "@/lib/types";
import { AnswerForm } from "./AnswerForm";

export const metadata = { title: "Ihr Angebot", robots: { index: false } };

/** Opened from the buttons in the offer email (signed link, no login). */
export default async function OfferPage({ searchParams }: { searchParams: Promise<{ b?: string; t?: string; a?: string }> }) {
  const { b = "", t = "", a = "" } = await searchParams;
  const link = checkOfferLink(b, t);
  return (
    <main className="login">
      <div className="card login-card" style={{ maxWidth: 480 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Quartier Nagold" width={180} height={140} className="login-logo" />
        {link.state === "invalid" ? (
          <p className="alert alert-error" style={{ marginTop: 16 }}>{INVALID_LINK}</p>
        ) : (
          <>
            <h1>Ihr Angebot</h1>
            <p className="muted">{greeting(link.booking)}, hier noch einmal die Details:</p>
            <table className="offer-table">
              <tbody>
                {offerBox(link.offer).box.rows?.map((r, i) => (
                  <tr key={i} className={r.strong ? "total" : undefined}><td>{r.label}</td><td className="num">{r.value}</td></tr>
                ))}
              </tbody>
            </table>
            {link.state === "open" && (
              <>
                <p className="muted small">Gültig bis {formatDate(link.offer.validUntil)}. Mit „Annehmen“ buchen Sie verbindlich.</p>
                <AnswerForm b={b} t={t} initial={a === "ablehnen" ? "decline" : "accept"} />
              </>
            )}
            {link.state === "answered" && (
              <p className="alert alert-success" style={{ marginTop: 16 }}>
                {link.booking.offerResponse === "declined" || link.booking.status === "declined"
                  ? "Sie haben dieses Angebot abgelehnt."
                  : link.booking.status === "confirmed"
                    ? "Sie haben dieses Angebot angenommen. Ihre Buchung ist bestätigt."
                    : "Sie haben auf dieses Angebot bereits geantwortet. Vielen Dank!"}
              </p>
            )}
            {link.state === "expired" && (
              <p className="alert alert-warning" style={{ marginTop: 16 }}>Dieses Angebot ist am {formatDate(link.offer.validUntil)} abgelaufen. Bitte kontaktieren Sie uns, wir erstellen Ihnen gern ein neues.</p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
