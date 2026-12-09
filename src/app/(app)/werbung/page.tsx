import { requirePage } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { formatDateTime } from "@/lib/dates";
import { DEFAULT_CTA, failedRecipients, kickCampaigns, listCampaigns, listOptOuts, listRecipients } from "@/lib/campaigns";
import { mailConfigured } from "@/lib/mail";
import { deleteCampaignAction, deleteContactAction, deleteContactsAction, importContactsAction, optOutAction, removeOptOutAction, stopCampaignAction } from "@/app/actions";
import { countContacts, listContacts } from "@/lib/contacts";
import { CampaignForm } from "@/components/CampaignForm";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Werbemails" };

export default async function CampaignsPage() {
  const user = await requirePage("werbung");
  const admin = isAdmin(user);
  kickCampaigns(); // resumes an unfinished send after a server restart
  const campaigns = listCampaigns();
  const optouts = listOptOuts();
  const sending = campaigns.some((c) => c.status === "sending");
  const contactCount = countContacts();

  return (
    <>
      <PageHead title="Werbemails" subtitle="Angebote und Neuigkeiten an Ihre ehemaligen Gäste – mit Logo, Button und Abmeldelink." />

      <p className="alert alert-info small" style={{ marginBottom: 16 }}>
        <b>Rechtlich wichtig:</b> Werbung per E-Mail an Bestandskunden ist ohne Einwilligung nur erlaubt für eigene, ähnliche Angebote (Unterkünfte),
        wenn der Gast nicht widersprochen hat und bei der Buchung darauf hingewiesen wurde, dass er jederzeit widersprechen kann (§ 7 Abs. 3 UWG).
        Jede E-Mail enthält automatisch einen Abmeldelink; abgemeldete Adressen werden nie wieder angeschrieben. Hinweis am besten in Buchungsbestätigung und Datenschutzerklärung aufnehmen.
      </p>

      {!mailConfigured() ? (
        <p className="alert alert-warning">Der E-Mail-Versand ist auf dem Server noch nicht eingerichtet (SMTP-Zugang fehlt).</p>
      ) : (
        <CampaignForm past={listRecipients(true)} all={listRecipients(false)} ctaDefault={DEFAULT_CTA} />
      )}

      <div className="grid-2" style={{ marginTop: 16 }}>
        <section className="card">
          <div className="card-head"><h2>Bisherige Werbemails</h2>{sending && <><span className="spacer" /><a href="/werbung" className="btn btn-sm">Aktualisieren</a></>}</div>
          {campaigns.length === 0 ? (
            <div className="empty">Noch keine Werbemails versendet.</div>
          ) : (
            <div className="list">
              {campaigns.map((c) => {
                const failed = c.failed ? failedRecipients(c.id) : [];
                return (
                  <div key={c.id} className="list-item" style={{ display: "block" }}>
                    <div className="row">
                      <b style={{ flex: 1 }}>{c.subject}</b>
                      <span className={`badge ${c.status === "sending" ? "badge-option" : c.status === "done" ? "badge-paid" : ""}`}>
                        {c.status === "sending" ? "wird gesendet" : c.status === "done" ? "fertig" : "gestoppt"}
                      </span>
                    </div>
                    <div className="muted small">
                      {formatDateTime(c.createdAt)} · {c.sent} von {c.total} gesendet{c.failed ? ` · ${c.failed} fehlgeschlagen` : ""}{c.pending ? ` · ${c.pending} ausstehend` : ""}
                    </div>
                    {c.status === "sending" && (
                      <>
                        <div className="occ" style={{ marginTop: 6 }}><i style={{ width: `${Math.round(((c.total - c.pending) / Math.max(1, c.total)) * 100)}%` }} /></div>
                        <form action={stopCampaignAction} style={{ marginTop: 8 }}>
                          <input type="hidden" name="id" value={c.id} />
                          <ConfirmButton label="Versand stoppen" confirmLabel="Wirklich stoppen?" />
                        </form>
                      </>
                    )}
                    {admin && c.status !== "sending" && (
                      <form action={deleteCampaignAction} style={{ marginTop: 6 }}>
                        <input type="hidden" name="id" value={c.id} />
                        <ConfirmButton label="Aus der Liste löschen" confirmLabel="Wirklich löschen?" className="btn-link danger small" />
                      </form>
                    )}
                    {failed.length > 0 && (
                      <details className="small" style={{ marginTop: 6 }}>
                        <summary className="muted" style={{ cursor: "pointer" }}>Fehlgeschlagene anzeigen</summary>
                        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{failed.map((f) => <li key={f.email}>{f.email}: {f.error}</li>)}</ul>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card" id="gaesteliste">
          <div className="card-head"><h2>Gästeliste importieren</h2><span className="spacer" /><span className="muted small">{contactCount} Kontakte</span></div>
          <div className="card-body stack">
            <p className="muted small">
              Frühere Gäste aus einer Excel-Liste übernehmen. In Excel: Datei → Speichern unter → „CSV UTF-8“. Erkannte Spalten: Anrede, Vorname, Name, E-Mail, Mobil,
              Firma, Anschrift (oder Straße, PLZ, Ort). Die erste Zeile muss die Spaltenüberschriften enthalten. Doppelte E-Mail-Adressen werden zusammengeführt, ein erneuter Import aktualisiert die Einträge.
            </p>
            <ActionForm action={importContactsAction} resetOnSuccess>
              <div className="row">
                <input name="file" type="file" accept=".csv,text/csv" className="input" style={{ flex: 1, width: "auto" }} required aria-label="CSV-Datei" />
                <button className="btn btn-primary">Importieren</button>
              </div>
            </ActionForm>
            {contactCount > 0 && (
              <details>
                <summary className="small" style={{ cursor: "pointer", fontWeight: 600 }}>Importierte Kontakte anzeigen ({contactCount})</summary>
                <div className="list" style={{ marginTop: 8, border: "1px solid var(--border)", borderRadius: 8, maxHeight: 320, overflow: "auto" }}>
                  {listContacts().map((c) => (
                    <div key={c.id} className="list-item" style={{ padding: "8px 12px" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="small" style={{ fontWeight: 600 }}>{`${c.salutation} ${c.firstName} ${c.lastName}`.trim() || c.email}{c.company ? <span className="muted"> · {c.company}</span> : null}</div>
                        <div className="muted small">{c.email}</div>
                      </div>
                      {admin && (
                        <form action={deleteContactAction}>
                          <input type="hidden" name="id" value={c.id} />
                          <ConfirmButton label="Löschen" confirmLabel="Wirklich?" className="btn-link danger small" />
                        </form>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}
            {admin && contactCount > 0 && (
              <form action={deleteContactsAction}>
                <ConfirmButton label="Alle importierten Kontakte löschen" confirmLabel={`Wirklich alle ${contactCount} löschen?`} />
              </form>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Abgemeldet / keine Werbung</h2><span className="spacer" /><span className="muted small">{optouts.length}</span></div>
          <div className="card-body">
            <ActionForm action={optOutAction} resetOnSuccess>
              <div className="row">
                <input name="email" type="email" className="input" placeholder="E-Mail-Adresse sperren" style={{ flex: 1, width: "auto" }} required aria-label="E-Mail-Adresse" />
                <button className="btn">Sperren</button>
              </div>
            </ActionForm>
          </div>
          {optouts.length > 0 && (
            <div className="list" style={{ borderTop: "1px solid var(--border)" }}>
              {optouts.map((o) => (
                <div key={o.email} className="list-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{o.email}</div>
                    <div className="muted small">{o.source === "manuell" ? "von Hand gesperrt" : "selbst abgemeldet"} · {formatDateTime(o.at)}</div>
                  </div>
                  {o.source === "manuell" && (
                    <form action={removeOptOutAction}>
                      <input type="hidden" name="email" value={o.email} />
                      <ConfirmButton label="Entsperren" className="btn btn-sm" />
                    </form>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
