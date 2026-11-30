import { verifyUnsubscribe } from "@/lib/campaigns";
import { UnsubscribeForm } from "./UnsubscribeForm";

export const metadata = { title: "Abmelden" };

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ e?: string; t?: string }> }) {
  const { e = "", t = "" } = await searchParams;
  const email = verifyUnsubscribe(e, t);
  return (
    <main className="login">
      <div className="card login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Quartier Nagold" width={180} height={140} className="login-logo" />
        <h1>Werbe-E-Mails abbestellen</h1>
        {email ? (
          <>
            <p className="muted">Möchten Sie für <b>{email}</b> keine Angebote und Neuigkeiten mehr per E-Mail erhalten?</p>
            <UnsubscribeForm e={e} t={t} />
          </>
        ) : (
          <p className="alert alert-error" style={{ marginTop: 16 }}>Dieser Link ist ungültig oder unvollständig. Antworten Sie einfach auf unsere E-Mail, dann tragen wir Sie aus.</p>
        )}
      </div>
    </main>
  );
}
