"use server";
/**
 * Public: the guest accepts or declines an offer. Only works with a valid signed link.
 * No revalidatePath: the app's pages read the database on every request anyway, and
 * re-rendering this page would replace the thank-you message with "already answered".
 */
import { answerOffer } from "@/lib/offers";

export type AnswerState = { done?: string; error?: string };

export async function answerOfferAction(_prev: AnswerState, fd: FormData): Promise<AnswerState> {
  const answer = fd.get("answer") === "decline" ? "decline" : "accept";
  const r = await answerOffer(String(fd.get("b") ?? ""), String(fd.get("t") ?? ""), answer);
  return r.ok ? { done: r.message } : { error: r.message };
}
