import Link from "next/link";
import { bookingPath } from "@/lib/types";
import { requirePage } from "@/lib/auth";
import { addDays, addMonths, firstOfMonth, formatDate, formatMonth, monthOf, nightsBetween, nightsLabel, todayIso, WEEKDAYS_SHORT, weekday } from "@/lib/dates";
import { formatMoney } from "@/lib/pricing";
import { guestName, listApartments, listBookings, listBookingsInRange, occupancy } from "@/lib/repo";
import { ApartmentDot, PageHead, StatusBadge } from "@/components/ui";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Übersicht" };

function DateChip({ iso }: { iso: string }) {
  return (
    <span className="date-chip">
      <b>{iso.slice(8, 10)}</b>
      <span>{WEEKDAYS_SHORT[weekday(iso)]}</span>
    </span>
  );
}

export default async function Dashboard() {
  await requirePage("uebersicht");
  const today = todayIso();
  const month = monthOf(today);
  const monthStart = firstOfMonth(month);
  const monthEnd = firstOfMonth(addMonths(month, 1));
  const in14 = addDays(today, 14);

  const apartments = listApartments(true);
  const aptById = new Map(apartments.map((a) => [a.id, a]));
  const requests = listBookings("requests");
  const current = listBookings("current");
  const upcoming = listBookings("upcoming");
  const movements = listBookingsInRange(addDays(today, -1), addDays(in14, 1), ["option", "confirmed"]);
  const arrivals = movements.filter((b) => b.arrival >= today && b.arrival <= in14);
  const departures = movements.filter((b) => b.departure >= today && b.departure <= in14);

  const occ = occupancy(monthStart, monthEnd);
  const monthNights = nightsBetween(monthStart, monthEnd);
  const occupiedNights = occ.reduce((s, o) => s + o.nights, 0);
  const occPct = apartments.length ? Math.round((occupiedNights / (monthNights * apartments.length)) * 100) : 0;
  const monthRevenue = listBookingsInRange(monthStart, monthEnd, ["confirmed"])
    .filter((b) => b.arrival >= monthStart && b.arrival < monthEnd)
    .reduce((s, b) => s + b.totalCents, 0);
  const freeNow = apartments.filter((a) => !current.some((b) => b.apartmentId === a.id));

  return (
    <>
      <PageHead
        title="Übersicht"
        subtitle={`Heute ist ${formatDate(today)}`}
        actions={
          <Link href="/buchungen/neu" className="btn btn-primary">
            <Icon name="plus" size={16} /> Neue Buchung
          </Link>
        }
      />

      <div className="kpis">
        <Link href="/anfragen" className="card kpi">
          <div className="label">Offene Anfragen</div>
          <div className="value num" style={{ color: requests.length ? "var(--warning)" : undefined }}>{requests.length}</div>
          <div className="hint">{requests.length ? "warten auf Antwort" : "alles beantwortet"}</div>
        </Link>
        <div className="card kpi">
          <div className="label">Belegt heute</div>
          <div className="value num">
            {current.length} / {apartments.length}
          </div>
          <div className="hint">{freeNow.length ? `Frei: ${freeNow.map((a) => a.name).join(", ")}` : "alle Quartiere belegt"}</div>
        </div>
        <Link href={`/kalender?m=${month}`} className="card kpi">
          <div className="label">Auslastung {formatMonth(month)}</div>
          <div className="value num">{occPct} %</div>
          <div className="occ"><i style={{ width: `${Math.min(100, occPct)}%` }} /></div>
        </Link>
        <div className="card kpi">
          <div className="label">Umsatz {formatMonth(month)}</div>
          <div className="value num">{formatMoney(monthRevenue)}</div>
          <div className="hint">bestätigte Buchungen mit Anreise im Monat</div>
        </div>
      </div>

      <div className="grid-3">
        <div className="stack">
          <section className="card">
            <div className="card-head">
              <h2>Neue Anfragen</h2>
              <Link href="/anfragen" className="small" style={{ marginLeft: "auto" }}>Alle ansehen</Link>
            </div>
            {requests.length === 0 ? (
              <p className="empty">Keine offenen Anfragen.</p>
            ) : (
              <div className="list">
                {requests.slice(0, 5).map((b) => (
                  <Link key={b.id} href={bookingPath(b)} className="list-item">
                    <DateChip iso={b.arrival} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="primary" style={{ fontWeight: 600 }}>{guestName(b)}{b.company && b.firstName ? ` · ${b.company}` : ""}</div>
                      <div className="muted small">
                        {formatDate(b.arrival)} – {formatDate(b.departure)} · {nightsLabel(nightsBetween(b.arrival, b.departure))} · {b.guests} Pers.
                      </div>
                    </div>
                    <StatusBadge status={b.status} />
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head"><h2>Aktuell im Haus</h2></div>
            {current.length === 0 ? (
              <p className="empty">Derzeit keine Gäste.</p>
            ) : (
              <div className="list">
                {current.map((b) => {
                  const a = b.apartmentId ? aptById.get(b.apartmentId) : undefined;
                  const total = nightsBetween(b.arrival, b.departure);
                  const done = nightsBetween(b.arrival, today);
                  return (
                    <Link key={b.id} href={bookingPath(b)} className="list-item">
                      {a && <ApartmentDot color={a.color} />}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{guestName(b)} <span className="muted small">· {a?.name}</span></div>
                        <div className="muted small">bis {formatDate(b.departure)} · noch {nightsLabel(total - done)}</div>
                        <div className="occ"><i style={{ width: `${Math.round((done / total) * 100)}%`, background: a?.color }} /></div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>An- & Abreisen (14 Tage)</h2></div>
            {arrivals.length + departures.length === 0 ? (
              <p className="empty">Keine An- oder Abreisen geplant.</p>
            ) : (
              <div className="list">
                {[...arrivals.map((b) => ({ b, day: b.arrival, kind: "Anreise" })), ...departures.map((b) => ({ b, day: b.departure, kind: "Abreise" }))]
                  .sort((x, y) => x.day.localeCompare(y.day))
                  .map(({ b, day, kind }) => {
                    const a = b.apartmentId ? aptById.get(b.apartmentId) : undefined;
                    return (
                      <Link key={`${b.id}-${kind}`} href={bookingPath(b)} className="list-item">
                        <DateChip iso={day} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>{guestName(b)}</div>
                          <div className="muted small">{a?.name}</div>
                        </div>
                        <span className={`badge ${kind === "Anreise" ? "badge-confirmed" : ""}`}>{day === today ? `${kind} heute` : kind}</span>
                      </Link>
                    );
                  })}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head"><h2>Nächste Buchungen</h2></div>
            {upcoming.length === 0 ? (
              <p className="empty">Keine kommenden Buchungen.</p>
            ) : (
              <div className="list">
                {upcoming.slice(0, 6).map((b) => (
                  <Link key={b.id} href={bookingPath(b)} className="list-item">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{guestName(b)}</div>
                      <div className="muted small">{formatDate(b.arrival)} – {formatDate(b.departure)} · {b.apartmentId ? aptById.get(b.apartmentId)?.name : ""}</div>
                    </div>
                    <StatusBadge status={b.status} />
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
