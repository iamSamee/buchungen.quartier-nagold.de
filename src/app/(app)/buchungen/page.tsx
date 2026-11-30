import Link from "next/link";
import { requireAuth } from "@/lib/auth";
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
  { key: "requests", label: "Anfragen" },
  { key: "cancelled", label: "Abgelehnt / Storniert" },
  { key: "all", label: "Alle" },
];

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; geloescht?: string }> }) {
  await requireAuth();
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
        subtitle="Alle Buchungen und Anfragen, auch vergangene."
        actions={<Link href="/buchungen/neu" className="btn btn-primary"><Icon name="plus" size={16} /> Neue Buchung</Link>}
      />
      {sp.geloescht && <p className="alert alert-success" style={{ marginBottom: 16 }}>Buchung gelöscht.</p>}

      <form className="row" style={{ marginBottom: 12 }} role="search">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={q} className="input" placeholder="Suche nach Name, Firma, E-Mail, Telefon oder Buchungsnummer" style={{ maxWidth: 440 }} aria-label="Suche" />
        <button className="btn">Suchen</button>
        {q && <Link href={href(tab).replace(/&q=.*/, "")} className="btn btn-ghost">Zurücksetzen</Link>}
      </form>

      <Tabs active={tab} items={TABS.map((t) => ({ key: t.key, label: t.label, href: href(t.key), count: t.key === tab ? rows.length : undefined }))} />

      <div className="card table-wrap">
        {rows.length === 0 ? (
          <p className="empty">{q ? "Keine Treffer." : "Keine Buchungen in dieser Ansicht."}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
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
                    <td>
                      <Link href={`/buchungen/${b.id}`} className="primary">{guestName(b)}</Link>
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
      </div>
    </>
  );
}
