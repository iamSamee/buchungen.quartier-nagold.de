import type { ReactNode } from "react";
import { requireAuth } from "@/lib/auth";
import { countRequests } from "@/lib/repo";
import { Nav } from "@/components/Nav";
import { logout } from "../actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireAuth();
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
          <div className="small" style={{ color: "#94a3b8", overflow: "hidden", textOverflow: "ellipsis" }} title={user.email}>{user.name || user.email}</div>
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
