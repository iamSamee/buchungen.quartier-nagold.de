/**
 * Several Quartiere in one request (booking group): one row per Quartier with its own
 * Quartier picker, persons and price, plus "add Quartier" and confirm / decline for all.
 * Server component; the forms post to server actions.
 */
import Link from "next/link";
import { addGroupMemberAction, assignApartmentAction, groupStatusAction, removeGroupMemberAction, splitGroupAction } from "@/app/actions";
import { formatMoney } from "@/lib/pricing";
import { availabilityFor } from "@/lib/view";
import type { BookingRow } from "@/lib/repo";
import { ActionForm } from "./forms";
import { AutoSubmitSelect } from "./AutoSubmitSelect";
import { StatusBadge } from "./ui";

type Member = BookingRow;

export function GroupPanel({ current, members, rooms }: { current: number; members: Member[]; rooms: number }) {
  const lead = members[0];
  const open = members.some((m) => m.status === "request");
  const used = new Map(members.filter((m) => m.apartmentId).map((m) => [m.apartmentId as number, m.id]));
  const total = members.filter((m) => !["declined", "cancelled"].includes(m.status)).reduce((t, m) => t + m.totalCents, 0);

  return (
    <div className="stack" style={{ gap: 12 }}>
      {open && rooms > members.length && (
        <ActionForm action={splitGroupAction}>
          <input type="hidden" name="id" value={lead.id} />
          <input type="hidden" name="rooms" value={rooms} />
          <p className="alert alert-warning small" style={{ margin: 0 }}>
            Der Gast möchte <b>{rooms} Quartiere</b>{members.length > 1 ? `, die Anfrage hat erst ${members.length}` : ""}.
            {members.length === 1 && lead.guests > 1 ? ` Die ${lead.guests} Personen werden auf die Quartiere verteilt (später änderbar).` : ""}
          </p>
          <div><button className="btn btn-sm btn-primary">In {rooms} Quartiere aufteilen</button></div>
        </ActionForm>
      )}

      {members.length > 1 && (
        <div className="group-list">
          {members.map((m, i) => {
            const apartments = m.status === "request" ? availabilityFor(m.arrival, m.departure, m.id) : [];
            return (
              <div key={m.id} className={`group-item${m.id === current ? " current" : ""}`}>
                <div className="row" style={{ gap: 8 }}>
                  <b>{i + 1}.</b>
                  {m.id === current ? <span className="muted small">diese Seite</span> : <Link href={`/buchungen/${m.id}`} className="small">{m.ref}</Link>}
                  <StatusBadge status={m.status} />
                  <span className="spacer" />
                  <span className="small">{m.guests} Pers.</span>
                  <b className="num small">{m.totalCents > 0 ? formatMoney(m.totalCents) : "–"}</b>
                </div>
                {m.status === "request" ? (
                  <div className="row" style={{ gap: 6, alignItems: "flex-start" }}>
                    <ActionForm action={assignApartmentAction} className="grow">
                      <input type="hidden" name="id" value={m.id} />
                      <div className="row" style={{ gap: 6 }}>
                        <AutoSubmitSelect key={m.apartmentId ?? "none"} name="apartmentId" className="select" defaultValue={m.apartmentId ?? ""} aria-label={`Quartier für Teil ${i + 1}`} required style={{ flex: 1, width: "auto" }}>
                          <option value="">Bitte Quartier wählen …</option>
                          {apartments.map((a) => {
                            const elsewhere = used.has(a.id) && used.get(a.id) !== m.id;
                            return (
                              <option key={a.id} value={a.id} disabled={a.busy.length > 0 || elsewhere}>
                                {a.name} – {a.busy.length ? "belegt" : elsewhere ? "schon in dieser Anfrage" : "frei"}
                                {!a.busy.length && !elsewhere && a.offered.length ? ` · angeboten an ${a.offered.join(", ")}` : ""}
                              </option>
                            );
                          })}
                        </AutoSubmitSelect>
                      </div>
                    </ActionForm>
                    {i > 0 && (
                      <ActionForm action={removeGroupMemberAction}>
                        <input type="hidden" name="id" value={m.id} />
                        <button className="btn btn-sm" title="Dieses Quartier aus der Anfrage entfernen">Entfernen</button>
                      </ActionForm>
                    )}
                  </div>
                ) : null}
                {m.status === "request" && <Link href={`/buchungen/${m.id}/bearbeiten`} className="small">Personen, Preis oder Extras ändern</Link>}
              </div>
            );
          })}
          <div className="row small" style={{ justifyContent: "space-between" }}>
            <span className="muted">{members.length} Quartiere · {members.reduce((t, m) => t + m.guests, 0)} Personen</span>
            <span>Gesamt <b className="num">{formatMoney(total)}</b></span>
          </div>
        </div>
      )}

      {open && (
        <div className="row" style={{ gap: 6 }}>
          <ActionForm action={addGroupMemberAction}>
            <input type="hidden" name="id" value={lead.id} />
            <button className="btn btn-sm">+ Weiteres Quartier</button>
          </ActionForm>
          {members.length > 1 && (
            <ActionForm action={groupStatusAction}>
              <input type="hidden" name="id" value={lead.id} />
              <div className="row" style={{ gap: 6 }}>
                <button name="status" value="confirmed" className="btn btn-sm btn-success">Alle bestätigen</button>
                <button name="status" value="declined" className="btn btn-sm btn-danger">Alle ablehnen</button>
              </div>
            </ActionForm>
          )}
        </div>
      )}
    </div>
  );
}
