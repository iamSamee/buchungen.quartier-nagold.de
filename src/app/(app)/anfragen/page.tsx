import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { deleteBookingsAction } from "@/app/actions";
import { ConfirmButton } from "@/components/forms";
import { formatDate, formatDateTime, nightsBetween, nightsLabel } from "@/lib/dates";
import { formatMoney, calculateQuote } from "@/lib/pricing";
import { guestName, listApartments, listBookings, listRates, listSeasons, type BookingRow } from "@/lib/repo";
import { availabilityFor } from "@/lib/view";
import { requestStage, type RequestStage } from "@/lib/types";
import { todayIso } from "@/lib/dates";
import { ApartmentDot, PageHead } from "@/components/ui";
import { StatusActions } from "@/components/StatusActions";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Anfragen" };

const TYPE_LABEL: Record<string, string> = { private: "Privat", company: "Firma", longstay: "Langzeit" };

const COLUMNS: { stage: RequestStage; title: string; hint: string }[] = [
  { stage: "new", title: "Neu", hint: "Noch kein Angebot gesendet" },
  { stage: "offered", title: "Angebot gesendet", hint: "Wartet auf Antwort des Gastes" },
  { stage: "accepted", title: "Angenommen", hint: "Bitte prüfen und bestätigen" },
];

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ ansicht?: string; geloescht?: string }> }) {
  const user = await requirePage("anfragen");
  const admin = isAdmin(user);
  const sp = await searchParams;
  const view = sp.ansicht === "liste" ? "list" : "board";
  const requests = listBookings("requests");
  const rates = listRates();
  const seasons = listSeasons();

  return (
    <>
      <PageHead
        title="Anfragen"
        subtitle={requests.length ? `${requests.length} offene ${requests.length === 1 ? "Anfrage" : "Anfragen"}` : "Keine offenen Anfragen"}
        actions={
          <>
            <div className="segmented" role="group" aria-label="Ansicht">
              <Link href="/anfragen" className={view === "board" ? "active" : undefined} aria-current={view === "board" || undefined}>Board</Link>
              <Link href="/anfragen?ansicht=liste" className={view === "list" ? "active" : undefined} aria-current={view === "list" || undefined}>Liste</Link>
            </div>
            <Link href="/buchungen/neu?status=request" className="btn"><Icon name="plus" size={16} /> Anfrage erfassen</Link>
          </>
        }
      />

      {requests.length === 0 && (
        <div className="card empty">
          Alles erledigt. Neue Anfragen von der Website oder per Telefon erscheinen hier.
          <div style={{ marginTop: 12 }}>
            <Link href="/buchungen?tab=cancelled">Abgelehnte Anfragen ansehen</Link>
          </div>
        </div>
      )}

      {sp.geloescht === "0" && <p className="alert alert-warning" style={{ marginBottom: 16 }}>Nichts ausgewählt.</p>}
      {sp.geloescht && sp.geloescht !== "0" && <p className="alert alert-success" style={{ marginBottom: 16 }}>{Number(sp.geloescht) > 1 ? `${sp.geloescht} Anfragen gelöscht.` : "Gelöscht."}</p>}
      {view === "board" && requests.length > 0 && <Board requests={requests} />}
      {view === "board" && admin && requests.length > 0 && (
        <p className="muted small" style={{ marginTop: 12 }}>Testanfragen löschen: in der <Link href="/anfragen?ansicht=liste">Liste</Link> auswählen.</p>
      )}

      {view === "list" && admin && requests.length > 0 && (
        <form id="bulk-delete" action={deleteBookingsAction} className="row" style={{ marginBottom: 12 }}>
          <input type="hidden" name="back" value="/anfragen?ansicht=liste" />
          <ConfirmButton label="Ausgewählte Anfragen löschen" confirmLabel="Klicken zum endgültigen Löschen" />
          <span className="muted small">Häkchen bei den Anfragen setzen, z. B. Testanfragen. Echte Absagen besser „Anfrage ablehnen“.</span>
        </form>
      )}
      {view === "list" && <div className="stack">
        {requests.map((b) => {
          const nights = nightsBetween(b.arrival, b.departure);
          const apartments = availabilityFor(b.arrival, b.departure, b.id);
          const quotes = apartments.map((a) => calculateQuote({ ...b, apartmentId: a.id, rates, seasons, extras: [] }).totalCents).filter((c) => c > 0);
          return (
            <article key={b.id} className="card request-card">
              <div>
                <div className="row">
                  {admin && <input type="checkbox" name="id" value={b.id} form="bulk-delete" aria-label={`${guestName(b)} auswählen`} />}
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
                {b.offerSentAt && (
                  <p className="small" style={{ marginBottom: 8 }}>
                    <span className={`badge ${b.offerResponse === "accepted" ? "badge-confirmed" : "badge-option"}`}>{b.offerResponse === "accepted" ? "Angebot angenommen" : "Angebot gesendet"}</span>{" "}
                    <span className="muted">{formatDateTime(b.offerSentAt)}</span>
                  </p>
                )}
                <StatusActions id={b.id} status={b.status} guests={b.guests} apartmentId={b.apartmentId} apartments={apartments} offerSentAt={b.offerSentAt} hasEmail={!!b.email} />
              </div>
            </article>
          );
        })}
      </div>}
    </>
  );
}

/** Requests in three columns: new, offer sent, accepted by the guest. */
function Board({ requests }: { requests: BookingRow[] }) {
  const apartments = new Map(listApartments().map((a) => [a.id, a]));
  const today = todayIso();
  return (
    <div className="board">
      {COLUMNS.map((col) => {
        const items = requests.filter((b) => requestStage(b) === col.stage);
        return (
          <section key={col.stage} className={`board-col board-${col.stage}`} aria-label={col.title}>
            <header>
              <h2>{col.title}</h2>
              <span className="count">{items.length}</span>
            </header>
            <p className="muted small" style={{ margin: "0 0 10px" }}>{col.hint}</p>
            {items.length === 0 && <p className="board-empty">Keine</p>}
            {items.map((b) => {
              const apt = b.apartmentId ? apartments.get(b.apartmentId) : undefined;
              const expired = !!b.offer && col.stage === "offered" && today > b.offer.validUntil;
              return (
                <Link key={b.id} href={`/buchungen/${b.id}${col.stage === "new" ? "#angebot" : ""}`} className="board-card">
                  <div className="row" style={{ gap: 6 }}>
                    <b>{guestName(b)}</b>
                    {b.company && b.firstName && <span className="muted small">· {b.company}</span>}
                  </div>
                  <div className="small">{formatDate(b.arrival)} – {formatDate(b.departure)} · {nightsLabel(nightsBetween(b.arrival, b.departure))} · {b.guests} Pers.</div>
                  <div className="row small" style={{ gap: 6 }}>
                    {apt ? <><ApartmentDot color={apt.color} />{apt.name}</> : <span className="muted">Kein Quartier</span>}
                    <span className="spacer" />
                    {b.offer ? <b className="num">{formatMoney(b.offer.totalCents)}</b> : null}
                  </div>
                  {col.stage === "new" && <div className="muted small">Eingegangen {formatDateTime(b.createdAt)}</div>}
                  {col.stage === "offered" && b.offerSentAt && b.offer && (
                    <div className="small" style={{ color: expired ? "var(--danger)" : "var(--muted)" }}>
                      Gesendet {formatDateTime(b.offerSentAt)} · {expired ? "abgelaufen" : "gültig bis"} {formatDate(b.offer.validUntil)}
                    </div>
                  )}
                  {col.stage === "accepted" && b.offerRespondedAt && <div className="small" style={{ color: "var(--warning)" }}>Angenommen {formatDateTime(b.offerRespondedAt)} · bitte bestätigen</div>}
                </Link>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
