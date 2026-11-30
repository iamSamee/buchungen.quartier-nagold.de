import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { Icon } from "@/components/Icons";
import { centsToInput } from "@/lib/pricing";
import { getSetting } from "@/lib/repo";
import { logout, saveSettingsAction } from "@/app/actions";
import { ActionForm } from "@/components/forms";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Einstellungen" };

export default async function SettingsPage() {
  await requireAuth();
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
            <p className="muted small">Die Verbindung wird technisch eingerichtet (Schlüssel <code>INTAKE_API_KEY</code>). Die Website bleibt davon unabhängig.</p>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Sicherheit</h2></div>
          <div className="card-body stack">
            <p className="muted small">Das Passwort wird auf dem Server festgelegt. Wird es geändert, werden alle Geräte abgemeldet.</p>
            <form action={logout}><button className="btn">Abmelden</button></form>
          </div>
        </section>
      </div>
    </>
  );
}
