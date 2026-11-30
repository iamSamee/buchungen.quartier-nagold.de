import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { formatDate, formatDateTime, nightsBetween, nightsLabel } from "@/lib/dates";
import { formatMoney, calculateQuote } from "@/lib/pricing";
import { guestName, listBookings, listRates, listSeasons } from "@/lib/repo";
import { availabilityFor } from "@/lib/view";
import { PageHead } from "@/components/ui";
import { StatusActions } from "@/components/StatusActions";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Anfragen" };

const TYPE_LABEL: Record<string, string> = { private: "Privat", company: "Firma", longstay: "Langzeit" };

export default async function RequestsPage() {
  await requireAuth();
  const requests = listBookings("requests");
  const rates = listRates();
  const seasons = listSeasons();

  return (
    <>
      <PageHead
        title="Anfragen"
        subtitle={requests.length ? `${requests.length} offene ${requests.length === 1 ? "Anfrage" : "Anfragen"}, neueste zuerst` : "Keine offenen Anfragen"}
        actions={<Link href="/buchungen/neu?status=request" className="btn"><Icon name="plus" size={16} /> Anfrage erfassen</Link>}
      />

      {requests.length === 0 && (
        <div className="card empty">
          Alles erledigt. Neue Anfragen von der Website oder per Telefon erscheinen hier.
          <div style={{ marginTop: 12 }}>
            <Link href="/buchungen?tab=cancelled">Abgelehnte Anfragen ansehen</Link>
          </div>
        </div>
      )}

      <div className="stack">
        {requests.map((b) => {
          const nights = nightsBetween(b.arrival, b.departure);
          const apartments = availabilityFor(b.arrival, b.departure, b.id);
          const quotes = apartments.map((a) => calculateQuote({ ...b, apartmentId: a.id, rates, seasons, extras: [] }).totalCents).filter((c) => c > 0);
          return (
            <article key={b.id} className="card request-card">
              <div>
                <div className="row">
                  <Link href={`/buchungen/${b.id}`} style={{ fontWeight: 650, fontSize: 16, color: "var(--text)" }}>{guestName(b)}</Link>
                  {b.company && b.firstName && <span className="muted">· {b.company}</span>}
                  {b.inquiryType && <span className="badge">{TYPE_LABEL[b.inquiryType] ?? b.inquiryType}</span>}
                  <span className="spacer" />
                  <span className="muted small" title="Eingegangen">{formatDateTime(b.createdAt)}</span>
                </div>
                <div className="request-meta">
                  <span><Icon name="calendar" size={15} /> <b>{formatDate(b.arrival)} – {formatDate(b.departure)}</b></span>
                  <span><Icon name="moon" size={15} /> {nightsLabel(nights)}</span>
                  <span><Icon name="users" size={15} /> {b.guests} {b.guests === 1 ? "Person" : "Personen"}</span>
                </div>
                <div className="request-meta small">
                  {b.email && <a href={`mailto:${b.email}`}><Icon name="mail" size={14} /> {b.email}</a>}
                  {b.phone && <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}><Icon name="phone" size={14} /> {b.phone}</a>}
                </div>
                {b.message && <p className="message" style={{ marginTop: 12 }}>{b.message}</p>}
                {b.notes && <p className="muted small" style={{ marginTop: 8 }}>{b.notes}</p>}
                <div className="row small" style={{ marginTop: 12 }}>
                  <span className="muted">Richtpreis: {quotes.length ? formatMoney(Math.min(...quotes)) : "–"}</span>
                  <span className="spacer" />
                  <Link href={`/buchungen/${b.id}`}>Details</Link>
                  <Link href={`/buchungen/${b.id}/bearbeiten`}>Bearbeiten</Link>
                </div>
              </div>
              <div>
                <p className="label" style={{ marginBottom: 8 }}>Verfügbarkeit & Entscheidung</p>
                <StatusActions id={b.id} status={b.status} guests={b.guests} apartmentId={b.apartmentId} apartments={apartments} />
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
