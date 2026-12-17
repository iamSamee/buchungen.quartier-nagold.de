import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireBookings } from "@/lib/auth";
import { canSee, isAdmin } from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/pricing";
import { accessSystemUrl, getBooking, groupMembers, guestName, listEvents } from "@/lib/repo";
import { availabilityFor, editorData } from "@/lib/view";
import { invoicesForBooking, teamEmails } from "@/lib/invoices";
import { bookingPath, INVOICE_STATUS_LABEL } from "@/lib/types";
import { addNote, removeBooking, removeGroupMemberAction, saveCodesAction, saveExtrasAction, saveGuestAction, savePriceAction, saveStayAction, sendCleaningJobAction, sendConfirmationAction, sendOfferAction } from "@/app/actions";
import { buildGroupOffer, offerBox, offerDraft, offerLead, OFFER_TOKEN } from "@/lib/offers";
import { CODES_TOKEN, confirmationDraft } from "@/lib/confirmation";
import { guestFolderInfo } from "@/lib/guestFolder";
import { PageHead, PaymentBadge, StatusBadge } from "@/components/ui";
import { StatusActions } from "@/components/StatusActions";
import { GroupPanel } from "@/components/GroupPanel";
import { ActionForm, ConfirmButton, ResendGuardButton } from "@/components/forms";
import { AutoCard, EditLock, EditProvider, ExtrasLive, GroupStayFields, PriceFields, StayFields } from "@/components/BookingCards";


export type DetailSearch = { gespeichert?: string; angebot?: string; angebotFehler?: string };

/**
 * The page of one request or booking. Requests live under /anfragen/[id] (menu "Anfragen"),
 * reserved / confirmed / cancelled bookings under /buchungen/[id]; the wrong one redirects.
 */
export async function BookingDetail({ id, section, sp }: { id: number; section: "anfragen" | "buchungen"; sp: DetailSearch }) {
  const user = await requireBookings();
  const invoicesAllowed = canSee(user, "rechnungen");
  const copyTo = teamEmails().join(", ") || user.email;
  const b = getBooking(id);
  if (!b) notFound();
  const path = bookingPath(b);
  if (!path.startsWith(`/${section}/`)) {
    const q = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string")).toString();
    redirect(q ? `${path}?${q}` : path);
  }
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
  const events = listEvents(b.id);
  const outstanding = Math.max(0, b.totalCents - b.paidCents);
  const invoices = invoicesForBooking(lead.id);
  const folder = guestFolderInfo();
  const draft = confirmationDraft(b, !!folder);
  const ed = editorData();
  const accessUrl = accessSystemUrl();
  const pricing = { apartments: ed.apartments, rates: ed.rates, seasons: ed.seasons, occupied: ed.occupied };

  return (
    <EditProvider>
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
              <a href={isLead ? "#angebot" : `${bookingPath(lead)}#angebot`} className="btn">Angebot senden</a>
            ) : invoicesAllowed ? (
              <Link href={`/buchungen/${lead.id}/rechnung`} className="btn">Rechnung erstellen</Link>
            ) : null}
          </>
        }
      />
      {saved && !sp.angebot && !sp.angebotFehler && <p className="alert alert-success" style={{ marginBottom: 16 }}>Gespeichert.</p>}
      {sp.angebot && <p className="alert alert-success" style={{ marginBottom: 16 }}>Gespeichert und Angebot an {b.email} gesendet.</p>}
      {sp.angebotFehler && <p className="alert alert-error" style={{ marginBottom: 16 }}>Gespeichert, aber das Angebot wurde nicht gesendet: {sp.angebotFehler.slice(0, 300)}</p>}

      <div className="grid-3">
        <div className="stack">
          <AutoCard
            id="aufenthalt"
            title={isGroup ? `Aufenthalt & Quartiere (${members.length})` : "Aufenthalt & Quartier"}
            badge={isGroup ? <span className="muted small">eine Anfrage, ein Angebot, eine Rechnung</span> : undefined}
            action={saveStayAction}
            bookingId={b.id}
            footer={
              <>
                {b.status === "confirmed" && b.apartmentId && (
                  <dl className="dl">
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
                  </dl>
                )}
                {(isGroup || b.status === "request") && <EditLock><GroupPanel current={b.id} members={members} rooms={lead.rooms} list={false} /></EditLock>}
              </>
            }
          >
            {isGroup ? (
              <GroupStayFields {...pricing} arrival={b.arrival} departure={b.departure} current={b.id} removeAction={removeGroupMemberAction}
                parts={members.map((m) => ({ id: m.id, ref: m.ref, status: m.status, apartmentId: m.apartmentId, guests: m.guests, extras: m.extras, priceOverrideCents: m.priceOverrideCents }))} />
            ) : (
              <StayFields {...pricing}
                booking={{ id: b.id, status: b.status, arrival: b.arrival, departure: b.departure, guests: b.guests, apartmentId: b.apartmentId, extras: b.extras, priceOverrideCents: b.priceOverrideCents }} />
            )}
          </AutoCard>

          {!(isGroup && b.status === "request") && (
            <section className="card">
              <div className="card-head"><h2>Status</h2></div>
              <div className="card-body">
                <EditLock>
                  <StatusActions id={b.id} status={b.status} guests={b.guests} apartmentId={b.apartmentId} apartments={availabilityFor(b.arrival, b.departure, b.id)}
                    offerSentAt={b.offerSentAt} hasEmail={!!b.email} pick={false} />
                </EditLock>
              </div>
            </section>
          )}

          <section className="card" id="extras">
            <div className="card-head"><h2>{isGroup ? "Zusatzleistungen (dieser Teil)" : "Zusatzleistungen"}</h2></div>
            <div className="card-body">
              <ExtrasLive key={b.id} bookingId={b.id} action={saveExtrasAction} catalog={ed.catalog}
                booking={{ arrival: b.arrival, departure: b.departure, guests: b.guests, extras: b.extras }} />
            </div>
          </section>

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
                  <p className="alert alert-warning small">Der Gast hat angenommen. Die Buchung wurde nicht automatisch bestätigt, weil sich die Anfrage seit dem Angebot geändert hat oder das Quartier inzwischen belegt ist. Bitte oben prüfen und bestätigen.</p>
                )}
                {!isLead && (
                  <p className="small">Diese Anfrage gehört zu einer Anfrage mit {members.length} Quartieren. Das Angebot für alle geht über die <Link href={`${bookingPath(lead)}#angebot`}>Hauptanfrage {lead.ref}</Link>.</p>
                )}
                {group && !group.offer && (
                  <div className="small">
                    <p className="muted" style={{ marginBottom: 4 }}>Vor dem Angebot noch offen:</p>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>{[...new Set(group.problems)].map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                )}
                {offerPreview && offerText && (
                  <EditLock>
                  <ActionForm action={sendOfferAction}>
                    <input type="hidden" name="id" value={b.id} />
                    <table className="offer-table" style={{ margin: 0 }}>
                      <tbody>
                        {offerBox(offerPreview).box.rows?.map((r, i) => (
                          <tr key={i} className={r.strong ? "total" : undefined}><td>{r.label}</td><td className="num">{r.value}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="muted small">Ändern: <a href="#preis">Preis</a> oder <a href="#extras">Zusatzleistungen</a>{isGroup ? " (auf der Seite des jeweiligen Teils)" : ""}. Gültig bis {formatDate(offerPreview.validUntil)}.</p>
                    <div className="field"><label htmlFor="o-to">An</label><input id="o-to" name="to" type="email" className="input" defaultValue={b.email} required /></div>
                    <div className="field"><label htmlFor="o-subject">Betreff</label><input id="o-subject" name="subject" className="input" defaultValue={offerText.subject} required /></div>
                    <div className="field">
                      <label htmlFor="o-text">Text</label>
                      <textarea id="o-text" name="text" className="textarea" rows={13} defaultValue={offerText.text} required />
                      <span className="muted small">Die Zeile <code>{OFFER_TOKEN}</code> wird durch die Preisübersicht ersetzt. Darunter kommen die Buttons „Angebot annehmen“ und „Ablehnen“.</span>
                    </div>
                    <label className="check small"><input type="checkbox" name="copy" defaultChecked /> Kopie an {copyTo} (BCC)</label>
                    <div>
                      <ResendGuardButton
                        sentAt={b.offerSentAt}
                        question={`Das Angebot wurde bereits am ${b.offerSentAt ? formatDateTime(b.offerSentAt) : ""} gesendet. Möchten Sie es erneut senden? Der Gast bekommt dann ein neues Angebot, die Buttons im alten gelten nicht mehr.`}
                        label={b.offerSentAt ? "Angebot erneut senden" : "Angebot senden"}
                      />
                    </div>
                  </ActionForm>
                  </EditLock>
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
                  <p className="alert alert-warning small">Für die Bestätigung fehlen noch die Zugangscodes.</p>
                  <div><a href="#zugangscodes" className="btn btn-sm btn-primary">Zugangscodes eintragen</a></div>
                </div>
              ) : (
                <EditLock>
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
                  <label className="check small"><input type="checkbox" name="copy" defaultChecked /> Kopie an {copyTo} (BCC)</label>
                  <div><button className="btn btn-primary">{b.confirmationSentAt ? "Erneut senden" : "Bestätigung senden"}</button></div>
                </ActionForm>
                </EditLock>
              )}
            </div>
          </section>

          <AutoCard
            id="gast"
            title="Gast"
            action={saveGuestAction}
            bookingId={b.id}
            footer={(b.email || b.phone) ? (
              <p className="small" style={{ margin: 0 }}>
                {b.email && <a href={`mailto:${b.email}?subject=${encodeURIComponent(`Ihre Anfrage ${b.ref} – Quartier Nagold`)}`}>E-Mail schreiben</a>}
                {b.email && b.phone && " · "}
                {b.phone && <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>Anrufen</a>}
              </p>
            ) : undefined}
          >
            {isGroup && <p className="muted small" style={{ margin: 0 }}>Gilt für alle {members.length} Quartiere dieser Anfrage. Die internen Notizen nur für diesen Teil.</p>}
            <div className="form-grid">
              <div className="field">
                <label htmlFor="g-firstName">Vorname</label>
                <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                  <select name="salutation" className="select" aria-label="Anrede" defaultValue={b.salutation} style={{ width: 92, flex: "none" }}>
                    <option value="">Anrede</option>
                    <option value="Herr">Herr</option>
                    <option value="Frau">Frau</option>
                  </select>
                  <input id="g-firstName" name="firstName" className="input" defaultValue={b.firstName} autoComplete="off" />
                </div>
              </div>
              <div className="field"><label htmlFor="g-lastName">Nachname</label><input id="g-lastName" name="lastName" className="input" defaultValue={b.lastName} autoComplete="off" /></div>
              <div className="field"><label htmlFor="g-company">Firma</label><input id="g-company" name="company" className="input" defaultValue={b.company} autoComplete="off" /></div>
              <div className="field">
                <label htmlFor="g-inquiryType">Art</label>
                <select id="g-inquiryType" name="inquiryType" className="select" defaultValue={b.inquiryType}>
                  <option value="">–</option>
                  <option value="private">Privat</option>
                  <option value="company">Firma</option>
                  <option value="longstay">Langzeit</option>
                </select>
              </div>
              <div className="field"><label htmlFor="g-email">E-Mail *</label><input id="g-email" name="email" type="email" className="input" defaultValue={b.email} autoComplete="off" required /></div>
              <div className="field"><label htmlFor="g-phone">Telefon *</label><input id="g-phone" name="phone" type="tel" className="input" defaultValue={b.phone} autoComplete="off" required /></div>
              <div className="field">
                <label htmlFor="g-vatId">USt-IdNr. (bei Firmen)</label>
                <input id="g-vatId" name="vatId" className="input" defaultValue={b.vatId} placeholder="z. B. DE123456789" autoComplete="off" spellCheck={false} />
              </div>
              <div className="field">
                <label htmlFor="g-source">Quelle</label>
                <input id="g-source" name="source" className="input" list="g-sources" defaultValue={b.source} placeholder="z. B. Telefon, Website, E-Mail" />
                <datalist id="g-sources">
                  <option value="Telefon" /><option value="E-Mail" /><option value="Website" /><option value="WhatsApp" /><option value="Stammkunde" />
                </datalist>
              </div>
              <div className="field full">
                <label htmlFor="g-message">Nachricht des Gastes</label>
                <textarea id="g-message" name="message" className="textarea" rows={3} defaultValue={b.message} />
              </div>
              <div className="field full">
                <label htmlFor="g-billingAddress">Rechnungsadresse</label>
                <textarea id="g-billingAddress" name="billingAddress" className="textarea" rows={3} defaultValue={b.billingAddress} placeholder={"Straße Hausnummer\nPLZ Ort"} />
                <span className="muted small">Name und Firma kommen automatisch dazu.</span>
              </div>
              <div className="field full">
                <label htmlFor="g-notes">Interne Notizen</label>
                <textarea id="g-notes" name="notes" className="textarea" rows={3} defaultValue={b.notes} placeholder="Nur für Sie sichtbar" />
              </div>
            </div>
          </AutoCard>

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
          <AutoCard
            id="preis"
            title="Preis & Zahlung"
            badge={<span style={{ marginLeft: "auto" }}><PaymentBadge status={b.paymentStatus} /></span>}
            action={savePriceAction}
            bookingId={b.id}
            footer={
              <dl className="dl">
                <dt>Gespeichert</dt>
                <dd className="num">{formatMoney(b.totalCents)}</dd>
                <dt>Offen</dt>
                <dd className="num" style={{ color: outstanding > 0 ? "var(--danger)" : undefined, fontWeight: 600 }}>{formatMoney(outstanding)}</dd>
              </dl>
            }
          >
            <PriceFields rates={ed.rates} seasons={ed.seasons}
              booking={{ arrival: b.arrival, departure: b.departure, guests: b.guests, apartmentId: b.apartmentId, extras: b.extras, priceOverrideCents: b.priceOverrideCents,
                paymentStatus: b.paymentStatus, paidCents: b.paidCents, depositCents: b.depositCents }} />
          </AutoCard>

          <AutoCard
            id="zugangscodes"
            title="Zugangscodes"
            badge={accessUrl ? <a href={accessUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-primary">SUITEe öffnen ↗</a> : undefined}
            action={saveCodesAction}
            bookingId={b.id}
          >
            <div className="field">
              <label htmlFor="z-codes">Codes</label>
              <textarea id="z-codes" name="accessCodes" className="textarea" rows={3} defaultValue={b.accessCodes}
                placeholder={"z. B. Haustür: 1234\nSchlüsselbox: 5678"} autoComplete="off" spellCheck={false} />
              <span className="muted small">Gehen mit der Buchungsbestätigung an den Gast. Ohne Codes kann keine Bestätigung gesendet werden.</span>
            </div>
          </AutoCard>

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
    </EditProvider>
  );
}
