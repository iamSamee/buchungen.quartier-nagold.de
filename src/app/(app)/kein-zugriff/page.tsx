import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { canSee, PAGES } from "@/lib/permissions";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Kein Zugriff" };

export default async function NoAccessPage() {
  const user = await requireAuth();
  const allowed = PAGES.filter((p) => canSee(user, p.key));
  return (
    <>
      <PageHead title="Kein Zugriff" subtitle="Diese Seite ist für Ihr Benutzerkonto nicht freigegeben. Bitte wenden Sie sich an den Administrator." />
      <div className="card">
        <div className="list">
          {allowed.map((p) => <Link key={p.key} href={p.href} className="list-item">{p.label}</Link>)}
          <Link href="/einstellungen" className="list-item">Mein Konto</Link>
        </div>
      </div>
    </>
  );
}
