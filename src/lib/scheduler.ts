/**
 * Background jobs, started once per server process from src/instrumentation.ts.
 * Checked every hour: the cleaning job on the departure day and the review request after checkout.
 */
import { sendDueCleaningJobs } from "./cleaning";
import { sendDueReviewRequests } from "./reviews";

const HOUR = 60 * 60 * 1000;
let started = false;

export function startScheduler() {
  if (started) return;
  started = true;
  const tick = async () => {
    for (const job of [sendDueCleaningJobs, sendDueReviewRequests]) {
      await job().catch((err) => console.error("[scheduler]", err));
    }
  };
  setTimeout(tick, 60 * 1000); // shortly after start, then hourly
  setInterval(tick, HOUR).unref();
}
