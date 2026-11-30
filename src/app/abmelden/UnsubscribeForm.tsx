"use client";
import { useActionState } from "react";
import { unsubscribe, type UnsubscribeState } from "./actions";

export function UnsubscribeForm({ e, t }: { e: string; t: string }) {
  const [state, action, pending] = useActionState<UnsubscribeState, FormData>(unsubscribe, {});
  if (state.done) return <p className="alert alert-success" style={{ marginTop: 16 }}>Sie wurden abgemeldet und erhalten keine Werbe-E-Mails mehr von uns.</p>;
  return (
    <form action={action} style={{ marginTop: 16 }} className="stack">
      <input type="hidden" name="e" value={e} />
      <input type="hidden" name="t" value={t} />
      <button className="btn btn-primary" disabled={pending}>Abmelden</button>
      {state.error && <p className="alert alert-error">{state.error}</p>}
    </form>
  );
}
