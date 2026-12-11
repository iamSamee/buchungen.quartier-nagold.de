"use client";
/**
 * Quick actions for one booking: pick a quartier by hand (Quartier 1-10) and
 * confirm or reserve, decline, cancel. Quartiers that are taken in the period are
 * listed but cannot be picked.
 */
import { useActionState, useState } from "react";
import { changeStatus, sendOfferAction, type FormState } from "@/app/actions";
import { formatDateTime } from "@/lib/dates";
import type { BookingStatus } from "@/lib/types";
import { ResendGuardButton } from "./forms";

export type AptAvailability = { id: number; name: string; color: string; maxGuests: number; notes: string; busy: string[]; offered: string[] };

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

export function StatusActions({ id, status, guests, apartmentId, apartments, offerSentAt = null, hasEmail = true, pick = true }: {
  id: number; status: BookingStatus; guests: number; apartmentId: number | null; apartments: AptAvailability[];
  /** false: use the booking's own Quartier (chosen in the "Aufenthalt" card) instead of a picker. */
  pick?: boolean;
  /** For requests: when the last offer went out (asks before sending again). */
  offerSentAt?: string | null; hasEmail?: boolean;
}) {
  const [statusState, action, statusPending] = useActionState<FormState, FormData>(changeStatus, {});
  const [offerState, offerAction, offerPending] = useActionState<FormState, FormData>(sendOfferAction, {});
  const pending = statusPending || offerPending;
  // Show the message of whichever action ran last.
  const [last, setLast] = useState<"status" | "offer">("status");
  const state = last === "offer" ? offerState : statusState;
  const open = status === "request" || status === "option";
  const free = apartments.filter((a) => a.busy.length === 0);
  const current = apartments.find((a) => a.id === apartmentId && a.busy.length === 0);
  const [picked, setSelected] = useState<number | "">(current?.id ?? free[0]?.id ?? "");
  const selected = pick ? picked : current?.id ?? "";
  const sel = apartments.find((a) => a.id === selected);

  return (
    <div className="stack" style={{ gap: 10 }} aria-busy={pending || undefined}>
      {open && (
        <form action={action} className="stack" style={{ gap: 8 }}>
          <input type="hidden" name="id" value={id} />
          {pick ? (
            <div className="field">
              <label htmlFor={`apt-${id}`}>Quartier zuteilen</label>
              <select id={`apt-${id}`} name="apartmentId" className="select" value={selected} onChange={(e) => setSelected(e.target.value ? Number(e.target.value) : "")} required>
                {free.length === 0 && <option value="">Kein Quartier frei</option>}
                {apartments.map((a) => (
                  <option key={a.id} value={a.id} disabled={a.busy.length > 0}>
                    {a.name}{a.notes ? ` (${a.notes})` : ""} – {a.busy.length ? "belegt" : "frei"}
                    {!a.busy.length && a.offered.length ? ` · angeboten an ${a.offered.join(", ")}` : ""}
                    {a.id === apartmentId && status === "option" ? " · reserviert" : ""}
                  </option>
                ))}
              </select>
              <span className="small muted">
                {free.length} von {apartments.length} Quartieren frei im Zeitraum
                {sel && guests > sel.maxGuests && <span style={{ color: "var(--warning)" }}> · {sel.name} ist nur für {sel.maxGuests} Pers. vorgesehen</span>}
                {sel && sel.offered.length > 0 && <span style={{ color: "var(--warning)" }}> · {sel.name} ist schon {sel.offered.join(", ")} angeboten (wer zuerst annimmt, bekommt es)</span>}
              </span>
            </div>
          ) : (
            <>
              <input type="hidden" name="apartmentId" value={selected} />
              {!current && (
                <p className="small muted" style={{ margin: 0 }}>
                  {apartmentId ? "Das gewählte Quartier ist im Zeitraum belegt. " : "Noch kein Quartier zugeteilt. "}Bitte oben bei „Aufenthalt“ auf „Ändern“ klicken und ein freies Quartier wählen.
                </p>
              )}
            </>
          )}
          {(pick ? free.length > 0 : !!current) && (
            <div className="row" style={{ gap: 6 }} onClickCapture={(e) => setLast((e.target as HTMLElement).closest("[data-offer]") ? "offer" : "status")}>
              {status === "request" && (
                <span data-offer style={{ display: "contents" }}>
                  <ResendGuardButton
                    sentAt={offerSentAt}
                    question={`Das Angebot wurde bereits am ${offerSentAt ? formatDateTime(offerSentAt) : ""} gesendet. Möchten Sie es erneut senden? Der Gast bekommt dann ein neues Angebot, die Buttons im alten gelten nicht mehr.`}
                    formAction={offerAction}
                    className="btn btn-sm btn-primary"
                    disabled={!selected || !hasEmail || pending}
                    label={offerSentAt ? "Angebot erneut senden" : "Angebot senden"}
                  />
                </span>
              )}
              <button name="status" value="confirmed" className="btn btn-sm btn-success" disabled={!selected || pending}>Bestätigen</button>
              {!(status === "option" && selected === apartmentId) && (
                <button name="status" value="option" className="btn btn-sm" disabled={!selected || pending}>Reservieren</button>
              )}
            </div>
          )}
          {status === "request" && !hasEmail && <span className="small muted">Für ein Angebot fehlt die E-Mail-Adresse.</span>}
          {pick && apartments.some((a) => a.busy.length) && (
            <details className="small">
              <summary className="muted" style={{ cursor: "pointer" }}>Belegte Quartiere anzeigen</summary>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {apartments.filter((a) => a.busy.length).map((a) => <li key={a.id}><b>{a.name}</b>: {a.busy.join(", ")}</li>)}
              </ul>
            </details>
          )}
        </form>
      )}

      <div className="row" onClickCapture={() => setLast("status")}>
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
