/**
 * Optimistic check only: without a session cookie, send visitors to /login.
 * The real check (signature + expiry) happens in every page and server action.
 */
import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (!request.cookies.has("qnb_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|passwort-|abmelden|erledigt|angebot|api/|_next/|favicon.ico|icon.png|apple-icon.png|logo.png|logo-klein.png).*)"],
};
