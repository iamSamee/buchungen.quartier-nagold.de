"use client";
/**
 * Create / edit a booking. Price and availability update live while typing;
 * the server recalculates and re-checks everything on save.
 */
import Link from "next/link";
import { startTransition, useActionState, useMemo, useState } from "react";
import { saveBooking, type FormState } from "@/app/actions";
import { ResendGuardButton } from "@/components/forms";
import { formatDate, formatDateTime, nightsBetween, nightsLabel, overlaps } from "@/lib/dates";
import { calculateQuote, centsToInput, extraMultiplier, formatMoney, parseMoney } from "@/lib/pricing";
import { BLOCKING_STATUSES, EXTRA_UNIT_LABEL, PAYMENT_LABEL, STATUS_LABEL, type Apartment, type BookingExtra, type BookingStatus, type Extra, type ExtraUnit, type PaymentStatus, type Rate, type Salutation, type Season } from "@/lib/types";

export type Occupied = { apartmentId: number; start: string; end: string; label: string; bookingId: number | null };
export type EditorBooking = {
  id?: number;
  status: BookingStatus;
  apartmentId: number | null;
  arrival: string;
  departure: string;
  guests: number;
  salutation: Salutation;
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  phone: string;
  message: string;
  source: string;
  inquiryType: string;
  priceOverrideCents: number | null;
  depositCents: number;
  paymentStatus: PaymentStatus;
  paidCents: number;
  notes: string;
  billingAddress: string;
  vatId: string;
  accessCodes: string;
  offerSentAt?: string | null;
  extras: BookingExtra[];
};

export function BookingEditor({ booking, apartments, rates, seasons, catalog, occupied }: {
  booking: EditorBooking; apartments: Apartment[]; rates: Rate[]; seasons: Season[]; catalog: Extra[]; occupied: Occupied[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveBooking, {});
  const [b, setB] = useState(booking);
  const [overrideOn, setOverrideOn] = useState(booking.priceOverrideCents != null);
  const [overrideText, setOverrideText] = useState(centsToInput(booking.priceOverrideCents));
  const [extras, setExtras] = useState<BookingExtra[]>(booking.extras);
  const [custom, setCustom] = useState({ name: "", price: "", unit: "once" as ExtraUnit });
  const fe = state.fieldErrors ?? {};
  const set = <K extends keyof EditorBooking>(k: K, v: EditorBooking[K]) => setB((x) => ({ ...x, [k]: v }));

  const nights = nightsBetween(b.arrival, b.departure);
  const apt = apartments.find((a) => a.id === b.apartmentId);
  const overrideCents = overrideOn ? parseMoney(overrideText) : null;
  const quote = useMemo(
    () => calculateQuote({ ...b, rates, seasons, extras, priceOverrideCents: overrideCents }),
    [b, rates, seasons, extras, overrideCents],
  );

  const conflictsFor = (apartmentId: number) =>
    nights > 0 ? occupied.filter((o) => o.apartmentId === apartmentId && o.bookingId !== (b.id ?? -1) && overlaps(b.arrival, b.departure, o.start, o.end)) : [];
  const conflicts = b.apartmentId ? conflictsFor(b.apartmentId) : [];
  const blocking = BLOCKING_STATUSES.includes(b.status);
  const freeCount = nights > 0 ? apartments.filter((a) => a.active && conflictsFor(a.id).length === 0).length : 0;

  const addCatalogExtra = (e: Extra) =>
    setExtras((list) => {
      const existing = list.findIndex((x) => x.extraId === e.id);
      if (existing >= 0) return list.map((x, i) => (i === existing ? { ...x, quantity: x.quantity + 1 } : x));
      return [...list, { extraId: e.id, name: e.name, unit: e.unit, priceCents: e.priceCents, quantity: 1 }];
    });
  const updateExtra = (i: number, patch: Partial<BookingExtra>) => setExtras((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const input = (k: keyof EditorBooking, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      id={`f-${k}`}
      name={k}
      className={`input${fe[k] ? " error" : ""}`}
      value={String(b[k] ?? "")}
      onChange={(e) => set(k, (props.type === "number" ? Number(e.target.value) : e.target.value) as never)}
      {...props}
    />
  );
  // Website requests from private guests carry "privat" as company.
  const showVatId = b.inquiryType === "company" || !!b.vatId || (!!b.company.trim() && b.company.trim().toLowerCase() !== "privat");
  const err = (k: string) => fe[k] && <span className="field-error">{fe[k]}</span>;

  return (
    <form
      className="grid-3"
      noValidate
      onSubmit={(e) => {
        // Manual submit: a plain `action` prop would reset the form after every attempt (React 19).
        e.preventDefault();
        // With the clicked button, so "Speichern & Angebot senden" arrives as intent=offer.
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(fd));
      }}
    >
      {b.id && <input type="hidden" name="id" value={b.id} />}
      <input type="hidden" name="extras" value={JSON.stringify(extras)} />
      <input type="hidden" name="priceOverride" value={overrideOn ? overrideText : ""} />

      <div className="stack">
        <section className="card">
          <div className="card-head"><h2>Aufenthalt</h2></div>
          <div className="card-body form-grid">
            <div className="field">
              <label htmlFor="f-arrival">Anreise</label>
              {input("arrival", { type: "date", required: true })}
              {err("arrival")}
            </div>
            <div className="field">
              <label htmlFor="f-departure">Abreise</label>
              {input("departure", { type: "date", required: true, min: b.arrival || undefined })}
              {err("departure")}
            </div>
            <div className="field">
              <label htmlFor="f-guests">Personen</label>
              {input("guests", { type: "number", min: 1, max: 50, required: true })}
              {err("guests")}
            </div>
            <div className="field">
              <label htmlFor="f-status">Status</label>
              <select id="f-status" name="status" className="select" value={b.status} onChange={(e) => set("status", e.target.value as BookingStatus)}>
                {(Object.keys(STATUS_LABEL) as BookingStatus[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                ))}
              </select>
            </div>
            <div className="field full">
              <label htmlFor="f-apartmentId">Quartier</label>
              <select
                id="f-apartmentId"
                name="apartmentId"
                className={`select${fe.apartmentId ? " error" : ""}`}
                value={b.apartmentId ?? ""}
                onChange={(e) => set("apartmentId", e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Noch nicht zugeteilt (nur bei Anfragen)</option>
                {apartments.map((a) => {
                  const busy = conflictsFor(a.id).length > 0;
                  const state = nights <= 0 ? "" : busy ? " – belegt" : " – frei";
                  return (
                    <option key={a.id} value={a.id}>
                      {a.name}{a.notes ? ` (${a.notes})` : ""}{state}{!a.active ? " · inaktiv" : ""}
                    </option>
                  );
                })}
              </select>
              {nights > 0 && (
                <span className="small" style={{ color: apt ? (conflicts.length ? "var(--danger)" : "var(--success)") : "var(--muted)" }}>
                  {apt
                    ? conflicts.length
                      ? `Belegt: ${conflicts.map((x) => `${x.label} (${formatDate(x.start)}–${formatDate(x.end)})`).join(", ")}`
                      : `${apt.name} ist frei · bis ${apt.maxGuests} Pers.`
                    : `${freeCount} von ${apartments.filter((a) => a.active).length} Quartieren frei im Zeitraum`}
                </span>
              )}
              {err("apartmentId")}
            </div>
            {nights > 0 && (
              <p className="full muted small">
                {nightsLabel(nights)}
                {apt && nights < apt.minNights && <span style={{ color: "var(--warning)" }}> · unter dem Mindestaufenthalt von {apt.minNights} Nächten</span>}
                {apt && b.guests > apt.maxGuests && <span style={{ color: "var(--warning)" }}> · mehr Personen als vorgesehen ({apt.maxGuests})</span>}
              </p>
            )}
            <div className="field full">
              <label htmlFor="f-accessCodes">Zugangscodes</label>
              <textarea id="f-accessCodes" name="accessCodes" className="textarea" rows={2} value={b.accessCodes} onChange={(e) => set("accessCodes", e.target.value)}
                placeholder={"z. B. Haustür: 1234\nSchlüsselbox: 5678"} autoComplete="off" spellCheck={false} />
              <span className="muted small">Werden mit der Buchungsbestätigung an den Gast geschickt. Ohne Codes kann keine Bestätigung gesendet werden.</span>
            </div>
            {blocking && conflicts.length > 0 && (
              <p className="full alert alert-warning">Dieses Quartier ist im gewählten Zeitraum belegt. Bitte Zeitraum oder Quartier ändern.</p>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Gast</h2></div>
          <div className="card-body form-grid">
            <div className="field">
              <label htmlFor="f-firstName">Vorname</label>
              <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                <select name="salutation" className="select" aria-label="Anrede" value={b.salutation} onChange={(e) => set("salutation", e.target.value as Salutation)} style={{ width: 92, flex: "none" }}>
                  <option value="">Anrede</option>
                  <option value="Herr">Herr</option>
                  <option value="Frau">Frau</option>
                </select>
                {input("firstName", { autoComplete: "off" })}
              </div>
            </div>
            <div className="field"><label htmlFor="f-lastName">Nachname</label>{input("lastName", { autoComplete: "off" })}{err("lastName")}</div>
            <div className="field"><label htmlFor="f-company">Firma</label>{input("company", { autoComplete: "off" })}</div>
            <div className="field">
              <label htmlFor="f-inquiryType">Art</label>
              <select id="f-inquiryType" name="inquiryType" className="select" value={b.inquiryType} onChange={(e) => set("inquiryType", e.target.value)}>
                <option value="">–</option>
                <option value="private">Privat</option>
                <option value="company">Firma</option>
                <option value="longstay">Langzeit</option>
              </select>
            </div>
            <div className="field"><label htmlFor="f-email">E-Mail *</label>{input("email", { type: "email", autoComplete: "off", required: true })}{err("email")}</div>
            <div className="field"><label htmlFor="f-phone">Telefon *</label>{input("phone", { type: "tel", autoComplete: "off", required: true })}{err("phone")}</div>
            {showVatId ? (
              <div className="field">
                <label htmlFor="f-vatId">USt-IdNr. des Gastes</label>
                {input("vatId", { autoComplete: "off", placeholder: "z. B. DE123456789", spellCheck: false })}
                <span className="muted small">Erscheint auf der Rechnung.</span>
              </div>
            ) : (
              <input type="hidden" name="vatId" value="" />
            )}
            <div className="field">
              <label htmlFor="f-source">Quelle</label>
              <input id="f-source" name="source" className="input" list="sources" value={b.source} onChange={(e) => set("source", e.target.value)} placeholder="z. B. Telefon, Website, E-Mail" />
              <datalist id="sources">
                <option value="Telefon" /><option value="E-Mail" /><option value="Website" /><option value="WhatsApp" /><option value="Stammkunde" />
              </datalist>
            </div>
            <div className="field full">
              <label htmlFor="f-message">Nachricht des Gastes</label>
              <textarea id="f-message" name="message" className="textarea" rows={3} value={b.message} onChange={(e) => set("message", e.target.value)} />
            </div>
            <div className="field full">
              <label htmlFor="f-billingAddress">Rechnungsadresse</label>
              <textarea id="f-billingAddress" name="billingAddress" className="textarea" rows={3} value={b.billingAddress} onChange={(e) => set("billingAddress", e.target.value)} placeholder={"Straße Hausnummer\nPLZ Ort"} />
              <span className="muted small">Name und Firma kommen automatisch dazu. Wird für Rechnungen verwendet.</span>
            </div>
            <div className="field full">
              <label htmlFor="f-notes">Interne Notizen</label>
              <textarea id="f-notes" name="notes" className="textarea" rows={3} value={b.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Nur für Sie sichtbar" />
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Zusatzleistungen</h2></div>
          <div className="card-body stack">
            {catalog.length > 0 && (
              <div className="row">
                {catalog.map((e) => (
                  <button key={e.id} type="button" className="btn btn-sm" onClick={() => addCatalogExtra(e)} title={e.description || undefined}>
                    + {e.name} <span className="muted">{formatMoney(e.priceCents)} {EXTRA_UNIT_LABEL[e.unit]}</span>
                  </button>
                ))}
              </div>
            )}
            {extras.length > 0 && (
              <div className="table-wrap">
                <table className="table extras-table">
                  <thead>
                    <tr><th>Leistung</th><th>Preis</th><th>Menge</th><th className="right">Summe</th><th /></tr>
                  </thead>
                  <tbody>
                    {extras.map((e, i) => {
                      const lineCents = e.priceCents * e.quantity * extraMultiplier(e.unit, Math.max(0, nights), Math.max(1, b.guests));
                      return (
                        <tr key={`${i}-${e.name}-${e.priceCents}`}>
                          <td>{e.name}<div className="muted small">{EXTRA_UNIT_LABEL[e.unit]}</div></td>
                          <td style={{ width: 120 }}>
                            <input className="input input-sm" defaultValue={centsToInput(e.priceCents)} inputMode="decimal" aria-label="Preis"
                              onBlur={(ev) => { const c = parseMoney(ev.target.value); if (c != null) updateExtra(i, { priceCents: c }); }} />
                          </td>
                          <td style={{ width: 90 }}>
                            <input className="input input-sm" type="number" min={1} value={e.quantity} aria-label="Menge"
                              onChange={(ev) => updateExtra(i, { quantity: Math.max(1, Number(ev.target.value) || 1) })} />
                          </td>
                          <td className="right num nowrap">{formatMoney(lineCents)}</td>
                          <td className="right"><button type="button" className="btn-link danger" onClick={() => setExtras((l) => l.filter((_, j) => j !== i))}>Entfernen</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="row">
              <input className="input input-sm" placeholder="Eigene Leistung" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} style={{ flex: "2 1 180px", width: "auto" }} aria-label="Name der Leistung" />
              <input className="input input-sm" placeholder="Preis €" inputMode="decimal" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} style={{ flex: "1 1 90px", width: "auto" }} aria-label="Preis" />
              <select className="select input-sm" value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: e.target.value as ExtraUnit })} style={{ flex: "1 1 140px", width: "auto" }} aria-label="Einheit">
                {(Object.keys(EXTRA_UNIT_LABEL) as ExtraUnit[]).map((u) => <option key={u} value={u}>{EXTRA_UNIT_LABEL[u]}</option>)}
              </select>
              <button type="button" className="btn btn-sm" disabled={!custom.name.trim() || parseMoney(custom.price) == null}
                onClick={() => { setExtras((l) => [...l, { extraId: null, name: custom.name.trim(), unit: custom.unit, priceCents: parseMoney(custom.price) ?? 0, quantity: 1 }]); setCustom({ name: "", price: "", unit: "once" }); }}>
                Hinzufügen
              </button>
            </div>
          </div>
        </section>
      </div>

      <div className="stack" style={{ position: "sticky", top: 16 }}>
        <section className="card">
          <div className="card-head"><h2>Preis</h2></div>
          <div className="card-body stack">
            {nights <= 0 ? (
              <p className="muted">Zeitraum angeben, um den Preis zu berechnen.</p>
            ) : !b.apartmentId && !overrideOn ? (
              <p className="muted">Quartier wählen, um den Preis zu berechnen.</p>
            ) : (
              <div className="price-lines">
                {quote.lines.map((l, i) => (
                  <div key={i} className="price-line small"><span>{l.label}</span><span className="num nowrap">{formatMoney(l.cents)}</span></div>
                ))}
                <div className="price-total"><span>Gesamt</span><span className="num">{formatMoney(quote.totalCents)}</span></div>
              </div>
            )}
            <label className="check">
              <input type="checkbox" checked={overrideOn} onChange={(e) => { setOverrideOn(e.target.checked); if (e.target.checked && !overrideText) setOverrideText(centsToInput(quote.calculatedAccommodationCents)); }} />
              Übernachtungspreis manuell festlegen
            </label>
            {overrideOn && (
              <div className="field">
                <label htmlFor="f-override">Übernachtung gesamt (€)</label>
                <input id="f-override" className={`input${fe.priceOverride ? " error" : ""}`} inputMode="decimal" value={overrideText} onChange={(e) => setOverrideText(e.target.value)} />
                <span className="muted small">Berechnet wären {formatMoney(quote.calculatedAccommodationCents)}. Zusatzleistungen kommen dazu.</span>
                {err("priceOverride")}
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Zahlung</h2></div>
          <div className="card-body stack">
            <div className="field">
              <label htmlFor="f-paymentStatus">Status</label>
              <select id="f-paymentStatus" name="paymentStatus" className="select" value={b.paymentStatus} onChange={(e) => set("paymentStatus", e.target.value as PaymentStatus)}>
                {(Object.keys(PAYMENT_LABEL) as PaymentStatus[]).map((p) => <option key={p} value={p}>{PAYMENT_LABEL[p]}</option>)}
              </select>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="f-paid">Bezahlt (€)</label>
                <input id="f-paid" name="paid" className="input" inputMode="decimal" defaultValue={centsToInput(b.paidCents)} />
              </div>
              <div className="field">
                <label htmlFor="f-deposit">Kaution (€)</label>
                <input id="f-deposit" name="deposit" className="input" inputMode="decimal" defaultValue={centsToInput(b.depositCents)} />
              </div>
            </div>
          </div>
        </section>

        {state.error && <p className="alert alert-error" role="alert">{state.error}</p>}
        <div className="row">
          <button className="btn btn-primary" disabled={pending}>{pending ? "Speichern …" : b.id ? "Änderungen speichern" : "Buchung anlegen"}</button>
          {b.status === "request" && (
            <ResendGuardButton
              sentAt={booking.offerSentAt ?? null}
              question={`Das Angebot wurde bereits am ${booking.offerSentAt ? formatDateTime(booking.offerSentAt) : ""} gesendet. Möchten Sie es erneut senden? Der Gast bekommt dann ein neues Angebot, die Buttons im alten gelten nicht mehr.`}
              name="intent"
              value="offer"
              className="btn btn-success"
              disabled={pending || !b.apartmentId || !b.email}
              label={booking.offerSentAt ? "Speichern & Angebot erneut senden" : "Speichern & Angebot senden"}
            />
          )}
          <Link href={b.id ? `/buchungen/${b.id}` : "/buchungen"} className="btn btn-ghost">Abbrechen</Link>
        </div>
        {b.status === "request" && !b.apartmentId && <p className="muted small">Für ein Angebot bitte zuerst ein Quartier wählen.</p>}
      </div>
    </form>
  );
}
