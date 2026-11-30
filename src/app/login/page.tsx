import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Anmelden" };

export default async function LoginPage() {
  if (await isAuthenticated()) redirect("/");
  return (
    <main className="login">
      <div className="card login-card">
        <p className="eyebrow">Quartier Nagold</p>
        <h1>Buchungsverwaltung</h1>
        <p className="muted">Bitte mit Ihrem Passwort anmelden.</p>
        <LoginForm />
      </div>
    </main>
  );
}
