import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { formatDate, formatDateTime, nightsBetween, nightsLabel } from "@/lib/dates";
import { calculateQuote, formatMoney } from "@/lib/pricing";
import { getBooking, guestName, listApartments, listEvents, listRates, listSeasons } from "@/lib/repo";
import { availabilityFor } from "@/lib/view";
import { addNote, removeBooking } from "@/app/actions";
import { ApartmentDot, PageHead, PaymentBadge, StatusBadge } from "@/components/ui";
import { StatusActions } from "@/components/StatusActions";
import { ActionForm, ConfirmButton } from "@/components/forms";

export const metadata = { title: "Buchung" };

const TYPE_LABEL: Record<string, string> = { private: "Privat", company: "Firma", longstay: "Langzeit" };

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ gespeichert?: string }> }) {
  await requireAuth();
  const b = getBooking(Number((await params).id));
  if (!b) notFound();
  const saved = (await searchParams).gespeichert;
  const apt = listApartments().find((a) => a.id === b.apartmentId);
  const nights = nightsBetween(b.arrival, b.departure);
  const quote = calculateQuote({ ...b, rates: listRates(), seasons: listSeasons() });
  const events = listEvents(b.id);
  const outstanding = Math.max(0, b.totalCents - b.paidCents);

  return (
    <>
      <PageHead
        title={guestName(b)}
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            <StatusBadge status={b.status} />
            <span>{b.ref}</span>
            <span>· angelegt {formatDateTime(b.createdAt)}</span>
          </span>
        }
        actions={
          <>
            <Link href={`/kalender?m=${b.arrival.slice(0, 7)}`} className="btn">Im Kalender</Link>
            <Link href={`/buchungen/${b.id}/bearbeiten`} className="btn btn-primary">Bearbeiten</Link>
          </>
        }
      />
      {saved && <p className="alert alert-success" style={{ marginBottom: 16 }}>Gespeichert.</p>}

      <div className="grid-3">
        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Aufenthalt</h2></div>
            <div className="card-body">
              <dl className="dl">
                <dt>Zeitraum</dt>
                <dd><b>{formatDate(b.arrival)} – {formatDate(b.departure)}</b> · {nightsLabel(nights)}</dd>
                <dt>Quartier</dt>
                <dd>{apt ? <span className="row" style={{ gap: 6 }}><ApartmentDot color={apt.color} />{apt.name}</span> : <span className="muted">Noch nicht zugeteilt</span>}</dd>
                <dt>Personen</dt>
                <dd>{b.guests}</dd>
                {b.inquiryType && (<><dt>Art</dt><dd>{TYPE_LABEL[b.inquiryType] ?? b.inquiryType}</dd></>)}
                {b.source && (<><dt>Quelle</dt><dd>{b.source}</dd></>)}
              </dl>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Status & Quartier</h2></div>
            <div className="card-body">
              <StatusActions id={b.id} status={b.status} guests={b.guests} apartmentId={b.apartmentId} apartments={availabilityFor(b.arrival, b.departure, b.id)} />
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Gast</h2></div>
            <div className="card-body stack">
              <dl className="dl">
                <dt>Name</dt>
                <dd>{`${b.firstName} ${b.lastName}`.trim() || "–"}</dd>
                {b.company && (<><dt>Firma</dt><dd>{b.company}</dd></>)}
                <dt>E-Mail</dt>
                <dd>{b.email ? <a href={`mailto:${b.email}?subject=${encodeURIComponent(`Ihre Anfrage ${b.ref} – Quartier Nagold`)}`}>{b.email}</a> : "–"}</dd>
                <dt>Telefon</dt>
                <dd>{b.phone ? <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>{b.phone}</a> : "–"}</dd>
              </dl>
              {b.message && (
                <div>
                  <p className="label" style={{ marginBottom: 6 }}>Nachricht</p>
                  <p className="message">{b.message}</p>
                </div>
              )}
              {b.notes && (
                <div>
                  <p className="label" style={{ marginBottom: 6 }}>Interne Notizen</p>
                  <p className="message" style={{ background: "var(--warning-soft)", borderColor: "#fedf89" }}>{b.notes}</p>
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Verlauf</h2></div>
            <div className="card-body stack">
              <ActionForm action={addNote} resetOnSuccess>
                <input type="hidden" name="id" value={b.id} />
                <div className="row">
                  <input name="text" className="input" placeholder="Notiz hinzufügen, z. B. „Schlüsselcode per SMS geschickt“" style={{ flex: 1, width: "auto" }} required maxLength={1000} aria-label="Notiz" />
                  <button className="btn">Speichern</button>
                </div>
              </ActionForm>
              <div className="timeline">
                {events.map((e) => (
                  <div key={e.id} className="timeline-item">
                    <div>
                      <div>{e.text}</div>
                      <div className="muted small">{formatDateTime(e.at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Preis</h2></div>
            <div className="card-body price-lines">
              {quote.lines.length === 0 && <p className="muted small">Kein Preis berechnet – bitte Quartier zuteilen oder Preis manuell festlegen.</p>}
              {quote.lines.map((l, i) => (
                <div key={i} className="price-line small"><span>{l.label}</span><span className="num nowrap">{formatMoney(l.cents)}</span></div>
              ))}
              <div className="price-total"><span>Gesamt</span><span className="num">{formatMoney(b.totalCents)}</span></div>
              {quote.totalCents !== b.totalCents && (
                <p className="alert alert-info small">
                  Mit den aktuellen Preisen wären es {formatMoney(quote.totalCents)}. Der gespeicherte Betrag ändert sich erst beim nächsten Speichern.
                </p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Zahlung</h2><span style={{ marginLeft: "auto" }}><PaymentBadge status={b.paymentStatus} /></span></div>
            <div className="card-body">
              <dl className="dl">
                <dt>Bezahlt</dt>
                <dd className="num">{formatMoney(b.paidCents)}</dd>
                <dt>Offen</dt>
                <dd className="num" style={{ color: outstanding > 0 ? "var(--danger)" : undefined, fontWeight: 600 }}>{formatMoney(outstanding)}</dd>
                <dt>Kaution</dt>
                <dd className="num">{formatMoney(b.depositCents)}</dd>
              </dl>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Löschen</h2></div>
            <div className="card-body stack">
              <p className="muted small">Nur für Testeinträge oder Fehler. Echte Absagen besser „Stornieren“, damit der Verlauf erhalten bleibt.</p>
              <form action={removeBooking}>
                <input type="hidden" name="id" value={b.id} />
                <ConfirmButton label="Buchung endgültig löschen" confirmLabel="Klicken zum Löschen" />
              </form>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
