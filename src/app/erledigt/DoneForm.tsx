"use client";
import { useActionState } from "react";
import { confirmCleaning, type DoneState } from "./actions";

export function DoneForm({ b, t, apartment }: { b: string; t: string; apartment: string }) {
  const [state, action, pending] = useActionState<DoneState, FormData>(confirmCleaning, {});
  if (state.done) return <p className="alert alert-success" style={{ marginTop: 16, fontSize: 17 }}>✓ {state.done}</p>;
  return (
    <form action={action} style={{ marginTop: 16 }} className="stack">
      <input type="hidden" name="b" value={b} />
      <input type="hidden" name="t" value={t} />
      <button className="btn btn-success" disabled={pending} style={{ fontSize: 18, padding: "16px 20px" }}>✓ {apartment} ist sauber</button>
      {state.error && <p className="alert alert-error">{state.error}</p>}
    </form>
  );
}
