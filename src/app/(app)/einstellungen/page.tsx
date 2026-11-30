import Link from "next/link";
import { listUsers, MIN_PASSWORD, requireAuth } from "@/lib/auth";
import { Icon } from "@/components/Icons";
import { centsToInput } from "@/lib/pricing";
import { getSetting } from "@/lib/repo";
import { changePasswordAction, logout, saveSettingsAction } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Einstellungen" };

export default async function SettingsPage() {
  const user = await requireAuth();
  const users = listUsers();
  const intakeOn = (process.env.INTAKE_API_KEY ?? "").length >= 16;
  return (
    <>
      <PageHead title="Einstellungen" />
      <div className="grid-2">
        <section className="card">
          <div className="card-head"><h2>Verwaltung</h2></div>
          <div className="list">
            <Link href="/verfuegbarkeit" className="list-item"><Icon name="lock" /> <span style={{ flex: 1 }}>Verfügbarkeit & Sperrzeiten</span><Icon name="right" /></Link>
            <Link href="/preise" className="list-item"><Icon name="tag" /> <span style={{ flex: 1 }}>Preise, Quartiere & Zusatzleistungen</span><Icon name="right" /></Link>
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
              <div><button className="btn btn-primary">Speichern</button></div>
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
