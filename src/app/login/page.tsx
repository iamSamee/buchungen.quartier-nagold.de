import Link from "next/link";
import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Anmelden" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ neu?: string }> }) {
  if (await isAuthenticated()) redirect("/");
  const { neu } = await searchParams;
  return (
    <main className="login">
      <div className="card login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Quartier Nagold" width={180} height={140} className="login-logo" />
        <h1>Buchungsverwaltung</h1>
        <p className="muted">Bitte mit E-Mail und Passwort anmelden.</p>
        {neu && <p className="alert alert-success" style={{ marginTop: 16 }}>Neues Passwort gespeichert. Sie können sich jetzt anmelden.</p>}
        <LoginForm />
        <p className="small" style={{ marginTop: 16, textAlign: "center" }}>
          <Link href="/passwort-vergessen">Passwort vergessen?</Link>
        </p>
      </div>
    </main>
  );
}
