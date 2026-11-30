import Link from "next/link";
import { requestPasswordReset } from "../actions";
import { ActionForm } from "@/components/forms";

export const metadata = { title: "Passwort vergessen" };

export default function ForgotPasswordPage() {
  return (
    <main className="login">
      <div className="card login-card">
        <p className="eyebrow">Quartier Nagold</p>
        <h1>Passwort vergessen</h1>
        <p className="muted">Wir schicken Ihnen einen Link, mit dem Sie ein neues Passwort festlegen.</p>
        <div style={{ marginTop: 20 }}>
          <ActionForm action={requestPasswordReset}>
            <div className="field">
              <label htmlFor="email">E-Mail</label>
              <input id="email" name="email" type="email" className="input" autoComplete="username" required autoFocus />
            </div>
            <button className="btn btn-primary">Link senden</button>
          </ActionForm>
        </div>
        <p className="small" style={{ marginTop: 16, textAlign: "center" }}><Link href="/login">Zurück zur Anmeldung</Link></p>
      </div>
    </main>
  );
}
