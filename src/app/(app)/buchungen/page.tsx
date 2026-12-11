import Link from "next/link";
import { bookingPath } from "@/lib/types";
import { requirePage } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { deleteBookingsAction } from "@/app/actions";
import { ConfirmButton, SelectAll } from "@/components/forms";
import { formatDate, nightsBetween, nightsLabel } from "@/lib/dates";
import { formatMoney } from "@/lib/pricing";
import { guestName, listApartments, listBookings, type BookingFilter } from "@/lib/repo";
import { ApartmentDot, PageHead, PaymentBadge, StatusBadge, Tabs } from "@/components/ui";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Buchungen" };

const TABS: { key: BookingFilter; label: string }[] = [
  { key: "upcoming", label: "Kommend" },
  { key: "current", label: "Aktuell" },
  { key: "past", label: "Vergangen" },
  { key: "cancelled", label: "Abgelehnt / Storniert" },
  { key: "all", label: "Alle" },
];

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; geloescht?: string }> }) {
  const user = await requirePage("buchungen");
  const admin = isAdmin(user);
  const sp = await searchParams;
  const tab = (TABS.find((t) => t.key === sp.tab)?.key ?? "upcoming") as BookingFilter;
  const q = (sp.q ?? "").slice(0, 100);
  const rows = listBookings(tab, q);
  const apartments = new Map(listApartments().map((a) => [a.id, a]));
  const href = (key: string) => `/buchungen?tab=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <>
      <PageHead
        title="Buchungen"
        subtitle={<>Bestätigte und reservierte Buchungen, auch vergangene. Offene Anfragen stehen unter <Link href="/anfragen">Anfragen</Link>.</>}
        actions={<Link href="/buchungen/neu" className="btn btn-primary"><Icon name="plus" size={16} /> Neue Buchung</Link>}
      />
      {sp.geloescht === "0" && <p className="alert alert-warning" style={{ marginBottom: 16 }}>Nichts ausgewählt.</p>}
      {sp.geloescht && sp.geloescht !== "0" && <p className="alert alert-success" style={{ marginBottom: 16 }}>{Number(sp.geloescht) > 1 ? `${sp.geloescht} Einträge gelöscht.` : "Gelöscht."}</p>}

      <form className="row" style={{ marginBottom: 12 }} role="search">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={q} className="input" placeholder="Suche nach Name, Firma, E-Mail, Telefon oder Buchungsnummer" style={{ maxWidth: 440 }} aria-label="Suche" />
        <button className="btn">Suchen</button>
        {q && <Link href={href(tab).replace(/&q=.*/, "")} className="btn btn-ghost">Zurücksetzen</Link>}
      </form>

      <Tabs active={tab} items={TABS.map((t) => ({ key: t.key, label: t.label, href: href(t.key), count: t.key === tab ? rows.length : undefined }))} />

      <form action={deleteBookingsAction} className="card table-wrap">
        <input type="hidden" name="back" value={href(tab)} />
        {rows.length === 0 ? (
          <p className="empty">{q ? "Keine Treffer." : "Keine Buchungen in dieser Ansicht."}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                {admin && <th style={{ width: 32 }}><SelectAll /></th>}
                <th>Gast</th>
                <th>Zeitraum</th>
                <th className="hide-mobile">Quartier</th>
                <th className="hide-mobile">Pers.</th>
                <th>Status</th>
                <th className="hide-mobile">Zahlung</th>
                <th className="right">Betrag</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const a = b.apartmentId ? apartments.get(b.apartmentId) : undefined;
                return (
                  <tr key={b.id} className="clickable">
                    {admin && <td><input type="checkbox" name="id" value={b.id} aria-label={`${guestName(b)} auswählen`} /></td>}
                    <td>
                      <Link href={bookingPath(b)} className="primary">{guestName(b)}</Link>
                      <div className="muted small">{b.ref}{b.company && b.firstName ? ` · ${b.company}` : ""}</div>
                    </td>
                    <td className="nowrap">
                      {formatDate(b.arrival)} – {formatDate(b.departure)}
                      <div className="muted small">{nightsLabel(nightsBetween(b.arrival, b.departure))}</div>
                    </td>
                    <td className="hide-mobile">{a ? <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><ApartmentDot color={a.color} />{a.name}</span> : <span className="muted">–</span>}</td>
                    <td className="hide-mobile num">{b.guests}</td>
                    <td><StatusBadge status={b.status} /></td>
                    <td className="hide-mobile">{b.status === "confirmed" || b.status === "option" ? <PaymentBadge status={b.paymentStatus} /> : <span className="muted">–</span>}</td>
                    <td className="right num nowrap">{formatMoney(b.totalCents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {admin && rows.length > 0 && (
          <div className="row card-body" style={{ borderTop: "1px solid var(--border)" }}>
            <ConfirmButton label="Ausgewählte löschen" confirmLabel="Klicken zum endgültigen Löschen" />
            <span className="muted small">Nur für Testeinträge oder Fehler. Echte Absagen besser „Stornieren“, damit der Verlauf erhalten bleibt. Rechnungen bleiben erhalten.</span>
          </div>
        )}
      </form>
    </>
  );
}
