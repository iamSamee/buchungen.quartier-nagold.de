import Link from "next/link";

export default function NotFound() {
  return (
    <main className="login">
      <div className="card login-card">
        <h1>Nicht gefunden</h1>
        <p className="muted">Diese Seite oder Buchung gibt es nicht (mehr).</p>
        <p style={{ marginTop: 16 }}><Link href="/" className="btn">Zur Übersicht</Link></p>
      </div>
    </main>
  );
}
