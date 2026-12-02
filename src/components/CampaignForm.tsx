"use client";
/** Compose a promotional email, pick recipients, send a test or send to all selected. */
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";
import { sendCampaignAction, type FormState } from "@/app/actions";
import { formatDate } from "@/lib/dates";

type R = { email: string; firstName: string; name: string; greeting: string; stays: number; lastDeparture: string; imported: boolean };

const TEMPLATE = `{anrede},

vielen Dank, dass Sie bei uns im Quartier Nagold gewohnt haben!

Sie haben wieder ein Projekt in der Region oder kennen jemanden, der eine Unterkunft sucht? Unsere möblierten Quartiere sind ab sofort wieder frei – mit Küche, Bad, WLAN und nur 350 m vom Bahnhof Nagold entfernt.

Einfach auf diese E-Mail antworten oder anrufen: 0711 25264624

Herzliche Grüße
Ihr Team vom Quartier Nagold`;

export function CampaignForm({ past, all, ctaDefault }: { past: R[]; all: R[]; ctaDefault: { label: string; url: string } }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<FormState, FormData>(sendCampaignAction, {});
  const [onlyPast, setOnlyPast] = useState(true);
  const list = onlyPast ? past : all;
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const selected = list.filter((r) => !unchecked.has(r.email)).length;
  const toggle = (email: string) => setUnchecked((s) => { const n = new Set(s); if (n.has(email)) n.delete(email); else n.add(email); return n; });

  const submit = (mode: "test" | "send") => (e: React.MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.form;
    if (!form || !form.reportValidity()) return;
    const fd = new FormData(form);
    fd.set("mode", mode);
    setConfirm(false);
    startTransition(async () => {
      await action(fd);
      router.refresh();
    });
  };

  return (
    <form className="grid-3" onSubmit={(e) => e.preventDefault()}>
      <input type="hidden" name="onlyPast" value={onlyPast ? "1" : "0"} />
      <section className="card">
        <div className="card-head"><h2>E-Mail schreiben</h2></div>
        <div className="card-body stack">
          <div className="field"><label htmlFor="c-subject">Betreff</label><input id="c-subject" name="subject" className="input" required maxLength={200} defaultValue="Wieder in Nagold? Ihr Quartier wartet" /></div>
          <div className="field">
            <label htmlFor="c-body">Text</label>
            <textarea id="c-body" name="body" className="textarea" rows={16} required defaultValue={TEMPLATE} />
            <span className="muted small">Der Betreff erscheint als Überschrift über dem Text. Platzhalter: <code>{"{anrede}"}</code> wird zu „Sehr geehrte Frau Muster“ (ohne bekannte Anrede: „Guten Tag Max Muster“), <code>{"{vorname}"}</code> und <code>{"{name}"}</code> zum Namen. Logo und Abmeldelink kommen automatisch dazu.</span>
          </div>
          <div className="form-grid">
            <div className="field"><label htmlFor="c-cta-label">Button-Text</label><input id="c-cta-label" name="ctaLabel" className="input" maxLength={60} defaultValue={ctaDefault.label} /></div>
            <div className="field"><label htmlFor="c-cta-url">Button-Link</label><input id="c-cta-url" name="ctaUrl" className="input" maxLength={500} defaultValue={ctaDefault.url} placeholder="https://…" /></div>
            <span className="full muted small">Erscheint als Button unter dem Text, z. B. zum Anfrageformular auf der Website oder „tel:071125264624“. Button-Text leer lassen, um keinen Button zu zeigen.</span>
          </div>
          {state.error && <p className="alert alert-error" role="alert">{state.error}</p>}
          {state.ok && <p className="alert alert-success" role="status">{state.ok}</p>}
          <div className="row">
            <button type="button" className="btn" disabled={pending} onClick={submit("test")}>Testmail an mich</button>
            <span className="spacer" />
            {!confirm ? (
              <button type="button" className="btn btn-primary" disabled={pending || selected === 0} onClick={() => setConfirm(true)}>
                An {selected} {selected === 1 ? "Gast" : "Gäste"} senden …
              </button>
            ) : (
              <>
                <span className="small">Wirklich an {selected} Empfänger senden?</span>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>Abbrechen</button>
                <button type="button" className="btn btn-primary" disabled={pending} onClick={submit("send")}>Ja, jetzt senden</button>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Empfänger</h2><span className="spacer" /><span className="muted small">{selected} von {list.length}</span></div>
        <div className="card-body stack" style={{ gap: 10 }}>
          <div className="row small">
            <label className="check"><input type="radio" checked={onlyPast} onChange={() => setOnlyPast(true)} /> Ehemalige Gäste ({past.length})</label>
            <label className="check"><input type="radio" checked={!onlyPast} onChange={() => setOnlyPast(false)} /> Alle Gäste, auch aktuelle und künftige ({all.length})</label>
          </div>
          <div className="row small">
            <button type="button" className="btn-link" onClick={() => setUnchecked(new Set())}>Alle auswählen</button>
            <button type="button" className="btn-link" onClick={() => setUnchecked(new Set(list.map((r) => r.email)))}>Keine</button>
          </div>
        </div>
        <div className="list" style={{ maxHeight: 460, overflowY: "auto", borderTop: "1px solid var(--border)" }}>
          {list.length === 0 && <div className="empty">Noch keine Gäste mit E-Mail-Adresse.</div>}
          {list.map((r) => (
            <label key={r.email} className="list-item" style={{ cursor: "pointer", padding: "9px 16px" }}>
              <input type="checkbox" name="email" value={r.email} checked={!unchecked.has(r.email)} onChange={() => toggle(r.email)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>{r.name || r.email}</div>
                <div className="muted small" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {r.email} · {r.imported ? "aus der Gästeliste" : `${r.stays}× · zuletzt bis ${formatDate(r.lastDeparture)}`}
                </div>
              </div>
            </label>
          ))}
        </div>
      </section>
    </form>
  );
}
