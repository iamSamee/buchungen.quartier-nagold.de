"use client";
import { useActionState, useState } from "react";
import { answerOfferAction, type AnswerState } from "./actions";

/** One more tap on the page, so link scanners in mail programs never answer an offer by themselves. */
export function AnswerForm({ b, t, initial }: { b: string; t: string; initial: "accept" | "decline" }) {
  const [state, action, pending] = useActionState<AnswerState, FormData>(answerOfferAction, {});
  const [mode, setMode] = useState(initial);
  if (state.done) return <p className="alert alert-success" style={{ marginTop: 16, fontSize: 16 }}>{state.done}</p>;
  return (
    <form action={action} style={{ marginTop: 18 }} className="stack">
      <input type="hidden" name="b" value={b} />
      <input type="hidden" name="t" value={t} />
      {mode === "accept" ? (
        <>
          <button name="answer" value="accept" className="btn btn-success" disabled={pending} style={{ fontSize: 17, padding: "14px 20px" }}>
            ✓ Angebot verbindlich annehmen
          </button>
          <button type="button" className="btn-link muted" onClick={() => setMode("decline")} disabled={pending}>Angebot ablehnen</button>
        </>
      ) : (
        <>
          <p>Möchten Sie das Angebot wirklich ablehnen?</p>
          <button name="answer" value="decline" className="btn btn-danger" disabled={pending} style={{ fontSize: 16, padding: "12px 20px" }}>Ja, Angebot ablehnen</button>
          <button type="button" className="btn-link" onClick={() => setMode("accept")} disabled={pending}>Doch annehmen</button>
        </>
      )}
      {state.error && <p className="alert alert-error">{state.error}</p>}
    </form>
  );
}
