import { requirePage } from "@/lib/auth";
import { addDays, formatDate } from "@/lib/dates";
import { centsToInput, formatMoney } from "@/lib/pricing";
import { listApartments, listExtras, listRates, listSeasons } from "@/lib/repo";
import { EXTRA_UNIT_LABEL, type Apartment, type ExtraUnit, type Rate } from "@/lib/types";
import { addSeasonAction, deleteExtraAction, deleteSeasonAction, saveApartmentAction, saveExtraAction, saveRatesAction } from "@/app/actions";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { ApartmentDot, PageHead } from "@/components/ui";

export const metadata = { title: "Preise & Extras" };

function RatesForm({ apartmentId, rates, emptyHint }: { apartmentId: number | null; rates: Rate[]; emptyHint?: string }) {
  const rows: (Rate | null)[] = [...rates, null, null];
  return (
    <ActionForm action={saveRatesAction}>
      <input type="hidden" name="apartmentId" value={apartmentId ?? ""} />
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Bezeichnung</th><th>Ab Nächten</th><th>Preis (€)</th><th>Einheit</th><th>Pro Person?</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r?.id ?? `new${i}`}>
                <td><input name="rateLabel" className="input input-sm" defaultValue={r?.label ?? ""} placeholder={r ? "" : "Neue Stufe"} aria-label="Bezeichnung" /></td>
                <td style={{ width: 110 }}><input name="rateMin" type="number" min={1} className="input input-sm" defaultValue={r?.minNights ?? ""} aria-label="Ab Nächten" /></td>
                <td style={{ width: 120 }}><input name="ratePrice" className="input input-sm" inputMode="decimal" defaultValue={centsToInput(r?.priceCents)} aria-label="Preis" /></td>
                <td style={{ width: 130 }}>
                  <select name="rateUnit" className="select input-sm" defaultValue={r?.unit ?? "night"} aria-label="Einheit">
                    <option value="night">pro Nacht</option>
                    <option value="month">pro Monat</option>
                  </select>
                </td>
                <td style={{ width: 110 }}>
                  <select name="ratePerPerson" className="select input-sm" defaultValue={r ? (r.perPerson ? "1" : "0") : "1"} aria-label="Pro Person">
                    <option value="0">Nein</option>
                    <option value="1">Ja</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Es gilt die Stufe mit der höchsten erreichten Nächtezahl. Monatspreise werden anteilig berechnet (Preis × Nächte / 30). Stufe entfernen: Preis leeren.
        {emptyHint && <> {emptyHint}</>}
      </p>
      <div><button className="btn btn-primary btn-sm">Preise speichern</button></div>
    </ActionForm>
  );
}

function ApartmentForm({ apartment }: { apartment?: Apartment }) {
  return (
    <ActionForm action={saveApartmentAction}>
      {apartment && <input type="hidden" name="id" value={apartment.id} />}
      <div className="form-grid-4">
        <div className="field" style={{ gridColumn: "span 2" }}><label>Name</label><input name="name" className="input" defaultValue={apartment?.name} required maxLength={80} placeholder="z. B. Quartier 11" /></div>
        <div className="field"><label>Max. Personen</label><input name="maxGuests" type="number" min={1} className="input" defaultValue={apartment?.maxGuests ?? 2} /></div>
        <div className="field"><label>Mindestaufenthalt (Nächte)</label><input name="minNights" type="number" min={1} className="input" defaultValue={apartment?.minNights ?? 29} /></div>
        <div className="field" style={{ gridColumn: "span 2" }}><label>Ausstattung / Notiz</label><input name="notes" className="input" defaultValue={apartment?.notes} placeholder="z. B. Doppelbett, Dachgeschoss" maxLength={120} /></div>
        <div className="field"><label>Farbe im Kalender</label><input name="color" type="color" className="input" defaultValue={apartment?.color ?? "#7c3aed"} style={{ padding: 3 }} /></div>
        <div className="field"><label>Reihenfolge</label><input name="sort" type="number" className="input" defaultValue={apartment?.sort ?? 0} /></div>
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label className="check"><input type="checkbox" name="active" defaultChecked={apartment?.active ?? true} /> Aktiv (buchbar, im Kalender sichtbar)</label>
        </div>
      </div>
      <div><button className="btn btn-primary btn-sm">{apartment ? "Speichern" : "Quartier anlegen"}</button></div>
    </ActionForm>
  );
}

export default async function PricesPage() {
  await requirePage("preise");
  const apartments = listApartments();
  const rates = listRates();
  const seasons = listSeasons();
  const extras = listExtras();
  const standard = rates.filter((r) => r.apartmentId == null);
  const aptName = (id: number | null) => (id == null ? "Alle Quartiere" : apartments.find((a) => a.id === id)?.name ?? "–");

  return (
    <>
      <PageHead title="Preise & Extras" subtitle="Quartier 1–10, Preisstaffeln, Saisonpreise und Zusatzleistungen. Änderungen gelten für neue Berechnungen – bestehende Buchungen behalten ihren Betrag, bis sie neu gespeichert werden." />

      <div className="stack">
        <section className="card">
          <div className="card-head"><h2>Standardpreise</h2><span className="muted small">gelten für alle Quartiere ohne eigene Preise</span></div>
          <div className="card-body"><RatesForm apartmentId={null} rates={standard} /></div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Quartiere</h2><span className="muted small">{apartments.filter((a) => a.active).length} aktiv</span></div>
          <div className="list">
            {apartments.map((a) => {
              const own = rates.filter((r) => r.apartmentId === a.id);
              return (
                <details key={a.id} className="list-item" style={{ display: "block" }}>
                  <summary className="row" style={{ cursor: "pointer", listStyle: "none" }}>
                    <ApartmentDot color={a.color} />
                    <b>{a.name}</b>
                    {a.notes && <span className="muted">{a.notes}</span>}
                    <span className="spacer" />
                    {own.length > 0 ? <span className="badge badge-option">eigene Preise</span> : <span className="muted small">Standardpreise</span>}
                    {!a.active && <span className="badge">inaktiv</span>}
                    <span className="muted small">bis {a.maxGuests} Pers. · ab {a.minNights} N.</span>
                  </summary>
                  <div className="stack" style={{ marginTop: 14 }}>
                    <ApartmentForm apartment={a} />
                    <div>
                      <p className="label" style={{ marginBottom: 6 }}>Eigene Preise für {a.name}</p>
                      <RatesForm apartmentId={a.id} rates={own} emptyHint="Alle Preise leer = es gelten die Standardpreise." />
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        </section>

        <details className="card">
          <summary className="card-head" style={{ cursor: "pointer" }}><h2>+ Weiteres Quartier anlegen</h2></summary>
          <div className="card-body"><ApartmentForm /></div>
        </details>

        <section className="card">
          <div className="card-head"><h2>Saisonpreise</h2></div>
          <div className="card-body stack">
            <p className="muted small">Ersetzt in diesem Zeitraum den Preis pro Nacht (z. B. Messezeiten). Gilt nur, wenn für die Aufenthaltsdauer ein Nachtpreis greift, nicht bei Monatspreisen.</p>
            {seasons.length > 0 && (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Bezeichnung</th><th>Zeitraum</th><th>Quartier</th><th className="right">Preis / Nacht</th><th /></tr></thead>
                  <tbody>
                    {seasons.map((s) => (
                      <tr key={s.id}>
                        <td className="primary">{s.label}</td>
                        <td className="nowrap">{formatDate(s.start)} – {formatDate(addDays(s.end, -1))}</td>
                        <td>{aptName(s.apartmentId)}</td>
                        <td className="right num">{formatMoney(s.priceCents)}</td>
                        <td className="right">
                          <form action={deleteSeasonAction}><input type="hidden" name="id" value={s.id} /><ConfirmButton label="Löschen" /></form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ActionForm action={addSeasonAction} resetOnSuccess>
              <div className="form-grid-4">
                <div className="field"><label>Bezeichnung</label><input name="label" className="input" placeholder="z. B. Messe" /></div>
                <div className="field"><label>Von</label><input name="start" type="date" className="input" required /></div>
                <div className="field"><label>Bis einschließlich</label><input name="end" type="date" className="input" required /></div>
                <div className="field"><label>Preis / Nacht (€)</label><input name="price" className="input" inputMode="decimal" required /></div>
                <div className="field" style={{ gridColumn: "span 2" }}>
                  <label>Quartier</label>
                  <select name="apartmentId" className="select">
                    <option value="">Alle Quartiere</option>
                    {apartments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
                <div className="field" style={{ alignSelf: "end" }}><button className="btn">Hinzufügen</button></div>
              </div>
            </ActionForm>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Zusatzleistungen</h2></div>
          <div className="card-body stack">
            <p className="muted small">Diese Leistungen lassen sich bei jeder Buchung mit einem Klick hinzufügen. Inaktive werden nicht angeboten.</p>
            {extras.map((e) => (
              <div key={e.id} className="card" style={{ boxShadow: "none" }}>
                <div className="card-body">
                  <ActionForm action={saveExtraAction}>
                    <input type="hidden" name="id" value={e.id} />
                    <div className="form-grid-4">
                      <div className="field" style={{ gridColumn: "span 2" }}><label>Name</label><input name="name" className="input" defaultValue={e.name} required /></div>
                      <div className="field"><label>Preis (€)</label><input name="price" className="input" inputMode="decimal" defaultValue={centsToInput(e.priceCents)} required /></div>
                      <div className="field">
                        <label>Einheit</label>
                        <select name="unit" className="select" defaultValue={e.unit}>
                          {(Object.keys(EXTRA_UNIT_LABEL) as ExtraUnit[]).map((u) => <option key={u} value={u}>{EXTRA_UNIT_LABEL[u]}</option>)}
                        </select>
                      </div>
                      <div className="field" style={{ gridColumn: "span 2" }}><label>Beschreibung (optional)</label><input name="description" className="input" defaultValue={e.description} /></div>
                      <div className="field"><label>Reihenfolge</label><input name="sort" type="number" className="input" defaultValue={e.sort} /></div>
                      <div className="field" style={{ alignSelf: "end" }}><label className="check"><input type="checkbox" name="active" defaultChecked={e.active} /> Aktiv</label></div>
                    </div>
                    <div className="row"><button className="btn btn-sm btn-primary">Speichern</button></div>
                  </ActionForm>
                  <form action={deleteExtraAction} style={{ marginTop: 8 }}>
                    <input type="hidden" name="id" value={e.id} />
                    <ConfirmButton label="Leistung löschen" />
                  </form>
                </div>
              </div>
            ))}
            <details>
              <summary className="btn btn-sm" style={{ listStyle: "none" }}>+ Neue Zusatzleistung</summary>
              <div style={{ marginTop: 12 }}>
                <ActionForm action={saveExtraAction} resetOnSuccess>
                  <div className="form-grid-4">
                    <div className="field" style={{ gridColumn: "span 2" }}><label>Name</label><input name="name" className="input" required placeholder="z. B. Endreinigung" /></div>
                    <div className="field"><label>Preis (€)</label><input name="price" className="input" inputMode="decimal" required /></div>
                    <div className="field">
                      <label>Einheit</label>
                      <select name="unit" className="select" defaultValue="once">
                        {(Object.keys(EXTRA_UNIT_LABEL) as ExtraUnit[]).map((u) => <option key={u} value={u}>{EXTRA_UNIT_LABEL[u]}</option>)}
                      </select>
                    </div>
                    <div className="field" style={{ gridColumn: "span 3" }}><label>Beschreibung (optional)</label><input name="description" className="input" /></div>
                    <div className="field" style={{ alignSelf: "end" }}><label className="check"><input type="checkbox" name="active" defaultChecked /> Aktiv</label><input type="hidden" name="sort" value={extras.length} /></div>
                  </div>
                  <div className="row"><button className="btn btn-sm btn-primary">Hinzufügen</button></div>
                </ActionForm>
              </div>
            </details>
          </div>
        </section>
      </div>
    </>
  );
}
