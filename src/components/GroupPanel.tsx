/**
 * Several Quartiere in one request (booking group): one row per Quartier with persons and
 * price, plus "add Quartier" and confirm / decline for all. Quartier and persons are
 * changed in the "Aufenthalt & Quartiere" card.
 * Server component; the forms post to server actions.
 */
import Link from "next/link";
import { bookingPath } from "@/lib/types";
import { addGroupMemberAction, groupStatusAction, removeGroupMemberAction, splitGroupAction } from "@/app/actions";
import { formatMoney } from "@/lib/pricing";
import { listApartments, type BookingRow } from "@/lib/repo";
import { ActionForm } from "./forms";
import { ApartmentDot, StatusBadge } from "./ui";

type Member = BookingRow;

export function GroupPanel({ current, members, rooms, list = true }: { current: number; members: Member[]; rooms: number; list?: boolean }) {
  const lead = members[0];
  const open = members.some((m) => m.status === "request");
  const apartments = listApartments();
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

      {list && members.length > 1 && (
        <div className="group-list">
          {members.map((m, i) => {
            const apt = apartments.find((a) => a.id === m.apartmentId);
            return (
              <div key={m.id} className={`group-item${m.id === current ? " current" : ""}`}>
                <div className="row" style={{ gap: 8 }}>
                  <b>{i + 1}.</b>
                  {m.id === current ? <span className="muted small">diese Seite</span> : <Link href={bookingPath(m)} className="small">{m.ref}</Link>}
                  <StatusBadge status={m.status} />
                  <span className="spacer" />
                  <span className="small">{m.guests} Pers.</span>
                  <b className="num small">{m.totalCents > 0 ? formatMoney(m.totalCents) : "–"}</b>
                </div>
                <div className="row small" style={{ gap: 6 }}>
                  {apt ? <><ApartmentDot color={apt.color} /><span>{apt.name}</span></> : <span style={{ color: "var(--warning)" }}>Noch kein Quartier gewählt</span>}
                  <span className="spacer" />
                  {i > 0 && m.status === "request" && (
                    <ActionForm action={removeGroupMemberAction}>
                      <input type="hidden" name="id" value={m.id} />
                      <button className="btn-link danger small" title="Dieses Quartier aus der Anfrage entfernen">Entfernen</button>
                    </ActionForm>
                  )}
                </div>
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
