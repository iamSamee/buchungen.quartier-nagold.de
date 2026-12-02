import Link from "next/link";
import { listUsers, MIN_PASSWORD, requireAuth } from "@/lib/auth";
import { Icon } from "@/components/Icons";
import { centsToInput } from "@/lib/pricing";
import { getSetting, googleReviewUrl } from "@/lib/repo";
import { changePasswordAction, deleteGuestFolderAction, logout, saveInvoiceSettingsAction, saveCleaningSettingsAction, saveReviewSettingsAction, saveSettingsAction, uploadGuestFolderAction } from "@/app/actions";
import { getReviewSettings } from "@/lib/reviews";
import { getCleaningSettings } from "@/lib/cleaning";
import { guestFolderInfo } from "@/lib/guestFolder";
import { formatDateTime } from "@/lib/dates";
import { getInvoiceSettings, getIssuer, missingIssuerFields } from "@/lib/invoices";
import { ActionForm, ConfirmButton } from "@/components/forms";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Einstellungen" };

export default async function SettingsPage() {
  const user = await requireAuth();
  const users = listUsers();
  const intakeOn = (process.env.INTAKE_API_KEY ?? "").length >= 16;
  const issuer = getIssuer();
  const inv = getInvoiceSettings();
  const missing = missingIssuerFields(issuer);
  const folder = guestFolderInfo();
  const review = getReviewSettings();
  const clean = getCleaningSettings();
  return (
    <>
      <PageHead title="Einstellungen" />
      <div className="grid-2">
        <section className="card">
          <div className="card-head"><h2>Verwaltung</h2></div>
          <div className="list">
            <Link href="/verfuegbarkeit" className="list-item"><Icon name="lock" /> <span style={{ flex: 1 }}>Freie Quartiere & Sperrzeiten</span><Icon name="right" /></Link>
            <Link href="/preise" className="list-item"><Icon name="tag" /> <span style={{ flex: 1 }}>Preise, Quartiere & Zusatzleistungen</span><Icon name="right" /></Link>
            <Link href="/rechnungen" className="list-item"><Icon name="file" /> <span style={{ flex: 1 }}>Rechnungen</span><Icon name="right" /></Link>
            <Link href="/werbung" className="list-item"><Icon name="send" /> <span style={{ flex: 1 }}>Werbemails an ehemalige Gäste</span><Icon name="right" /></Link>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Standardwerte</h2></div>
          <div className="card-body">
            <ActionForm action={saveSettingsAction}>
              <div className="field">
                <label htmlFor="s-deposit">Kaution für neue Buchungen (€)</label>
                <input id="s-deposit" name="defaultDeposit" className="input" inputMode="decimal" defaultValue={centsToInput(Number(getSetting("default_deposit_cents", "0")))} />
              </div>
              <div className="field">
                <label htmlFor="s-review">Google-Bewertungslink</label>
                <input id="s-review" name="googleReviewUrl" type="url" className="input" defaultValue={googleReviewUrl()} placeholder="https://…" />
                <span className="muted small">
                  Erscheint als Button „Jetzt auf Google bewerten“ in Rechnungsmails und in der Bewertungsanfrage nach Abreise. Leer lassen, um ihn auszublenden.{" "}
                  {googleReviewUrl() && <a href={googleReviewUrl()} target="_blank" rel="noopener noreferrer">Link testen</a>}
                </span>
              </div>
              <div><button className="btn btn-primary">Speichern</button></div>
            </ActionForm>
          </div>
        </section>

        <section className="card" id="bewertung" style={{ gridColumn: "1 / -1" }}>
          <div className="card-head"><h2>Bewertungsanfrage nach Abreise</h2><span className="muted small">automatisch am Tag nach der Abreise, ab 10 Uhr</span></div>
          <div className="card-body">
            <ActionForm action={saveReviewSettingsAction}>
              <label className="check"><input type="checkbox" name="enabled" defaultChecked={review.enabled} /> Gäste automatisch um eine Google-Bewertung bitten</label>
              <div className="field"><label htmlFor="rv-subject">Betreff</label><input id="rv-subject" name="subject" className="input" defaultValue={review.subject} maxLength={200} /></div>
              <div className="field">
                <label htmlFor="rv-text">Text</label>
                <textarea id="rv-text" name="text" className="textarea" rows={9} defaultValue={review.text} />
                <span className="muted small">
                  <code>{"{anrede}"}</code> wird zu „Sehr geehrte Frau Muster“ (ohne Anrede: „Guten Tag Max Muster“), <code>{"{name}"}</code> und <code>{"{vorname}"}</code> zum Namen des Gastes. Der Button „Jetzt auf Google bewerten“ und ein Abmeldelink kommen automatisch dazu.
                  Jeder Gast bekommt die Anfrage nur einmal, Gäste, die Werbemails abbestellt haben, gar nicht. Beim Einschalten werden nur Abreisen der letzten 7 Tage berücksichtigt.
                </span>
              </div>
              {!googleReviewUrl() && <p className="alert alert-warning small">Ohne Google-Bewertungslink (oben unter Standardwerte) wird nichts gesendet.</p>}
              <div><button className="btn btn-primary">Speichern</button></div>
            </ActionForm>
          </div>
        </section>

        <section className="card" id="reinigung" style={{ gridColumn: "1 / -1" }}>
          <div className="card-head"><h2>Hausmeister & Reinigung</h2><span className="muted small">Auftrag per E-Mail am Abreisetag</span></div>
          <div className="card-body">
            <ActionForm action={saveCleaningSettingsAction}>
              <label className="check"><input type="checkbox" name="enabled" defaultChecked={clean.enabled} /> Am Abreisetag automatisch einen Reinigungsauftrag schicken</label>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="cl-to">E-Mail-Adressen</label>
                  <input id="cl-to" name="recipients" className="input" defaultValue={clean.recipients.join(", ")} placeholder="hausmeister@example.com, reinigung@example.com" />
                  <span className="muted small">Mehrere Adressen mit Komma trennen.</span>
                </div>
                <div className="field">
                  <label htmlFor="cl-hour">Senden ab</label>
                  <select id="cl-hour" name="fromHour" className="select" defaultValue={clean.fromHour}>
                    {Array.from({ length: 16 }, (_, i) => i + 5).map((h) => <option key={h} value={h}>{h}:00 Uhr</option>)}
                  </select>
                </div>
              </div>
              <p className="muted small">
                Pro abreisendem Quartier eine kurze E-Mail: welches Quartier, Abreise und nächste Anreise. Mit dem Button „Erledigt melden“ bestätigt der Hausmeister ohne Anmeldung, dass gereinigt ist; das steht dann im Verlauf der Buchung.
              </p>
              <div><button className="btn btn-primary">Speichern</button></div>
            </ActionForm>
          </div>
        </section>

        <section className="card" id="rechnungsdaten" style={{ gridColumn: "1 / -1" }}>
          <div className="card-head"><h2>Rechnungsdaten</h2><span className="muted small">erscheinen auf jeder neuen Rechnung</span></div>
          <div className="card-body">
            <ActionForm action={saveInvoiceSettingsAction}>
              {missing.length > 0 && <p className="alert alert-warning small">Für gültige Rechnungen fehlen noch: {missing.join(", ")}.</p>}
              <div className="form-grid-4">
                <div className="field" style={{ gridColumn: "span 2" }}><label htmlFor="r-name">Name / Firma</label><input id="r-name" name="name" className="input" defaultValue={issuer.name} required /></div>
                <div className="field" style={{ gridColumn: "span 2" }}><label htmlFor="r-owner">Inhaber/in (optional)</label><input id="r-owner" name="owner" className="input" defaultValue={issuer.owner} placeholder="Vorname Nachname" /></div>
                <div className="field" style={{ gridColumn: "span 2", gridRow: "span 2" }}><label htmlFor="r-address">Anschrift</label><textarea id="r-address" name="address" className="textarea" rows={4} defaultValue={issuer.address} /></div>
                <div className="field"><label htmlFor="r-phone">Telefon</label><input id="r-phone" name="phone" className="input" defaultValue={issuer.phone} /></div>
                <div className="field"><label htmlFor="r-email">E-Mail</label><input id="r-email" name="email" type="email" className="input" defaultValue={issuer.email} /></div>
                <div className="field" style={{ gridColumn: "span 2" }}><label htmlFor="r-web">Website</label><input id="r-web" name="website" className="input" defaultValue={issuer.website} /></div>
                <div className="field"><label htmlFor="r-tax">Steuernummer</label><input id="r-tax" name="taxNumber" className="input" defaultValue={issuer.taxNumber} /></div>
                <div className="field"><label htmlFor="r-vatid">USt-IdNr. (falls vorhanden)</label><input id="r-vatid" name="vatId" className="input" defaultValue={issuer.vatId} placeholder="DE…" /></div>
                <div className="field"><label htmlFor="r-bank">Bank</label><input id="r-bank" name="bank" className="input" defaultValue={issuer.bank} /></div>
                <div className="field"><label htmlFor="r-bic">BIC</label><input id="r-bic" name="bic" className="input" defaultValue={issuer.bic} /></div>
                <div className="field" style={{ gridColumn: "span 2" }}><label htmlFor="r-iban">IBAN</label><input id="r-iban" name="iban" className="input" defaultValue={issuer.iban} placeholder="DE00 0000 0000 0000 0000 00" /></div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label className="check"><input type="checkbox" name="smallBusiness" defaultChecked={issuer.smallBusiness} /> Kleinunternehmer nach § 19 UStG (keine Umsatzsteuer auf der Rechnung)</label>
                </div>
                <div className="field"><label htmlFor="r-vat-a">USt Übernachtung</label>
                  <select id="r-vat-a" name="vatAccommodation" className="select" defaultValue={inv.vatAccommodation}>
                    <option value={7}>7 %</option><option value={19}>19 %</option><option value={0}>0 % / befreit</option>
                  </select>
                </div>
                <div className="field"><label htmlFor="r-vat-e">USt Zusatzleistungen</label>
                  <select id="r-vat-e" name="vatExtras" className="select" defaultValue={inv.vatExtras}>
                    <option value={19}>19 %</option><option value={7}>7 %</option><option value={0}>0 % / befreit</option>
                  </select>
                </div>
                <div className="field"><label htmlFor="r-due">Zahlungsziel (Tage)</label><input id="r-due" name="dueDays" type="number" min={0} max={90} className="input" defaultValue={inv.dueDays} /></div>
                <div className="field"><label htmlFor="r-prefix">Nummern-Präfix</label><input id="r-prefix" name="prefix" className="input" defaultValue={inv.prefix} maxLength={12} /><span className="muted small">z. B. {inv.prefix}{new Date().getFullYear()}-0001</span></div>
                <div className="field" style={{ gridColumn: "1 / -1" }}><label htmlFor="r-note">Standard-Hinweis auf der Rechnung</label><textarea id="r-note" name="note" className="textarea" rows={2} defaultValue={inv.note} /></div>
              </div>
              <p className="muted small">Die USt-Sätze sind Vorschläge und lassen sich je Position ändern (z. B. Aufenthalte über 6 Monate oft umsatzsteuerfrei). Bitte einmal mit dem Steuerberater abstimmen.</p>
              <div><button className="btn btn-primary">Rechnungsdaten speichern</button></div>
            </ActionForm>
          </div>
        </section>

        <section className="card" id="gaestemappe">
          <div className="card-head"><h2>Gästemappe</h2></div>
          <div className="card-body stack">
            <p className="muted small">Ein PDF mit Hausregeln, WLAN, Check-in usw. Es hängt an jeder Buchungsbestätigung.</p>
            {folder ? (
              <div className="row">
                <p className="alert alert-success small" style={{ flex: 1 }}>
                  Hinterlegt · {Math.max(1, Math.round(folder.size / 1024))} KB · {formatDateTime(folder.updatedAt)}
                </p>
                <a href="/einstellungen/gaestemappe" target="_blank" rel="noopener" className="btn btn-sm">Ansehen</a>
                <form action={deleteGuestFolderAction}><ConfirmButton label="Entfernen" confirmLabel="Wirklich entfernen?" /></form>
              </div>
            ) : (
              <p className="alert alert-warning small">Noch keine Gästemappe hinterlegt.</p>
            )}
            <ActionForm action={uploadGuestFolderAction} resetOnSuccess>
              <div className="field">
                <label htmlFor="g-file">{folder ? "Neue Version hochladen" : "PDF hochladen"}</label>
                <input id="g-file" name="file" type="file" accept="application/pdf,.pdf" className="input" required />
                <span className="muted small">Höchstens 10 MB.</span>
              </div>
              <div><button className="btn btn-primary">Hochladen</button></div>
            </ActionForm>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Anfragen von der Website</h2></div>
          <div className="card-body stack">
            {intakeOn ? (
              <p className="alert alert-success">Schnittstelle aktiv. Anfragen, die an <code>/api/anfragen</code> gesendet werden, erscheinen unter „Anfragen“.</p>
            ) : (
              <p className="alert alert-info">Noch nicht verbunden. Anfragen können Sie bis dahin über „Anfrage erfassen“ selbst eintragen.</p>
            )}
            <p className="muted small">Die Website bleibt davon unabhängig: Ist die Buchungsverwaltung nicht erreichbar, gehen Anfragen trotzdem per E-Mail ein.</p>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Mein Konto</h2></div>
          <div className="card-body stack">
            <p>Angemeldet als <b>{user.email}</b></p>
            <ActionForm action={changePasswordAction} resetOnSuccess>
              <div className="field">
                <label htmlFor="pw-current">Aktuelles Passwort</label>
                <input id="pw-current" name="current" type="password" className="input" autoComplete="current-password" required />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="pw-new">Neues Passwort</label>
                  <input id="pw-new" name="password" type="password" className="input" autoComplete="new-password" minLength={MIN_PASSWORD} required />
                </div>
                <div className="field">
                  <label htmlFor="pw-repeat">Wiederholen</label>
                  <input id="pw-repeat" name="repeat" type="password" className="input" autoComplete="new-password" minLength={MIN_PASSWORD} required />
                </div>
              </div>
              <div className="row">
                <button className="btn btn-primary">Passwort ändern</button>
                <span className="muted small">Mindestens {MIN_PASSWORD} Zeichen. Andere Geräte werden abgemeldet.</span>
              </div>
            </ActionForm>
            <form action={logout}><button className="btn">Abmelden</button></form>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Benutzer</h2></div>
          <div className="list">
            {users.map((u) => (
              <div key={u.id} className="list-item">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{u.name || u.email}</div>
                  {u.name && <div className="muted small">{u.email}</div>}
                </div>
                {u.id === user.id && <span className="badge">Sie</span>}
              </div>
            ))}
          </div>
          <div className="card-body muted small">Neue Benutzer werden auf dem Server angelegt (siehe README, Befehl <code>user.sh add</code>).</div>
        </section>
      </div>
    </>
  );
}
