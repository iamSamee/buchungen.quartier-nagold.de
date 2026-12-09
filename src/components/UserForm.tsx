"use client";
/** Add or edit a user: email, name, role and (for staff) the pages they may open. */
import { useState } from "react";
import { saveUserAction } from "@/app/actions";
import { DEFAULT_EDITOR_PAGES, PAGES, ROLE_LABEL, type PageKey, type Role } from "@/lib/permissions";
import { ActionForm } from "./forms";

export function UserForm({ user, isSelf = false }: { user?: { id: number; email: string; name: string; role: Role; pages: PageKey[] }; isSelf?: boolean }) {
  const [role, setRole] = useState<Role>(user?.role ?? "editor");
  const key = user?.id ?? "new";
  return (
    <ActionForm action={saveUserAction} resetOnSuccess={!user}>
      {user && <input type="hidden" name="id" value={user.id} />}
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`u-email-${key}`}>E-Mail (Benutzername)</label>
          <input id={`u-email-${key}`} name="email" type="email" className="input" defaultValue={user?.email} required autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor={`u-name-${key}`}>Name</label>
          <input id={`u-name-${key}`} name="name" className="input" defaultValue={user?.name} autoComplete="off" />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`u-role-${key}`}>Rolle</label>
        <select id={`u-role-${key}`} name="role" className="select" value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={isSelf}>
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        {isSelf && <input type="hidden" name="role" value={role} />}
        <span className="muted small">
          {role === "admin" ? "Darf alles, auch löschen und Benutzer verwalten." : "Sieht nur die freigegebenen Seiten. Kann nichts löschen und keine Benutzer verwalten."}
        </span>
      </div>
      {role === "editor" && (
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 6 }}>Freigegebene Seiten</legend>
          <div className="row" style={{ gap: "6px 16px" }}>
            {PAGES.map((p) => (
              <label key={p.key} className="check small">
                <input type="checkbox" name="pages" value={p.key} defaultChecked={(user?.pages.length ? user.pages : DEFAULT_EDITOR_PAGES).includes(p.key)} /> {p.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div><button className="btn btn-primary">{user ? "Speichern" : "Benutzer anlegen & einladen"}</button></div>
    </ActionForm>
  );
}
