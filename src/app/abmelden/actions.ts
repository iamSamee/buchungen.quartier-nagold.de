"use server";
/** Public: unsubscribe from promotional emails. Only works with a valid signed link. */
import { addOptOut, verifyUnsubscribe } from "@/lib/campaigns";

export type UnsubscribeState = { done?: boolean; error?: string };

export async function unsubscribe(_prev: UnsubscribeState, fd: FormData): Promise<UnsubscribeState> {
  const email = verifyUnsubscribe(String(fd.get("e") ?? ""), String(fd.get("t") ?? ""));
  if (!email) return { error: "Dieser Link ist ungültig." };
  addOptOut(email, "link");
  return { done: true };
}
