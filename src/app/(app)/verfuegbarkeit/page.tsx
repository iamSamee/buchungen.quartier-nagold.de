import { requireAuth } from "@/lib/auth";
import { addDays, formatDate, nightsBetween, todayIso } from "@/lib/dates";
import { listApartments, listBlocks } from "@/lib/repo";
import { addBlockAction, deleteBlockAction } from "@/app/actions";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { ApartmentDot, PageHead } from "@/components/ui";
import type { Apartment, Block } from "@/lib/types";

export const metadata = { title: "Verfügbarkeit" };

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

export default async function AvailabilityPage() {
  await requireAuth();
  const today = todayIso();
  const apartments = listApartments();
  const aptById = new Map(apartments.map((a) => [a.id, a]));
  const blocks = listBlocks();
  const upcoming = blocks.filter((b) => b.end > today);
  const past = blocks.filter((b) => b.end <= today).reverse();

  return (
    <>
      <PageHead title="Verfügbarkeit" subtitle="Zeiträume sperren, in denen ein Quartier nicht vermietet wird – z. B. Renovierung, Eigennutzung oder Buchungen über andere Portale." />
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
