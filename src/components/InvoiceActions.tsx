"use client";
/** Send an invoice by email, and change its status (paid, cancelled, open again). */
import { useActionState } from "react";
import { invoiceStatusAction, sendInvoiceAction, type FormState } from "@/app/actions";
import { ActionForm, ConfirmButton } from "./forms";
import type { InvoiceStatus } from "@/lib/types";

export function SendInvoiceForm({ id, to, subject, text, sentInfo, taxBcc, copyTo }: { id: number; to: string; subject: string; text: string; sentInfo?: string; taxBcc?: string; copyTo: string }) {
  return (
    <ActionForm action={sendInvoiceAction}>
      <input type="hidden" name="id" value={id} />
      {sentInfo && <p className="alert alert-info small">{sentInfo}</p>}
      <div className="field"><label htmlFor="m-to">An</label><input id="m-to" name="to" type="email" className="input" defaultValue={to} required /></div>
      <div className="field"><label htmlFor="m-subject">Betreff</label><input id="m-subject" name="subject" className="input" defaultValue={subject} required /></div>
      <div className="field"><label htmlFor="m-text">Text</label><textarea id="m-text" name="text" className="textarea" rows={11} defaultValue={text} required /></div>
      <label className="check small"><input type="checkbox" name="copy" defaultChecked /> Kopie an {copyTo} (BCC)</label>
      {taxBcc && <label className="check small"><input type="checkbox" name="taxCopy" defaultChecked /> Kopie an Steuerberater (BCC: {taxBcc})</label>}
      <div className="row">
        <button className="btn btn-primary">{sentInfo ? "Erneut senden" : "Rechnung senden"}</button>
        <span className="muted small">Die Rechnung hängt als PDF an.</span>
      </div>
    </ActionForm>
  );
}

export function InvoiceStatusButtons({ id, status }: { id: number; status: InvoiceStatus }) {
  const [state, action, pending] = useActionState<FormState, FormData>(invoiceStatusAction, {});
  const button = (s: InvoiceStatus, label: string, cls: string, confirm?: string) => (
    <form action={action} style={{ display: "contents" }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={s} />
      {confirm ? <ConfirmButton label={label} confirmLabel={confirm} className={cls} /> : <button className={cls}>{label}</button>}
    </form>
  );
  return (
    <div className="stack" style={{ gap: 10 }} aria-busy={pending || undefined}>
      <div className="row">
        {status === "issued" && button("paid", "Als bezahlt markieren", "btn btn-sm btn-success")}
        {status === "paid" && button("issued", "Wieder auf offen setzen", "btn btn-sm")}
        {status !== "cancelled" && button("cancelled", "Stornieren", "btn btn-sm btn-danger", "Wirklich stornieren?")}
      </div>
      {state.error && <p className="alert alert-error" role="alert">{state.error}</p>}
      {state.ok && <p className="alert alert-success" role="status">{state.ok}</p>}
    </div>
  );
}
