"use client";
/** Client form helpers: action forms with inline feedback, two-step delete buttons. */
import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/app/actions";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

export function ActionForm({ action, children, className, resetOnSuccess }: { action: Action; children: ReactNode; className?: string; resetOnSuccess?: boolean }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      className={className}
      aria-busy={pending || undefined}
      onSubmit={(e) => {
        // Manual submit so a failed save keeps what was typed (a plain `action` prop resets the form).
        e.preventDefault();
        // Include the clicked button's name/value (e.g. intent=…), like a normal form submit.
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => formAction(fd));
      }}
    >
      <fieldset disabled={pending} className="stack">
        {children}
        {state.error && <p className="alert alert-error" role="alert">{state.error}</p>}
        {state.ok && <p className="alert alert-success" role="status">{state.ok}</p>}
      </fieldset>
    </form>
  );
}

/** Asks for a second click instead of a browser dialog. */
export function ConfirmButton({ label, confirmLabel = "Wirklich?", className = "btn btn-sm btn-danger" }: { label: string; confirmLabel?: string; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type={armed ? "submit" : "button"}
      className={`${className}${armed ? " armed" : ""}`}
      onClick={(e) => {
        if (!armed) {
          e.preventDefault();
          setArmed(true);
        }
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

/**
 * Submit button that asks first if the thing was already sent (e.g. an offer):
 * a small in-page dialog with Ja / Nein instead of a browser popup.
 */
export function ResendGuardButton({ sentAt, question, label, className = "btn btn-primary", name, value, disabled, formAction }: {
  sentAt: string | null; question: string; label: ReactNode; className?: string; name?: string; value?: string; disabled?: boolean;
  formAction?: (fd: FormData) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  return (
    <>
      <button
        ref={button}
        className={className}
        name={name}
        value={value}
        disabled={disabled}
        formAction={formAction}
        onClick={(e) => {
          if (sentAt && !confirmed.current) {
            e.preventDefault();
            dialog.current?.showModal();
          }
          confirmed.current = false;
        }}
      >
        {label}
      </button>
      <dialog ref={dialog} className="dialog" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <p style={{ margin: "0 0 18px" }}>{question}</p>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>Nein</button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              dialog.current?.close();
              confirmed.current = true;
              button.current?.click();
            }}
          >
            Ja, erneut senden
          </button>
        </div>
      </dialog>
    </>
  );
}

/** Ticks / unticks all checkboxes named `name` in the same form. */
export function SelectAll({ name = "id", label = "Alle auswählen" }: { name?: string; label?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      onChange={(e) => {
        e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`).forEach((c) => (c.checked = e.currentTarget.checked));
      }}
    />
  );
}
