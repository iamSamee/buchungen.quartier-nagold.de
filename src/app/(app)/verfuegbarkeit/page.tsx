import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { addDays, formatDate, isIsoDate, nightsBetween, nightsLabel, todayIso } from "@/lib/dates";
import { availabilityFor } from "@/lib/view";
import { listApartments, listBlocks } from "@/lib/repo";
import { addBlockAction, deleteBlockAction } from "@/app/actions";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { ApartmentDot, PageHead } from "@/components/ui";
import type { Apartment, Block } from "@/lib/types";

export const metadata = { title: "Freie Quartiere" };

function BlockTable({ rows, aptById }: { rows: Block[]; aptById: Map<number, Apartment> }) {
  return (
    <table className="table">
      <thead><tr><th>Quartier</th><th>Zeitraum</th><th>Grund</th><th /></tr></thead>
      <tbody>
        {rows.map((b) => {
          const a = aptById.get(b.apartmentId);
          return (
            <tr key={b.id}>
              <td><span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>{a && <ApartmentDot color={a.color} />}{a?.name}</span></td>
              <td className="nowrap">{formatDate(b.start)} – {formatDate(addDays(b.end, -1))}<div className="muted small">{nightsBetween(b.start, b.end)} Tage</div></td>
              <td>{b.reason || <span className="muted">–</span>}</td>
              <td className="right">
                <form action={deleteBlockAction}>
                  <input type="hidden" name="id" value={b.id} />
                  <ConfirmButton label="Aufheben" confirmLabel="Wirklich aufheben?" />
                </form>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type Search = { von?: string; bis?: string; personen?: string };

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePage("verfuegbarkeit");
  const sp = await searchParams;
  const today = todayIso();
  const apartments = listApartments();

  // Search: which Quartiere are free in the period? Default: from today for the usual minimum stay.
  const defaultNights = Math.max(1, apartments.find((a) => a.active)?.minNights ?? 29);
  const from = isIsoDate(sp.von) ? sp.von : today;
  const lastNight = isIsoDate(sp.bis) && sp.bis >= from ? sp.bis : addDays(from, defaultNights - 1);
  const to = addDays(lastNight, 1); // exclusive (departure day)
  const guests = Math.min(50, Math.max(0, Math.trunc(Number(sp.personen)) || 0));
  const nights = nightsBetween(from, to);
  const results = availabilityFor(from, to).sort((a, b) => Number(a.busy.length > 0) - Number(b.busy.length > 0));
  const freeCount = results.filter((r) => !r.busy.length).length;
  const bookHref = (aptId: number) => `/buchungen/neu?apt=${aptId}&from=${from}&to=${to}${guests ? `&guests=${guests}` : ""}`;

  const aptById = new Map(apartments.map((a) => [a.id, a]));
  const blocks = listBlocks();
  const upcoming = blocks.filter((b) => b.end > today);
  const past = blocks.filter((b) => b.end <= today).reverse();

  return (
    <>
      <PageHead title="Freie Quartiere & Sperrzeiten" subtitle="Schnell sehen, welche Quartiere in einem Zeitraum frei sind, z. B. bei einer Anfrage am Telefon. Unten lassen sich Zeiträume sperren." />

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><h2>Welche Quartiere sind frei?</h2></div>
        <div className="card-body stack">
          <form method="get" className="row" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="s-von">Anreise</label><input id="s-von" name="von" type="date" className="input" defaultValue={from} required /></div>
            <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="s-bis">Letzte Nacht</label><input id="s-bis" name="bis" type="date" className="input" defaultValue={lastNight} required /></div>
            <div className="field" style={{ flex: "0 1 110px" }}><label htmlFor="s-personen">Personen</label><input id="s-personen" name="personen" type="number" min={1} max={50} className="input" defaultValue={guests || ""} placeholder="–" /></div>
            <button className="btn btn-primary">Prüfen</button>
          </form>
          <p className="muted small">
            {formatDate(from)} – {formatDate(to)} (Abreise) · {nightsLabel(nights)} · <b style={{ color: freeCount ? "var(--success)" : "var(--danger)" }}>{freeCount} von {results.length} Quartieren frei</b>
          </p>
        </div>
        <div className="list">
          {results.map((r) => {
            const free = r.busy.length === 0;
            const tooSmall = guests > r.maxGuests;
            const apt = aptById.get(r.id);
            const shortStay = apt && nights < apt.minNights;
            return (
              <div key={r.id} className="list-item" style={{ opacity: free ? 1 : 0.75 }}>
                <ApartmentDot color={r.color} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{r.name}{r.notes && <span className="muted" style={{ fontWeight: 400 }}> · {r.notes}</span>}</div>
                  <div className="muted small">
                    bis {r.maxGuests} Pers.
                    {free && tooSmall && <span style={{ color: "var(--warning)" }}> · zu klein für {guests} Personen</span>}
                    {free && shortStay && <span style={{ color: "var(--warning)" }}> · unter dem Mindestaufenthalt von {apt.minNights} Nächten</span>}
                    {!free && <> · belegt: {r.busy.join(", ")}</>}
                  </div>
                </div>
                {free ? (
                  <>
                    <span className="badge badge-confirmed">frei</span>
                    <Link href={bookHref(r.id)} className="btn btn-sm">Buchen</Link>
                  </>
                ) : (
                  <span className="badge badge-cancelled">belegt</span>
                )}
              </div>
            );
          })}
          {results.length === 0 && <p className="empty">Keine aktiven Quartiere.</p>}
        </div>
      </section>

      <div className="grid-3">
        <section className="card">
          <div className="card-head"><h2>Gesperrte Zeiträume</h2></div>
          <div className="table-wrap">{upcoming.length ? <BlockTable rows={upcoming} aptById={aptById} /> : <p className="empty">Keine aktuellen Sperren. Alle Quartiere sind buchbar.</p>}</div>
          {past.length > 0 && (
            <details style={{ borderTop: "1px solid var(--border)" }}>
              <summary className="card-body muted" style={{ cursor: "pointer" }}>Vergangene Sperren ({past.length})</summary>
              <div className="table-wrap"><BlockTable rows={past} aptById={aptById} /></div>
            </details>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h2>Zeitraum sperren</h2></div>
          <div className="card-body">
            <ActionForm action={addBlockAction} resetOnSuccess>
              <div className="field">
                <span className="label">Quartiere</span>
                {apartments.map((a) => (
                  <label key={a.id} className="check"><input type="checkbox" name="apartmentId" value={a.id} defaultChecked={apartments.length === 1} /> <ApartmentDot color={a.color} /> {a.name}</label>
                ))}
              </div>
              <div className="form-grid">
                <div className="field"><label htmlFor="b-start">Von</label><input id="b-start" name="start" type="date" className="input" required defaultValue={today} /></div>
                <div className="field"><label htmlFor="b-end">Bis einschließlich</label><input id="b-end" name="end" type="date" className="input" required /></div>
              </div>
              <div className="field"><label htmlFor="b-reason">Grund (optional)</label><input id="b-reason" name="reason" className="input" placeholder="z. B. Renovierung, Airbnb, Eigennutzung" maxLength={200} /></div>
              <button className="btn btn-primary">Sperren</button>
              <p className="muted small">Bestehende Buchungen bleiben unberührt. Neue Buchungen in diesem Zeitraum werden verhindert.</p>
            </ActionForm>
          </div>
        </section>
      </div>
    </>
  );
}
