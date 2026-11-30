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
        const fd = new FormData(e.currentTarget);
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
