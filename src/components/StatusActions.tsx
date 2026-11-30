"use client";
/**
 * Quick actions for one booking: confirm or reserve in a free apartment, decline,
 * cancel. Apartments that are taken in the period are shown but disabled.
 */
import { useActionState } from "react";
import { changeStatus, type FormState } from "@/app/actions";
import type { BookingStatus } from "@/lib/types";

export type AptAvailability = { id: number; name: string; color: string; maxGuests: number; busy: string[] };

function StatusButton({ id, status, apartmentId, label, className, action }: {
  id: number; status: BookingStatus; apartmentId?: number; label: string; className: string; action: (fd: FormData) => void;
}) {
  return (
    <form action={action} style={{ display: "contents" }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      {apartmentId != null && <input type="hidden" name="apartmentId" value={apartmentId} />}
      <button className={className}>{label}</button>
    </form>
  );
}

export function StatusActions({ id, status, guests, apartmentId, apartments, compact }: {
  id: number; status: BookingStatus; guests: number; apartmentId: number | null; apartments: AptAvailability[]; compact?: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(changeStatus, {});
  const open = status === "request" || status === "option";

  return (
    <div className="stack" style={{ gap: 10 }} aria-busy={pending || undefined}>
      {open && (
        <div className="avail-list">
          {apartments.map((a) => {
            const free = a.busy.length === 0;
            const tooMany = guests > a.maxGuests;
            const isCurrent = a.id === apartmentId;
            return (
              <div key={a.id} className={`avail-item${free ? "" : " busy"}`}>
                <span className="dot" style={{ background: a.color }} />
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{a.name}{isCurrent && status === "option" ? " · reserviert" : ""}</div>
                  <div className="small" style={{ color: free ? "var(--success)" : "var(--danger)" }}>
                    {free ? "Frei im Zeitraum" : `Belegt: ${a.busy.join(", ")}`}
                    {free && tooMany && <span style={{ color: "var(--warning)" }}> · nur {a.maxGuests} Pers. vorgesehen</span>}
                  </div>
                </div>
                {free && (
                  <div className="row" style={{ gap: 6 }}>
                    {!(isCurrent && status === "option") && !compact && (
                      <StatusButton id={id} status="option" apartmentId={a.id} label="Reservieren" className="btn btn-sm" action={action} />
                    )}
                    <StatusButton id={id} status="confirmed" apartmentId={a.id} label="Bestätigen" className="btn btn-sm btn-success" action={action} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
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
