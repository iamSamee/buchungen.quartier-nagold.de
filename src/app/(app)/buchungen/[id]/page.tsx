import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBookings } from "@/lib/auth";
import { canSee, isAdmin } from "@/lib/permissions";
import { formatDate, formatDateTime, nightsBetween, nightsLabel } from "@/lib/dates";
import { calculateQuote, formatMoney } from "@/lib/pricing";
import { getBooking, groupMembers, guestName, listApartments, listEvents, listRates, listSeasons } from "@/lib/repo";
import { availabilityFor } from "@/lib/view";
import { invoicesForBooking } from "@/lib/invoices";
import { INVOICE_STATUS_LABEL } from "@/lib/types";
import { addNote, removeBooking, sendCleaningJobAction, sendConfirmationAction, sendOfferAction } from "@/app/actions";
import { buildGroupOffer, offerBox, offerDraft, offerLead, OFFER_TOKEN } from "@/lib/offers";
import { CODES_TOKEN, confirmationDraft } from "@/lib/confirmation";
import { guestFolderInfo } from "@/lib/guestFolder";
import { ApartmentDot, PageHead, PaymentBadge, StatusBadge } from "@/components/ui";
import { StatusActions } from "@/components/StatusActions";
import { GroupPanel } from "@/components/GroupPanel";
import { ActionForm, ConfirmButton, ResendGuardButton } from "@/components/forms";

export const metadata = { title: "Buchung" };

const TYPE_LABEL: Record<string, string> = { private: "Privat", company: "Firma", longstay: "Langzeit" };

export default async function BookingPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ gespeichert?: string; angebot?: string; angebotFehler?: string }>;
}) {
  const user = await requireBookings();
  const invoicesAllowed = canSee(user, "rechnungen");
  const b = getBooking(Number((await params).id));
  if (!b) notFound();
  const sp = await searchParams;
  const saved = sp.gespeichert;
  // Several Quartiere in one request: the lead holds the offer (and the invoice) for all of them.
  const members = groupMembers(b);
  const isGroup = members.length > 1;
  const lead = offerLead(b);
  const isLead = lead.id === b.id;
  // Offer preview with today's prices for the assigned Quartier(e) (requests only).
  const group = b.status === "request" && isLead ? buildGroupOffer(b) : null;
  const offerPreview = group?.offer ?? null;
  const offerText = offerPreview ? offerDraft(b, offerPreview) : null;
  const apt = listApartments().find((a) => a.id === b.apartmentId);
  const nights = nightsBetween(b.arrival, b.departure);
  const quote = calculateQuote({ ...b, rates: listRates(), seasons: listSeasons() });
  const events = listEvents(b.id);
  const outstanding = Math.max(0, b.totalCents - b.paidCents);
  const invoices = invoicesForBooking(lead.id);
  const folder = guestFolderInfo();
  const draft = confirmationDraft(b, !!folder);

  return (
    <>
      <PageHead
        title={guestName(b)}
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            <StatusBadge status={b.status} />
            <span>{b.ref}</span>
            <span>· angelegt {formatDateTime(b.createdAt)}</span>
          </span>
        }
        actions={
          <>
            <Link href={`/kalender?m=${b.arrival.slice(0, 7)}`} className="btn">Im Kalender</Link>
            {b.status === "request" ? (
              <a href={isLead ? "#angebot" : `/buchungen/${lead.id}#angebot`} className="btn">Angebot senden</a>
            ) : invoicesAllowed ? (
              <Link href={`/buchungen/${lead.id}/rechnung`} className="btn">Rechnung erstellen</Link>
            ) : null}
            <Link href={`/buchungen/${b.id}/bearbeiten`} className="btn btn-primary">Bearbeiten</Link>
          </>
        }
      />
      {saved && !sp.angebot && !sp.angebotFehler && <p className="alert alert-success" style={{ marginBottom: 16 }}>Gespeichert.</p>}
      {sp.angebot && <p className="alert alert-success" style={{ marginBottom: 16 }}>Gespeichert und Angebot an {b.email} gesendet.</p>}
      {sp.angebotFehler && <p className="alert alert-error" style={{ marginBottom: 16 }}>Gespeichert, aber das Angebot wurde nicht gesendet: {sp.angebotFehler.slice(0, 300)}</p>}

      <div className="grid-3">
        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Aufenthalt</h2></div>
            <div className="card-body">
              <dl className="dl">
                <dt>Zeitraum</dt>
                <dd><b>{formatDate(b.arrival)} – {formatDate(b.departure)}</b> · {nightsLabel(nights)}</dd>
                <dt>Quartier</dt>
                <dd>{apt ? <span className="row" style={{ gap: 6 }}><ApartmentDot color={apt.color} />{apt.name}</span> : <span className="muted">Noch nicht zugeteilt</span>}</dd>
                <dt>Personen</dt>
                <dd>{b.guests}</dd>
                {b.inquiryType && (<><dt>Art</dt><dd>{TYPE_LABEL[b.inquiryType] ?? b.inquiryType}</dd></>)}
                {b.source && (<><dt>Quelle</dt><dd>{b.source}</dd></>)}
                {b.status === "confirmed" && b.apartmentId && (
                  <>
                    <dt>Reinigung</dt>
                    <dd>
                      {b.cleaningDoneAt ? (
                        <span style={{ color: "var(--success)", fontWeight: 600 }}>Erledigt · {formatDateTime(b.cleaningDoneAt)}</span>
                      ) : b.cleaningNotifiedAt ? (
                        <span>Auftrag gesendet {formatDateTime(b.cleaningNotifiedAt)} · <span className="muted">noch nicht erledigt</span></span>
                      ) : (
                        <span className="muted">Auftrag geht am Abreisetag raus</span>
                      )}
                      {!b.cleaningDoneAt && (
                        <ActionForm action={sendCleaningJobAction}>
                          <input type="hidden" name="id" value={b.id} />
                          <div><button className="btn btn-sm" style={{ marginTop: 6 }}>{b.cleaningNotifiedAt ? "Auftrag erneut senden" : "Reinigungsauftrag jetzt senden"}</button></div>
                        </ActionForm>
                      )}
                    </dd>
                  </>
                )}
                <dt>Zugangscodes</dt>
                <dd style={{ whiteSpace: "pre-line" }}>{b.accessCodes ? <b>{b.accessCodes}</b> : <span className="muted">Noch nicht eingetragen</span>}</dd>
              </dl>
            </div>
          </section>

          {isGroup && (
            <section className="card" id="quartiere">
              <div className="card-head"><h2>Quartiere ({members.length})</h2><span className="muted small">eine Anfrage, ein Angebot, eine Rechnung</span></div>
              <div className="card-body">
                <GroupPanel current={b.id} members={members} rooms={lead.rooms} />
              </div>
            </section>
          )}

          {!(isGroup && b.status === "request") && (
            <section className="card">
              <div className="card-head"><h2>Status & Quartier</h2></div>
              <div className="card-body stack">
                <StatusActions id={b.id} status={b.status} guests={b.guests} apartmentId={b.apartmentId} apartments={availabilityFor(b.arrival, b.departure, b.id)}
                  offerSentAt={b.offerSentAt} hasEmail={!!b.email} />
                {!isGroup && b.status === "request" && <GroupPanel current={b.id} members={members} rooms={b.rooms} />}
              </div>
            </section>
          )}

          {(b.status === "request" || b.offerSentAt) && (
            <section className="card" id="angebot">
              <div className="card-head">
                <h2>Angebot</h2>
                {b.offerResponse === "accepted" && <span className="badge badge-confirmed" style={{ marginLeft: "auto" }}>angenommen</span>}
                {b.offerResponse === "declined" && <span className="badge badge-declined" style={{ marginLeft: "auto" }}>abgelehnt</span>}
                {b.offerSentAt && !b.offerResponse && <span className="badge badge-option" style={{ marginLeft: "auto" }}>gesendet</span>}
              </div>
              <div className="card-body stack">
                {b.offerSentAt && b.offer && (
                  <p className="small">
                    Gesendet am {formatDateTime(b.offerSentAt)}: <b>{b.offer.apartment}</b>, {formatMoney(b.offer.totalCents)}, gültig bis {formatDate(b.offer.validUntil)}.
                    {b.offerRespondedAt && <> Antwort des Gastes am {formatDateTime(b.offerRespondedAt)}.</>}
                  </p>
                )}
                {b.offerResponse === "accepted" && b.status === "request" && (
                  <p className="alert alert-warning small">Der Gast hat angenommen. Die Buchung wurde nicht automatisch bestätigt, weil sich die Anfrage seit dem Angebot geändert hat oder das Quartier inzwischen belegt ist. Bitte oben bei „Status & Quartier“ prüfen und bestätigen.</p>
                )}
                {!isLead && (
                  <p className="small">Diese Anfrage gehört zu einer Anfrage mit {members.length} Quartieren. Das Angebot für alle geht über die <Link href={`/buchungen/${lead.id}#angebot`}>Hauptanfrage {lead.ref}</Link>.</p>
                )}
                {group && !group.offer && (
                  <div className="small">
                    <p className="muted" style={{ marginBottom: 4 }}>Vor dem Angebot noch offen:</p>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>{[...new Set(group.problems)].map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                )}
                {offerPreview && offerText && (
                  <ActionForm action={sendOfferAction}>
                    <input type="hidden" name="id" value={b.id} />
                    <table className="offer-table" style={{ margin: 0 }}>
                      <tbody>
                        {offerBox(offerPreview).box.rows?.map((r, i) => (
                          <tr key={i} className={r.strong ? "total" : undefined}><td>{r.label}</td><td className="num">{r.value}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="muted small">Preis oder Zusatzleistungen ändern: <Link href={`/buchungen/${b.id}/bearbeiten`}>Bearbeiten</Link>. Gültig bis {formatDate(offerPreview.validUntil)}.</p>
                    <div className="field"><label htmlFor="o-to">An</label><input id="o-to" name="to" type="email" className="input" defaultValue={b.email} required /></div>
                    <div className="field"><label htmlFor="o-subject">Betreff</label><input id="o-subject" name="subject" className="input" defaultValue={offerText.subject} required /></div>
                    <div className="field">
                      <label htmlFor="o-text">Text</label>
                      <textarea id="o-text" name="text" className="textarea" rows={13} defaultValue={offerText.text} required />
                      <span className="muted small">Die Zeile <code>{OFFER_TOKEN}</code> wird durch die Preisübersicht ersetzt. Darunter kommen die Buttons „Angebot annehmen“ und „Ablehnen“.</span>
                    </div>
                    <label className="check small"><input type="checkbox" name="copy" defaultChecked /> Kopie an mich (BCC)</label>
                    <div>
                      <ResendGuardButton
                        sentAt={b.offerSentAt}
                        question={`Das Angebot wurde bereits am ${b.offerSentAt ? formatDateTime(b.offerSentAt) : ""} gesendet. Möchten Sie es erneut senden? Der Gast bekommt dann ein neues Angebot, die Buttons im alten gelten nicht mehr.`}
                        label={b.offerSentAt ? "Angebot erneut senden" : "Angebot senden"}
                      />
                    </div>
                  </ActionForm>
                )}
              </div>
            </section>
          )}

          <section className="card" id="bestaetigung">
            <div className="card-head">
              <h2>Buchungsbestätigung</h2>
              {b.confirmationSentAt && <span className="badge badge-confirmed" style={{ marginLeft: "auto" }}>gesendet</span>}
            </div>
            <div className="card-body stack">
              {b.status !== "confirmed" ? (
                <p className="muted small">Kann gesendet werden, sobald die Buchung bestätigt ist.</p>
              ) : !b.accessCodes.trim() ? (
                <div className="stack" style={{ gap: 10 }}>
                  <p className="alert alert-warning small">Für die Bestätigung fehlen noch die Zugangscodes. Bitte in der Buchung eintragen.</p>
                  <div><Link href={`/buchungen/${b.id}/bearbeiten`} className="btn btn-sm btn-primary">Zugangscodes eintragen</Link></div>
                </div>
              ) : (
                <ActionForm action={sendConfirmationAction}>
                  <input type="hidden" name="id" value={b.id} />
                  {b.confirmationSentAt && <p className="alert alert-info small">Zuletzt gesendet am {formatDateTime(b.confirmationSentAt)}. Erneut senden, z. B. wenn sich die Codes geändert haben.</p>}
                  <div className="field"><label htmlFor="c-to">An</label><input id="c-to" name="to" type="email" className="input" defaultValue={b.email} required /></div>
                  <div className="field"><label htmlFor="c-subject">Betreff</label><input id="c-subject" name="subject" className="input" defaultValue={draft.subject} required /></div>
                  <div className="field">
                    <label htmlFor="c-text">Text</label>
                    <textarea id="c-text" name="text" className="textarea" rows={16} defaultValue={draft.text} required />
                    <span className="muted small">
                      Die Zeile <code>{CODES_TOKEN}</code> wird beim Senden durch die aktuellen Codes ersetzt (hervorgehoben): <b style={{ whiteSpace: "pre-line" }}>{b.accessCodes}</b>
                    </span>
                  </div>
                  {folder ? (
                    <label className="check small"><input type="checkbox" name="guestFolder" defaultChecked /> Gästemappe anhängen (PDF, {Math.max(1, Math.round(folder.size / 1024))} KB)</label>
                  ) : (
                    <p className="alert alert-warning small">Es ist noch keine Gästemappe hinterlegt. <Link href="/einstellungen#gaestemappe">In den Einstellungen hochladen</Link></p>
                  )}
                  <label className="check small"><input type="checkbox" name="copy" defaultChecked /> Kopie an mich (BCC)</label>
                  <div><button className="btn btn-primary">{b.confirmationSentAt ? "Erneut senden" : "Bestätigung senden"}</button></div>
                </ActionForm>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Gast</h2></div>
            <div className="card-body stack">
              <dl className="dl">
                <dt>Name</dt>
                <dd>{`${b.salutation} ${b.firstName} ${b.lastName}`.trim() || "–"}</dd>
                {b.company && (<><dt>Firma</dt><dd>{b.company}</dd></>)}
                {b.vatId && (<><dt>USt-IdNr.</dt><dd>{b.vatId}</dd></>)}
                <dt>E-Mail</dt>
                <dd>{b.email ? <a href={`mailto:${b.email}?subject=${encodeURIComponent(`Ihre Anfrage ${b.ref} – Quartier Nagold`)}`}>{b.email}</a> : "–"}</dd>
                <dt>Telefon</dt>
                <dd>{b.phone ? <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>{b.phone}</a> : "–"}</dd>
                {b.billingAddress && (<><dt>Rechnungsadresse</dt><dd style={{ whiteSpace: "pre-line" }}>{b.billingAddress}</dd></>)}
              </dl>
              {b.message && (
                <div>
                  <p className="label" style={{ marginBottom: 6 }}>Nachricht</p>
                  <p className="message">{b.message}</p>
                </div>
              )}
              {b.notes && (
                <div>
                  <p className="label" style={{ marginBottom: 6 }}>Interne Notizen</p>
                  <p className="message" style={{ background: "var(--warning-soft)", borderColor: "#fedf89" }}>{b.notes}</p>
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Verlauf</h2></div>
            <div className="card-body stack">
              <ActionForm action={addNote} resetOnSuccess>
                <input type="hidden" name="id" value={b.id} />
                <div className="row">
                  <input name="text" className="input" placeholder="Notiz hinzufügen, z. B. „Schlüsselcode per SMS geschickt“" style={{ flex: 1, width: "auto" }} required maxLength={1000} aria-label="Notiz" />
                  <button className="btn">Speichern</button>
                </div>
              </ActionForm>
              <div className="timeline">
                {events.map((e) => (
                  <div key={e.id} className="timeline-item">
                    <div>
                      <div>{e.text}</div>
                      <div className="muted small">{formatDateTime(e.at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Preis</h2></div>
            <div className="card-body price-lines">
              {quote.lines.length === 0 && <p className="muted small">Kein Preis berechnet – bitte Quartier zuteilen oder Preis manuell festlegen.</p>}
              {quote.lines.map((l, i) => (
                <div key={i} className="price-line small"><span>{l.label}</span><span className="num nowrap">{formatMoney(l.cents)}</span></div>
              ))}
              <div className="price-total"><span>Gesamt</span><span className="num">{formatMoney(b.totalCents)}</span></div>
              {quote.totalCents !== b.totalCents && (
                <p className="alert alert-info small">
                  Mit den aktuellen Preisen wären es {formatMoney(quote.totalCents)}. Der gespeicherte Betrag ändert sich erst beim nächsten Speichern.
                </p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Zahlung</h2><span style={{ marginLeft: "auto" }}><PaymentBadge status={b.paymentStatus} /></span></div>
            <div className="card-body">
              <dl className="dl">
                <dt>Bezahlt</dt>
                <dd className="num">{formatMoney(b.paidCents)}</dd>
                <dt>Offen</dt>
                <dd className="num" style={{ color: outstanding > 0 ? "var(--danger)" : undefined, fontWeight: 600 }}>{formatMoney(outstanding)}</dd>
                <dt>Kaution</dt>
                <dd className="num">{formatMoney(b.depositCents)}</dd>
              </dl>
            </div>
          </section>

          {invoicesAllowed && <section className="card">
            <div className="card-head"><h2>Rechnungen</h2></div>
            {invoices.length > 0 && (
              <div className="list">
                {invoices.map((i) => (
                  <Link key={i.id} href={`/rechnungen/${i.id}`} className="list-item">
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>{i.number}</div>
                      <div className="muted small">{formatDate(i.issueDate)}{i.sentAt ? " · gesendet" : " · noch nicht gesendet"}</div>
                    </div>
                    <span className={`badge ${i.status === "paid" ? "badge-paid" : i.status === "cancelled" ? "badge-cancelled" : "badge-open"}`}>{INVOICE_STATUS_LABEL[i.status]}</span>
                    <span className="num">{formatMoney(i.totalCents)}</span>
                  </Link>
                ))}
              </div>
            )}
            <div className="card-body">
              {invoices.length === 0 && <p className="muted small" style={{ marginBottom: 10 }}>Noch keine Rechnung. Positionen und Empfänger werden aus der Buchung übernommen.</p>}
              {isGroup && <p className="muted small" style={{ marginBottom: 10 }}>Eine Rechnung für alle {members.length} Quartiere dieser Anfrage.</p>}
              <Link href={`/buchungen/${lead.id}/rechnung`} className="btn btn-sm btn-primary">{invoices.some((i) => i.status !== "cancelled") ? "Weitere Rechnung erstellen" : "Rechnung erstellen"}</Link>
            </div>
          </section>}

          {isAdmin(user) && <section className="card">
            <div className="card-head"><h2>Löschen</h2></div>
            <div className="card-body stack">
              <p className="muted small">Nur für Testeinträge oder Fehler. Echte Absagen besser „Stornieren“, damit der Verlauf erhalten bleibt.</p>
              <form action={removeBooking}>
                <input type="hidden" name="id" value={b.id} />
                <ConfirmButton label={b.status === "request" ? "Anfrage endgültig löschen" : "Buchung endgültig löschen"} confirmLabel="Klicken zum Löschen" />
              </form>
            </div>
          </section>}
        </div>
      </div>
    </>
  );
}
