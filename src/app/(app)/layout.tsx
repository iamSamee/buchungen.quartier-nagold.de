import type { ReactNode } from "react";
import { requireAuth } from "@/lib/auth";
import { countRequests } from "@/lib/repo";
import { Nav } from "@/components/Nav";
import { logout } from "../actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireAuth();
  const requests = countRequests();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <strong>Quartier Nagold</strong>
          <span>Buchungsverwaltung</span>
        </div>
        <Nav requests={requests} variant="sidebar" />
        <div className="sidebar-foot">
          <form action={logout}>
            <button>Abmelden</button>
          </form>
        </div>
      </aside>
      <main className="main">{children}</main>
      <Nav requests={requests} variant="mobile" />
    </div>
  );
}
