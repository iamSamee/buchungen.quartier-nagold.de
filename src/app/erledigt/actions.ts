"use server";
/** Public: the caretaker confirms a cleaning. Only works with a valid signed link. */
import { markCleaningDone, verifyDone } from "@/lib/cleaning";

export type DoneState = { done?: string; error?: string };

export async function confirmCleaning(_prev: DoneState, fd: FormData): Promise<DoneState> {
  const id = verifyDone(String(fd.get("b") ?? ""), String(fd.get("t") ?? ""));
  if (!id) return { error: "Dieser Link ist ungültig." };
  const r = markCleaningDone(id);
  if (!r) return { error: "Diese Buchung gibt es nicht mehr." };
  return { done: r.already ? `${r.apartment} war schon als erledigt gemeldet (${r.already}).` : `Danke! ${r.apartment} ist als gereinigt gemeldet.` };
}
