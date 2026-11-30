/**
 * One-click unsubscribe (RFC 8058): mail programs POST here when the guest clicks
 * "Abmelden" next to the sender. A GET (link opened in the browser) shows the page.
 */
import { addOptOut, verifyUnsubscribe } from "@/lib/campaigns";
import { appUrl } from "@/lib/mail";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const email = verifyUnsubscribe(url.searchParams.get("e") ?? "", url.searchParams.get("t") ?? "");
  if (!email) return new Response("invalid", { status: 400 });
  addOptOut(email, "link");
  return new Response("ok");
}

export function GET(request: Request) {
  const url = new URL(request.url);
  return Response.redirect(`${appUrl()}/abmelden?${url.searchParams.toString()}`, 303);
}
