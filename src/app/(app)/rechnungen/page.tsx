import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { invoiceTotals, listInvoices } from "@/lib/invoices";
import { formatMoney } from "@/lib/pricing";
import { INVOICE_STATUS_LABEL } from "@/lib/types";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Rechnungen" };

const BADGE = { issued: "badge-open", paid: "badge-paid", cancelled: "badge-cancelled" } as const;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ geloescht?: string }> }) {
  await requirePage("rechnungen");
  const invoices = listInvoices();
  const open = invoices.filter((i) => i.status === "issued");
  const openSum = open.reduce((s, i) => s + invoiceTotals(i).due, 0);
  return (
    <>
      <PageHead
        title="Rechnungen"
        subtitle={open.length ? `${open.length} offen · ${formatMoney(openSum)} ausstehend` : "Rechnungen erstellen Sie direkt in der Buchung („Rechnung erstellen“)."}
      />
      {(await searchParams).geloescht && <p className="alert alert-success" style={{ marginBottom: 16 }}>Rechnung gelöscht.</p>}
      <section className="card">
        {invoices.length === 0 ? (
          <div className="empty">
            Noch keine Rechnungen. Öffnen Sie eine <Link href="/buchungen">Buchung</Link> und klicken Sie auf „Rechnung erstellen“.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Nummer</th><th>Datum</th><th>Empfänger</th><th>Status</th><th className="right">Betrag</th><th className="hide-mobile">Gesendet</th></tr></thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className="clickable">
                    <td className="primary nowrap"><Link href={`/rechnungen/${i.id}`}>{i.number}</Link></td>
                    <td className="nowrap">{formatDate(i.issueDate)}</td>
                    <td>{i.recipient.split("\n")[0]}</td>
                    <td><span className={`badge ${BADGE[i.status]}`}>{INVOICE_STATUS_LABEL[i.status]}</span></td>
                    <td className="right num nowrap">{formatMoney(i.totalCents)}</td>
                    <td className="hide-mobile muted small">{i.sentAt ? formatDate(i.sentAt.slice(0, 10)) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
