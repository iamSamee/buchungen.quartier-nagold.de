import Link from "next/link";
import type { ReactNode } from "react";
import { requireAuth } from "@/lib/auth";
import { countRequests } from "@/lib/repo";
import { Nav } from "@/components/Nav";
import { logout } from "../actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireAuth();
  const requests = countRequests();
  const access = { role: user.role, pages: user.pages };
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link href="/" className="brand" aria-label="Quartier Nagold – zur Übersicht">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Quartier Nagold" width={160} height={125} />
          <span>Buchungsverwaltung</span>
        </Link>
        <Nav requests={requests} variant="sidebar" access={access} />
        <div className="sidebar-foot">
          <div className="small" style={{ color: "#94a3b8", overflow: "hidden", textOverflow: "ellipsis" }} title={user.email}>{user.name || user.email}</div>
          <form action={logout}>
            <button>Abmelden</button>
          </form>
        </div>
      </aside>
      <main className="main">
        <Link href="/" className="mobile-brand" aria-label="Quartier Nagold – zur Übersicht">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Quartier Nagold" width={64} height={50} />
          <span>Buchungsverwaltung</span>
        </Link>
        {children}
      </main>
      <Nav requests={requests} variant="mobile" access={access} />
    </div>
  );
}
