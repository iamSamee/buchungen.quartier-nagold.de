"use client";
/**
 * Quick actions for one booking: pick a quartier by hand (Quartier 1-10) and
 * confirm or reserve, decline, cancel. Quartiers that are taken in the period are
 * listed but cannot be picked.
 */
import { useActionState, useState } from "react";
import { changeStatus, type FormState } from "@/app/actions";
import type { BookingStatus } from "@/lib/types";

export type AptAvailability = { id: number; name: string; color: string; maxGuests: number; notes: string; busy: string[] };

function StatusButton({ id, status, label, className, action }: {
  id: number; status: BookingStatus; label: string; className: string; action: (fd: FormData) => void;
}) {
  return (
    <form action={action} style={{ display: "contents" }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button className={className}>{label}</button>
    </form>
  );
}

export function StatusActions({ id, status, guests, apartmentId, apartments }: {
  id: number; status: BookingStatus; guests: number; apartmentId: number | null; apartments: AptAvailability[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(changeStatus, {});
  const open = status === "request" || status === "option";
  const free = apartments.filter((a) => a.busy.length === 0);
  const current = apartments.find((a) => a.id === apartmentId && a.busy.length === 0);
  const [selected, setSelected] = useState<number | "">(current?.id ?? free[0]?.id ?? "");
  const sel = apartments.find((a) => a.id === selected);

  return (
    <div className="stack" style={{ gap: 10 }} aria-busy={pending || undefined}>
      {open && (
        <form action={action} className="stack" style={{ gap: 8 }}>
          <input type="hidden" name="id" value={id} />
          <div className="field">
            <label htmlFor={`apt-${id}`}>Quartier zuteilen</label>
            <select id={`apt-${id}`} name="apartmentId" className="select" value={selected} onChange={(e) => setSelected(e.target.value ? Number(e.target.value) : "")} required>
              {free.length === 0 && <option value="">Kein Quartier frei</option>}
              {apartments.map((a) => (
                <option key={a.id} value={a.id} disabled={a.busy.length > 0}>
                  {a.name}{a.notes ? ` (${a.notes})` : ""} – {a.busy.length ? "belegt" : "frei"}
                  {a.id === apartmentId && status === "option" ? " · reserviert" : ""}
                </option>
              ))}
            </select>
            <span className="small muted">
              {free.length} von {apartments.length} Quartieren frei im Zeitraum
              {sel && guests > sel.maxGuests && <span style={{ color: "var(--warning)" }}> · {sel.name} ist nur für {sel.maxGuests} Pers. vorgesehen</span>}
            </span>
          </div>
          {free.length > 0 && (
            <div className="row" style={{ gap: 6 }}>
              <button name="status" value="confirmed" className="btn btn-sm btn-success" disabled={!selected}>Bestätigen</button>
              {!(status === "option" && selected === apartmentId) && (
                <button name="status" value="option" className="btn btn-sm" disabled={!selected}>Reservieren</button>
              )}
            </div>
          )}
          {apartments.some((a) => a.busy.length) && (
            <details className="small">
              <summary className="muted" style={{ cursor: "pointer" }}>Belegte Quartiere anzeigen</summary>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {apartments.filter((a) => a.busy.length).map((a) => <li key={a.id}><b>{a.name}</b>: {a.busy.join(", ")}</li>)}
              </ul>
            </details>
          )}
        </form>
      )}

      <div className="row">
        {status === "request" && <StatusButton id={id} status="declined" label="Anfrage ablehnen" className="btn btn-sm btn-danger" action={action} />}
        {(status === "option" || status === "confirmed") && (
          <StatusButton id={id} status="cancelled" label="Stornieren" className="btn btn-sm btn-danger" action={action} />
        )}
        {(status === "declined" || status === "cancelled") && (
          <StatusButton id={id} status="request" label="Wieder als Anfrage öffnen" className="btn btn-sm" action={action} />
        )}
        {status === "option" && <span className="muted small">Reserviert = blockiert den Zeitraum, ist aber noch nicht fest bestätigt.</span>}
      </div>

      {state.error && <p className="alert alert-error" role="alert">{state.error}</p>}
      {state.ok && <p className="alert alert-success" role="status">{state.ok}</p>}
    </div>
  );
}
