import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { deleteInvoiceAction } from "@/app/actions";
import { ConfirmButton } from "@/components/forms";
import { formatDate, formatDateTime } from "@/lib/dates";
import { getInvoice, getInvoiceSettings, teamEmails, invoiceEmail, invoiceTotals, missingIssuerFields } from "@/lib/invoices";
import { mailConfigured } from "@/lib/mail";
import { formatMoney } from "@/lib/pricing";
import { getBooking } from "@/lib/repo";
import { INVOICE_STATUS_LABEL } from "@/lib/types";
import { InvoiceStatusButtons, SendInvoiceForm } from "@/components/InvoiceActions";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Rechnung" };

const BADGE = { issued: "badge-open", paid: "badge-paid", cancelled: "badge-cancelled" } as const;

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ neu?: string }> }) {
  const user = await requirePage("rechnungen");
  const inv = getInvoice(Number((await params).id));
  if (!inv) notFound();
  const created = (await searchParams).neu;
  const booking = inv.bookingId ? getBooking(inv.bookingId) : null;
  const totals = invoiceTotals(inv);
  const mail = invoiceEmail(inv, booking);
  const missing = missingIssuerFields(inv.issuer);

  return (
    <>
      <PageHead
        title={`Rechnung ${inv.number}`}
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            <span className={`badge ${BADGE[inv.status]}`}>{INVOICE_STATUS_LABEL[inv.status]}</span>
            <span>vom {formatDate(inv.issueDate)}</span>
            {inv.sentAt && <span>· gesendet {formatDateTime(inv.sentAt)}</span>}
          </span>
        }
        actions={
          <>
            {booking && <Link href={`/buchungen/${booking.id}`} className="btn">Zur Buchung</Link>}
            <a href={`/rechnungen/${inv.id}/pdf?download=1`} className="btn">PDF herunterladen</a>
            <a href={`/rechnungen/${inv.id}/pdf`} target="_blank" rel="noopener" className="btn btn-primary">PDF ansehen</a>
          </>
        }
      />
      {created && <p className="alert alert-success" style={{ marginBottom: 16 }}>Rechnung {inv.number} erstellt. Jetzt prüfen und per E-Mail senden.</p>}
      {missing.length > 0 && (
        <p className="alert alert-warning" style={{ marginBottom: 16 }}>
          Auf dieser Rechnung fehlen Pflichtangaben: {missing.join(", ")}. Bitte in den <Link href="/einstellungen#rechnungsdaten">Einstellungen</Link> ergänzen, diese Rechnung stornieren und neu erstellen.
        </p>
      )}

      <div className="grid-3">
        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Inhalt</h2></div>
            <div className="card-body stack">
              <div className="form-grid">
                <div>
                  <p className="label">Empfänger</p>
                  <p style={{ whiteSpace: "pre-line" }}>{inv.recipient}</p>
                </div>
                <dl className="dl" style={{ gridTemplateColumns: "130px 1fr" }}>
                  <dt>Leistungszeitraum</dt><dd>{inv.serviceStart ? `${formatDate(inv.serviceStart)} – ${formatDate(inv.serviceEnd)}` : "–"}</dd>
                  <dt>Zahlbar bis</dt><dd>{formatDate(inv.dueDate)}</dd>
                  {booking && (<><dt>Buchung</dt><dd>{booking.ref}</dd></>)}
                </dl>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Pos.</th><th>Beschreibung</th>{!inv.issuer.smallBusiness && <th className="right">USt</th>}<th className="right">Betrag</th></tr></thead>
                  <tbody>
                    {inv.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="muted">{i + 1}</td>
                        <td style={{ whiteSpace: "pre-line" }}>{l.description}</td>
                        {!inv.issuer.smallBusiness && <td className="right muted nowrap">{l.vatRate} %</td>}
                        <td className="right num nowrap">{formatMoney(l.amountCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="price-lines" style={{ maxWidth: 360, marginLeft: "auto", width: "100%" }}>
                {totals.vat.length > 0 && <div className="price-line small"><span>Nettobetrag</span><span className="num">{formatMoney(totals.net)}</span></div>}
                {totals.vat.map((v) => <div key={v.rate} className="price-line small"><span>USt {v.rate} %</span><span className="num">{formatMoney(v.vat)}</span></div>)}
                <div className="price-total"><span>Rechnungsbetrag</span><span className="num">{formatMoney(totals.gross)}</span></div>
                {inv.paidBeforeCents > 0 && (
                  <>
                    <div className="price-line small"><span>Bereits bezahlt</span><span className="num">– {formatMoney(inv.paidBeforeCents)}</span></div>
                    <div className="price-line"><b>Offen</b><b className="num">{formatMoney(totals.due)}</b></div>
                  </>
                )}
              </div>
              {inv.note && <p className="muted small" style={{ whiteSpace: "pre-line" }}>{inv.note}</p>}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Per E-Mail senden</h2></div>
            <div className="card-body">
              {inv.status === "cancelled" ? (
                <p className="muted small">Stornierte Rechnungen werden nicht mehr versendet.</p>
              ) : !mailConfigured() ? (
                <p className="alert alert-warning small">E-Mail-Versand ist auf dem Server noch nicht eingerichtet (SMTP). PDF herunterladen und selbst versenden.</p>
              ) : (
                <SendInvoiceForm
                  taxBcc={getInvoiceSettings().bcc}
                  copyTo={teamEmails().join(", ") || user.email}
                  id={inv.id}
                  to={inv.sentTo || inv.recipientEmail}
                  subject={mail.subject}
                  text={mail.text}
                  sentInfo={inv.sentAt ? `Bereits gesendet an ${inv.sentTo} am ${formatDateTime(inv.sentAt)}.` : undefined}
                />
              )}
            </div>
          </section>
          <section className="card">
            <div className="card-head"><h2>Status</h2></div>
            <div className="card-body stack">
              {inv.paidAt && <p className="small">Bezahlt am {formatDateTime(inv.paidAt)}</p>}
              {inv.cancelledAt && <p className="small">Storniert am {formatDateTime(inv.cancelledAt)}</p>}
              <InvoiceStatusButtons id={inv.id} status={inv.status} />
              {inv.status === "cancelled" && booking && <Link href={`/buchungen/${booking.id}/rechnung`} className="btn btn-sm">Neue Rechnung erstellen</Link>}
            </div>
          </section>
          {isAdmin(user) && (
            <section className="card">
              <div className="card-head"><h2>Löschen</h2></div>
              <div className="card-body stack">
                <p className="muted small">Nur für Testrechnungen vor dem Start. Echte Rechnungen müssen aufbewahrt werden (GoBD) und werden stattdessen storniert.</p>
                <form action={deleteInvoiceAction}>
                  <input type="hidden" name="id" value={inv.id} />
                  <ConfirmButton label="Testrechnung löschen" confirmLabel="Klicken zum endgültigen Löschen" />
                </form>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
