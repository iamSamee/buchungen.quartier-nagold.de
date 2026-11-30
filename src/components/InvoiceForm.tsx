"use client";
/** Creates an invoice from a booking. Everything is prefilled and can be adjusted before issuing. */
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { createInvoiceAction, type FormState } from "@/app/actions";
import { centsToInput, formatMoney, parseMoney, vatOfGross } from "@/lib/pricing";
import type { InvoiceLine } from "@/lib/types";

export type InvoiceFormDraft = {
  bookingId: number;
  recipient: string;
  recipientEmail: string;
  issueDate: string;
  dueDate: string;
  serviceStart: string;
  serviceEnd: string;
  lines: InvoiceLine[];
  paidBeforeCents: number;
  note: string;
};

type EditLine = { description: string; amount: string; vatRate: number };

export function InvoiceForm({ draft, smallBusiness, missing }: { draft: InvoiceFormDraft; smallBusiness: boolean; missing: string[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createInvoiceAction, {});
  const [lines, setLines] = useState<EditLine[]>(draft.lines.map((l) => ({ description: l.description, amount: centsToInput(l.amountCents), vatRate: l.vatRate })));
  const [paidBefore, setPaidBefore] = useState(centsToInput(draft.paidBeforeCents));
  const update = (i: number, patch: Partial<EditLine>) => setLines((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const total = lines.reduce((sum, l) => sum + (parseMoney(l.amount) ?? 0), 0);
  const vat = new Map<number, number>();
  if (!smallBusiness) for (const l of lines) if (l.vatRate > 0) vat.set(l.vatRate, (vat.get(l.vatRate) ?? 0) + (parseMoney(l.amount) ?? 0));
  const paid = parseMoney(paidBefore) ?? 0;

  return (
    <form
      className="grid-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="bookingId" value={draft.bookingId} />
      <div className="stack">
        {missing.length > 0 && (
          <p className="alert alert-warning">
            In den Rechnungsdaten fehlen noch Pflichtangaben: {missing.join(", ")}. <Link href="/einstellungen#rechnungsdaten">Jetzt ergänzen</Link>
          </p>
        )}
        <section className="card">
          <div className="card-head"><h2>Empfänger & Daten</h2></div>
          <div className="card-body form-grid">
            <div className="field">
              <label htmlFor="i-recipient">Rechnungsempfänger</label>
              <textarea id="i-recipient" name="recipient" className="textarea" rows={5} defaultValue={draft.recipient} required />
              <label className="check small"><input type="checkbox" name="saveAddress" defaultChecked /> Adresse in der Buchung speichern</label>
            </div>
            <div className="stack" style={{ gap: 14 }}>
              <div className="field">
                <label htmlFor="i-email">E-Mail für den Versand</label>
                <input id="i-email" name="recipientEmail" type="email" className="input" defaultValue={draft.recipientEmail} />
              </div>
              <div className="form-grid">
                <div className="field"><label htmlFor="i-date">Rechnungsdatum</label><input id="i-date" name="issueDate" type="date" className="input" defaultValue={draft.issueDate} required /></div>
                <div className="field"><label htmlFor="i-due">Zahlbar bis</label><input id="i-due" name="dueDate" type="date" className="input" defaultValue={draft.dueDate} required /></div>
                <div className="field"><label htmlFor="i-from">Leistung von</label><input id="i-from" name="serviceStart" type="date" className="input" defaultValue={draft.serviceStart} /></div>
                <div className="field"><label htmlFor="i-to">Leistung bis</label><input id="i-to" name="serviceEnd" type="date" className="input" defaultValue={draft.serviceEnd} /></div>
              </div>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Positionen</h2><span className="muted small">Beträge brutto (inkl. USt)</span></div>
          <div className="table-wrap">
            <table className="table extras-table">
              <thead><tr><th>Beschreibung</th><th style={{ width: 130 }}>Betrag (€)</th>{!smallBusiness && <th style={{ width: 100 }}>USt</th>}<th /></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td><textarea name="lineDescription" className="textarea" rows={2} style={{ minHeight: 0 }} value={l.description} onChange={(e) => update(i, { description: e.target.value })} aria-label="Beschreibung" />{smallBusiness && <input type="hidden" name="lineVat" value={0} />}</td>
                    <td><input name="lineAmount" className="input input-sm" inputMode="decimal" value={l.amount} onChange={(e) => update(i, { amount: e.target.value })} aria-label="Betrag" /></td>
                    {!smallBusiness && (
                      <td>
                        <select name="lineVat" className="select input-sm" value={l.vatRate} onChange={(e) => update(i, { vatRate: Number(e.target.value) })} aria-label="USt-Satz">
                          <option value={7}>7 %</option>
                          <option value={19}>19 %</option>
                          <option value={0}>0 % / befreit</option>
                        </select>
                      </td>
                    )}
                    <td className="right"><button type="button" className="btn-link danger" onClick={() => setLines((x) => x.filter((_, j) => j !== i))}>Entfernen</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-body">
            <button type="button" className="btn btn-sm" onClick={() => setLines((x) => [...x, { description: "", amount: "", vatRate: smallBusiness ? 0 : 19 }])}>+ Position</button>
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Hinweis auf der Rechnung</h2></div>
          <div className="card-body">
            <textarea name="note" className="textarea" rows={3} defaultValue={draft.note} aria-label="Hinweis" />
          </div>
        </section>
      </div>

      <div className="stack" style={{ position: "sticky", top: 16 }}>
        <section className="card">
          <div className="card-head"><h2>Summe</h2></div>
          <div className="card-body price-lines">
            {!smallBusiness &&
              [...vat.entries()].sort(([a], [b]) => a - b).map(([rate, gross]) => (
                <div key={rate} className="price-line small"><span>enthaltene USt {rate} %</span><span className="num">{formatMoney(vatOfGross(gross, rate))}</span></div>
              ))}
            {smallBusiness && <p className="muted small">Kleinunternehmer (§ 19 UStG): keine Umsatzsteuer.</p>}
            <div className="price-total"><span>Rechnungsbetrag</span><span className="num">{formatMoney(total)}</span></div>
            <div className="field" style={{ marginTop: 8 }}>
              <label htmlFor="i-paid">Bereits bezahlt (€)</label>
              <input id="i-paid" name="paidBefore" className="input" inputMode="decimal" value={paidBefore} onChange={(e) => setPaidBefore(e.target.value)} />
              <span className="muted small">Wird auf der Rechnung abgezogen. Kaution nicht mitrechnen.</span>
            </div>
            {paid > 0 && <div className="price-line"><b>Offen</b><b className="num">{formatMoney(Math.max(0, total - paid))}</b></div>}
          </div>
        </section>
        {state.error && <p className="alert alert-error" role="alert">{state.error}</p>}
        <p className="muted small">Mit dem Erstellen bekommt die Rechnung ihre feste Nummer und kann nicht mehr geändert werden. Korrektur: stornieren und neu erstellen.</p>
        <div className="row">
          <button className="btn btn-primary" disabled={pending}>{pending ? "Erstelle …" : "Rechnung erstellen"}</button>
          <Link href={`/buchungen/${draft.bookingId}`} className="btn btn-ghost">Abbrechen</Link>
        </div>
      </div>
    </form>
  );
}
