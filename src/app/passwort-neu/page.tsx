import Link from "next/link";
import { MIN_PASSWORD, resetTokenValid } from "@/lib/auth";
import { setNewPassword } from "../actions";
import { ActionForm } from "@/components/forms";

export const metadata = { title: "Neues Passwort" };

export default async function NewPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = String((await searchParams).token ?? "").slice(0, 200);
  const valid = token !== "" && resetTokenValid(token);
  return (
    <main className="login">
      <div className="card login-card">
        <p className="eyebrow">Quartier Nagold</p>
        <h1>Neues Passwort</h1>
        {valid ? (
          <div style={{ marginTop: 20 }}>
            <ActionForm action={setNewPassword}>
              <input type="hidden" name="token" value={token} />
              <div className="field">
                <label htmlFor="password">Neues Passwort</label>
                <input id="password" name="password" type="password" className="input" autoComplete="new-password" minLength={MIN_PASSWORD} required autoFocus />
                <span className="muted small">Mindestens {MIN_PASSWORD} Zeichen.</span>
              </div>
              <div className="field">
                <label htmlFor="repeat">Wiederholen</label>
                <input id="repeat" name="repeat" type="password" className="input" autoComplete="new-password" minLength={MIN_PASSWORD} required />
              </div>
              <button className="btn btn-primary">Passwort speichern</button>
            </ActionForm>
          </div>
        ) : (
          <>
            <p className="alert alert-error" style={{ marginTop: 16 }}>Dieser Link ist abgelaufen oder wurde schon benutzt.</p>
            <p style={{ marginTop: 16 }}><Link href="/passwort-vergessen" className="btn">Neuen Link anfordern</Link></p>
          </>
        )}
      </div>
    </main>
  );
}
