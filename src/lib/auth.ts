/**
 * Password login (server only). ADMIN_PASSWORD comes from .env.local. After login
 * there is a signed, httpOnly session cookie (14 days). Changing the password
 * ends all sessions.
 */
import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const SESSION_COOKIE = "qnb_session";
const MAX_AGE_S = 14 * 24 * 60 * 60;

const sha256 = (v: string) => createHash("sha256").update(v).digest();
export const authConfigured = () => (process.env.ADMIN_PASSWORD ?? "").length >= 10;

function key(): Buffer | null {
  if (!authConfigured()) return null;
  return sha256(`qnb-session:${process.env.SESSION_SECRET || ""}:${process.env.ADMIN_PASSWORD}`);
}

export function passwordMatches(input: string): boolean {
  if (!authConfigured()) return false;
  return timingSafeEqual(sha256(input), sha256(process.env.ADMIN_PASSWORD!));
}

const sign = (payload: string) => {
  const k = key();
  return k ? createHmac("sha256", k).update(payload).digest("base64url") : null;
};

function verify(value: string | undefined): boolean {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  const expected = sign(exp ?? "");
  if (!exp || !sig || !expected || sig.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) && Number(exp) > Date.now();
}

export async function isAuthenticated(): Promise<boolean> {
  return verify((await cookies()).get(SESSION_COOKIE)?.value);
}

/** Use at the top of every page and server action. */
export async function requireAuth(): Promise<void> {
  if (!(await isAuthenticated())) redirect("/login");
}

export async function startSession() {
  const exp = String(Date.now() + MAX_AGE_S * 1000);
  (await cookies()).set(SESSION_COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

// At most 5 failed logins per IP in 15 minutes.
const failures = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;
export function loginBlocked(ip: string) {
  const recent = (failures.get(ip) ?? []).filter((t) => t > Date.now() - WINDOW_MS);
  failures.set(ip, recent);
  return recent.length >= 5;
}
export const recordLoginFailure = (ip: string) => failures.set(ip, [...(failures.get(ip) ?? []), Date.now()]);
