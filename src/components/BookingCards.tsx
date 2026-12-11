"use client";
/**
 * Editing on the booking page: every card is always open and saves itself after a change.
 * Until a change is stored, the send actions (offer, confirmation, status) are locked so
 * nothing goes out with unsaved data.
 */
import Link from "next/link";
import { createContext, startTransition, useActionState, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/app/actions";
import { ExtrasEditor } from "@/components/ExtrasEditor";
import { formatDate, nightsBetween, nightsLabel, overlaps } from "@/lib/dates";
import { calculateQuote, centsToInput, extraMultiplier, formatMoney, parseMoney } from "@/lib/pricing";
import { BLOCKING_STATUSES, bookingPath, PAYMENT_LABEL, STATUS_LABEL, type Apartment, type BookingExtra, type BookingStatus, type Extra, type PaymentStatus, type Rate, type Season } from "@/lib/types";
import type { Occupied } from "@/components/BookingEditor";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const EditCtx = createContext<{ open: Set<string>; setOpen: (id: string, on: boolean) => void }>({ open: new Set(), setOpen: () => {} });

export function EditProvider({ children }: { children: ReactNode }) {
  const [open, setOpenSet] = useState<Set<string>>(new Set());
  const setOpen = useCallback((id: string, on: boolean) => setOpenSet((s) => {
    if (s.has(id) === on) return s;
    const n = new Set(s);
    if (on) n.add(id); else n.delete(id);
    return n;
  }), []);
  // Leaving the page with unsaved changes: let the browser ask.
  useEffect(() => {
    if (!open.size) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open.size]);
  const value = useMemo(() => ({ open, setOpen }), [open, setOpen]);
  return <EditCtx.Provider value={value}>{children}</EditCtx.Provider>;
}

/** Disables everything inside while any card is being edited. The tree stays the same, so typed text is kept. */
export function EditLock({ children }: { children: ReactNode }) {
  const { open } = useContext(EditCtx);
  const locked = open.size > 0;
  return (
    <fieldset disabled={locked} className="locked">
      {locked && <p className="alert alert-warning small" style={{ marginBottom: 10 }}>Eine Änderung ist noch nicht gespeichert. Bitte kurz warten oder den Fehler in der Karte beheben.</p>}
      {children}
    </fieldset>
  );
}

/**
 * A card whose fields are always open. Any change is saved by itself after a short pause
 * (no Save button). Until it is stored, the send buttons on the page stay locked.
 */
export function AutoCard({ id, title, badge, action, bookingId, children, footer }: {
  id: string; title: string; badge?: ReactNode; action: Action; bookingId: number; children: ReactNode;
  /** Shown below the fields, outside the form (may contain its own forms). */
  footer?: ReactNode;
}) {
  const { setOpen } = useContext(EditCtx);
  const ref = useRef<HTMLFormElement>(null);
  const [changes, setChanges] = useState(0);
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});

  useEffect(() => {
    if (!changes) return;
    const t = setTimeout(() => {
      if (!ref.current) return;
      const fd = new FormData(ref.current);
      setChanges(0);
      startTransition(() => formAction(fd));
    }, 800);
    return () => clearTimeout(t);
  }, [changes, formAction]);

  const unsaved = changes > 0 || pending || !!state.error;
  useEffect(() => { setOpen(id, unsaved); }, [id, unsaved, setOpen]);

  return (
    <section className="card" id={id}>
      <div className="card-head">
        <h2>{title}</h2>
        {badge}
        <span className="muted small" role="status" style={{ marginLeft: "auto" }}>
          {changes > 0 || pending ? "Speichern …" : state.error ? "Nicht gespeichert" : state.ok ? "Gespeichert" : ""}
        </span>
      </div>
      <form
        ref={ref}
        className="card-body stack"
        noValidate
        onChange={() => setChanges((n) => n + 1)}
        onSubmit={(e) => { e.preventDefault(); setChanges((n) => n + 1); }}
      >
        <input type="hidden" name="id" value={bookingId} />
        {children}
        {state.error && (
          <div className="alert alert-error" role="alert">
            {state.error}
            {state.fieldErrors && Object.keys(state.fieldErrors).length > 0 && (
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {[...new Set(Object.values(state.fieldErrors))].map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
          </div>
        )}
      </form>
      {footer && <div className="card-body stack" style={{ paddingTop: 0 }}>{footer}</div>}
    </section>
  );
}

type Pricing = { apartments: Apartment[]; rates: Rate[]; seasons: Season[]; occupied: Occupied[] };

const busyText = (list: Occupied[]) => list.map((x) => `${x.label} (${formatDate(x.start)}–${formatDate(x.end)})`).join(", ");

/** Dates, persons and Quartier of a single booking, with live availability and price. */
export function StayFields({ booking, apartments, rates, seasons, occupied }: Pricing & {
  booking: { id: number; status: BookingStatus; arrival: string; departure: string; guests: number; apartmentId: number | null; extras: BookingExtra[]; priceOverrideCents: number | null };
}) {
  const [arrival, setArrival] = useState(booking.arrival);
  const [departure, setDeparture] = useState(booking.departure);
  const [guests, setGuests] = useState(booking.guests);
  const [apartmentId, setApartmentId] = useState<number | null>(booking.apartmentId);
  const nights = nightsBetween(arrival, departure);
  const busyFor = (aptId: number) =>
    nights > 0 ? occupied.filter((o) => o.apartmentId === aptId && o.bookingId !== booking.id && overlaps(arrival, departure, o.start, o.end)) : [];
  const apt = apartments.find((a) => a.id === apartmentId);
  const busy = apartmentId ? busyFor(apartmentId) : [];
  const quote = calculateQuote({ arrival, departure, guests, apartmentId, extras: booking.extras, priceOverrideCents: booking.priceOverrideCents, rates, seasons });

  return (
    <div className="form-grid">
      <div className="field">
        <label htmlFor="s-arrival">Anreise</label>
        <input id="s-arrival" name="arrival" type="date" className="input" value={arrival} onChange={(e) => setArrival(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="s-departure">Abreise</label>
        <input id="s-departure" name="departure" type="date" className="input" value={departure} min={arrival || undefined} onChange={(e) => setDeparture(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="s-guests">Personen</label>
        <input id="s-guests" name="guests" type="number" min={1} max={50} className="input" value={guests} onChange={(e) => setGuests(Number(e.target.value))} required />
      </div>
      <div className="field">
        <label htmlFor="s-apartmentId">Quartier</label>
        <select id="s-apartmentId" name="apartmentId" className="select" value={apartmentId ?? ""} onChange={(e) => setApartmentId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{BLOCKING_STATUSES.includes(booking.status) ? "Bitte wählen …" : "Noch nicht zugeteilt"}</option>
          {apartments.filter((a) => a.active || a.id === booking.apartmentId).map((a) => (
            <option key={a.id} value={a.id}>{a.name}{a.notes ? ` (${a.notes})` : ""}{nights <= 0 ? "" : busyFor(a.id).length ? " – belegt" : " – frei"}</option>
          ))}
        </select>
      </div>
      {nights > 0 && (
        <p className="full small" style={{ margin: 0 }}>
          <span className="muted">{nightsLabel(nights)}</span>
          {apt && (busy.length
            ? <span style={{ color: "var(--danger)" }}> · {apt.name} belegt: {busyText(busy)}</span>
            : <span style={{ color: "var(--success)" }}> · {apt.name} ist frei</span>)}
          {apt && nights < apt.minNights && <span style={{ color: "var(--warning)" }}> · unter dem Mindestaufenthalt von {apt.minNights} Nächten</span>}
          {apt && guests > apt.maxGuests && <span style={{ color: "var(--warning)" }}> · mehr Personen als vorgesehen ({apt.maxGuests})</span>}
          {apt && <> · Preis: <b className="num">{formatMoney(quote.totalCents)}</b></>}
        </p>
      )}
    </div>
  );
}

export type StayPart = {
  id: number; ref: string; status: BookingStatus; apartmentId: number | null; guests: number;
  extras: BookingExtra[]; priceOverrideCents: number | null;
};

/** Several Quartiere in one request: shared dates, one row per Quartier with persons and price. */
export function GroupStayFields({ arrival: a0, departure: d0, parts, current, apartments, rates, seasons, occupied, removeAction }: Pricing & {
  arrival: string; departure: string; parts: StayPart[]; current: number; removeAction: Action;
}) {
  const [removing, setRemoving] = useState<number | null>(null);
  const [removeError, setRemoveError] = useState("");
  const remove = (id: number) => {
    setRemoving(id);
    setRemoveError("");
    const fd = new FormData();
    fd.set("id", String(id));
    startTransition(async () => {
      const r = await removeAction({}, fd);
      if (r.error) setRemoveError(r.error);
      setRemoving(null);
    });
  };
  const [arrival, setArrival] = useState(a0);
  const [departure, setDeparture] = useState(d0);
  // Local edits on top of the stored parts, so added or removed parts show up right away.
  type Edit = { apartmentId: number | null; guests: number };
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const rows = parts.map((p) => ({ id: p.id, ...(edits[p.id] ?? { apartmentId: p.apartmentId, guests: p.guests }) }));
  const nights = nightsBetween(arrival, departure);
  const ids = new Set(parts.map((p) => p.id));
  const busyFor = (aptId: number) =>
    nights > 0 ? occupied.filter((o) => o.apartmentId === aptId && !(o.bookingId && ids.has(o.bookingId)) && overlaps(arrival, departure, o.start, o.end)) : [];
  const set = (id: number, patch: Partial<Edit>) => setEdits((e) => {
    const p = parts.find((x) => x.id === id)!;
    return { ...e, [id]: { ...(e[id] ?? { apartmentId: p.apartmentId, guests: p.guests }), ...patch } };
  });
  const closed = (s: BookingStatus) => s === "declined" || s === "cancelled";
  const quotes = new Map(parts.map((p) => {
    const row = rows.find((r) => r.id === p.id)!;
    return [p.id, calculateQuote({ arrival, departure, guests: row.guests, apartmentId: row.apartmentId, extras: p.extras, priceOverrideCents: p.priceOverrideCents, rates, seasons })];
  }));
  const total = parts.filter((p) => !closed(p.status)).reduce((t, p) => t + quotes.get(p.id)!.totalCents, 0);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="s-arrival">Anreise (alle Quartiere)</label>
          <input id="s-arrival" name="arrival" type="date" className="input" value={arrival} onChange={(e) => setArrival(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="s-departure">Abreise (alle Quartiere)</label>
          <input id="s-departure" name="departure" type="date" className="input" value={departure} min={arrival || undefined} onChange={(e) => setDeparture(e.target.value)} required />
        </div>
      </div>
      <div className="group-list">
        {parts.map((p, i) => {
          const row = rows.find((r) => r.id === p.id)!;
          if (closed(p.status)) {
            return (
              <div key={p.id} className="group-item">
                <div className="row small" style={{ gap: 8 }}><b>{i + 1}.</b> <Link href={bookingPath(p)}>{p.ref}</Link> <span className="muted">{STATUS_LABEL[p.status]}, wird nicht geändert</span></div>
              </div>
            );
          }
          const busy = row.apartmentId ? busyFor(row.apartmentId) : [];
          const dup = row.apartmentId != null && rows.some((r) => r.id !== p.id && r.apartmentId === row.apartmentId && !closed(parts.find((x) => x.id === r.id)!.status));
          const apt = apartments.find((a) => a.id === row.apartmentId);
          const quote = quotes.get(p.id)!;
          return (
            <div key={p.id} className={`group-item${p.id === current ? " current" : ""}`}>
              <input type="hidden" name="part" value={p.id} />
              <div className="row" style={{ gap: 8 }}>
                <b>{i + 1}.</b>
                <select name={`apt_${p.id}`} className="select" aria-label={`Quartier für Teil ${i + 1}`} value={row.apartmentId ?? ""} style={{ flex: "2 1 200px", width: "auto" }}
                  onChange={(e) => set(p.id, { apartmentId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Bitte Quartier wählen …</option>
                  {apartments.filter((a) => a.active || a.id === p.apartmentId).map((a) => {
                    const elsewhere = rows.some((r) => r.id !== p.id && r.apartmentId === a.id && !closed(parts.find((x) => x.id === r.id)!.status));
                    return <option key={a.id} value={a.id}>{a.name} – {nights > 0 && busyFor(a.id).length ? "belegt" : elsewhere ? "schon in dieser Anfrage" : "frei"}</option>;
                  })}
                </select>
                <input name={`guests_${p.id}`} type="number" min={1} max={50} className="input" aria-label={`Personen für Teil ${i + 1}`} value={row.guests}
                  onChange={(e) => set(p.id, { guests: Number(e.target.value) })} style={{ flex: "0 0 72px", width: 72 }} />
                <span className="small muted">Pers.</span>
                <b className="num small" style={{ marginLeft: "auto" }}>{apt || p.priceOverrideCents != null ? formatMoney(quote.totalCents) : "–"}</b>
              </div>
              <div className="row small" style={{ gap: 8 }}>
                {p.id === current ? <span className="muted">diese Seite</span> : <Link href={bookingPath(p)}>{p.ref}</Link>}
                {p.status !== "request" && <span className="muted">{STATUS_LABEL[p.status]}</span>}
                <span className="spacer" />
                {i > 0 && p.id !== current && p.status === "request" && (
                  <button type="button" className="btn-link danger" disabled={removing != null} onClick={() => remove(p.id)}>
                    {removing === p.id ? "Entfernen …" : "Entfernen"}
                  </button>
                )}
              </div>
              {(busy.length > 0 || dup || (apt && row.guests > apt.maxGuests)) && (
                <span className="small" style={{ color: busy.length || dup ? "var(--danger)" : "var(--warning)" }}>
                  {busy.length ? `Belegt: ${busyText(busy)}` : dup ? "Dieses Quartier ist schon in einem anderen Teil gewählt." : `${apt?.name} ist nur für ${apt?.maxGuests} Pers. vorgesehen.`}
                </span>
              )}
            </div>
          );
        })}
        <div className="row small" style={{ justifyContent: "space-between" }}>
          <span className="muted">{nights > 0 ? nightsLabel(nights) : "Zeitraum prüfen"} · {rows.reduce((t, r) => t + (r.guests || 0), 0)} Personen</span>
          <span>Gesamt <b className="num">{formatMoney(total)}</b></span>
        </div>
      </div>
      {removeError && <p className="alert alert-error small" role="alert">{removeError}</p>}
      <p className="muted small" style={{ margin: 0 }}>Zusatzleistungen und manuelle Preise stehen in den eigenen Karten auf der Seite des jeweiligen Teils.</p>
    </div>
  );
}

/** Manual price and payment of one booking, with the live total. */
export function PriceFields({ booking, rates, seasons }: {
  booking: { arrival: string; departure: string; guests: number; apartmentId: number | null; extras: BookingExtra[]; priceOverrideCents: number | null;
    paymentStatus: PaymentStatus; paidCents: number; depositCents: number };
  rates: Rate[]; seasons: Season[];
}) {
  const extras = booking.extras;
  const [overrideOn, setOverrideOn] = useState(booking.priceOverrideCents != null);
  const [overrideText, setOverrideText] = useState(centsToInput(booking.priceOverrideCents));
  const overrideCents = overrideOn ? parseMoney(overrideText) : null;
  const quote = calculateQuote({ ...booking, extras, priceOverrideCents: overrideCents, rates, seasons });

  return (
    <>
      <input type="hidden" name="priceOverride" value={overrideOn ? overrideText : ""} />
      <div className="price-lines">
        {quote.lines.map((l, i) => (
          <div key={i} className="price-line small"><span>{l.label}</span><span className="num nowrap">{formatMoney(l.cents)}</span></div>
        ))}
        <div className="price-total"><span>Gesamt</span><span className="num">{formatMoney(quote.totalCents)}</span></div>
      </div>
      <label className="check">
        <input type="checkbox" checked={overrideOn} onChange={(e) => { setOverrideOn(e.target.checked); if (e.target.checked && !overrideText) setOverrideText(centsToInput(quote.calculatedAccommodationCents)); }} />
        Übernachtungspreis manuell festlegen
      </label>
      {overrideOn && (
        <div className="field">
          <label htmlFor="p-override">Übernachtung gesamt (€)</label>
          <input id="p-override" className="input" inputMode="decimal" value={overrideText} onChange={(e) => setOverrideText(e.target.value)} />
          <span className="muted small">Berechnet wären {formatMoney(quote.calculatedAccommodationCents)}. Zusatzleistungen kommen dazu.</span>
        </div>
      )}
      <p className="label" style={{ margin: "4px 0 0" }}>Zahlung</p>
      <div className="field">
        <label htmlFor="p-paymentStatus">Status</label>
        <select id="p-paymentStatus" name="paymentStatus" className="select" defaultValue={booking.paymentStatus}>
          {(Object.keys(PAYMENT_LABEL) as PaymentStatus[]).map((p) => <option key={p} value={p}>{PAYMENT_LABEL[p]}</option>)}
        </select>
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="p-paid">Bezahlt (€)</label>
          <input id="p-paid" name="paid" className="input" inputMode="decimal" defaultValue={centsToInput(booking.paidCents)} />
        </div>
        <div className="field">
          <label htmlFor="p-deposit">Kaution (€)</label>
          <input id="p-deposit" name="deposit" className="input" inputMode="decimal" defaultValue={centsToInput(booking.depositCents)} />
        </div>
      </div>
    </>
  );
}

/**
 * Extras of one booking (Endreinigung, Bettwäsche …), always open: every change is saved
 * right away (short delay while typing). Offer and confirmation wait until it is saved.
 */
export function ExtrasLive({ bookingId, booking, catalog, action }: {
  bookingId: number; booking: { arrival: string; departure: string; guests: number; extras: BookingExtra[] }; catalog: Extra[]; action: Action;
}) {
  const { setOpen } = useContext(EditCtx);
  const [extras, setExtrasState] = useState<BookingExtra[]>(booking.extras);
  const [dirty, setDirty] = useState(false);
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const setExtras = (f: (list: BookingExtra[]) => BookingExtra[]) => { setExtrasState(f); setDirty(true); };

  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => {
      const fd = new FormData();
      fd.set("id", String(bookingId));
      fd.set("extras", JSON.stringify(extras));
      setDirty(false);
      startTransition(() => formAction(fd));
    }, 600);
    return () => clearTimeout(t);
  }, [extras, dirty, bookingId, formAction]);

  // Lock the send buttons until the change is stored.
  useEffect(() => { setOpen("extras", dirty || pending); }, [dirty, pending, setOpen]);

  const nights = nightsBetween(booking.arrival, booking.departure);
  const sum = extras.reduce((t, e) => t + e.priceCents * e.quantity * extraMultiplier(e.unit, Math.max(0, nights), Math.max(1, booking.guests)), 0);
  const status = dirty || pending ? "Speichern …" : state.error ? "" : state.ok ? "Gespeichert" : "";
  return (
    <div className="stack" style={{ gap: 12 }}>
      {catalog.length === 0 && <p className="muted small" style={{ margin: 0 }}>Feste Leistungen mit Preis lassen sich unter „Preise & Extras“ anlegen. Hier geht auch eine eigene Leistung.</p>}
      <ExtrasEditor extras={extras} setExtras={setExtras} catalog={catalog} nights={nights} guests={booking.guests} />
      {state.error && <p className="alert alert-error small" role="alert">{state.error}</p>}
      <div className="row small" style={{ justifyContent: "space-between" }}>
        <span className="muted" role="status">{status}</span>
        {extras.length > 0 && <span>Zusatzleistungen gesamt <b className="num">{formatMoney(sum)}</b></span>}
      </div>
    </div>
  );
}
