/**
 * Login with email + password (server only).
 *
 * - Passwords: scrypt with a random salt. Same format as scripts/user.mjs.
 * - Sessions: random token in an httpOnly cookie; only its SHA-256 is stored, so a
 *   leaked database does not give access. Logout or a password change ends sessions.
 * - Password reset: single-use token, valid for 1 hour, sent by email.
 */
import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "./db";

export const SESSION_COOKIE = "qnb_session";
const SESSION_DAYS = 14;
const RESET_MINUTES = 60;
export const MIN_PASSWORD = 10;

export type User = { id: number; email: string; name: string };

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

// --- Passwords --------------------------------------------------------------------
const SCRYPT = { N: 16384, r: 8, p: 1 };
const derive = (password: string, salt: Buffer, opts: typeof SCRYPT) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 64, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, N, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), { N: Number(N), r: Number(r), p: Number(p) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Used when the email is unknown, so the response time does not reveal which emails exist.
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");

// --- Users ------------------------------------------------------------------------
type UserRow = { id: number; email: string; name: string; password_hash: string };
const findByEmail = (email: string) =>
  db().prepare("SELECT id, email, name, password_hash FROM users WHERE email = ?").get(email.trim().toLowerCase()) as UserRow | undefined;

export const listUsers = () => db().prepare("SELECT id, email, name, created_at FROM users ORDER BY email").all() as (User & { created_at: string })[];

/** Returns the user if email and password match. */
export async function checkCredentials(email: string, password: string): Promise<User | null> {
  const row = findByEmail(email);
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  return row && ok ? { id: row.id, email: row.email, name: row.name } : null;
}

export async function changePassword(userId: number, current: string, next: string): Promise<"ok" | "wrong"> {
  const row = db().prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as { password_hash: string } | undefined;
  if (!row || !(await verifyPassword(current, row.password_hash))) return "wrong";
  await setPassword(userId, next);
  return "ok";
}

async function setPassword(userId: number, password: string) {
  db().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(password), userId);
  db().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  db().prepare("DELETE FROM password_resets WHERE user_id = ?").run(userId);
}

// --- Sessions -----------------------------------------------------------------------
export async function startSession(userId: number) {
  const t = token();
  const expires = inMinutes(SESSION_DAYS * 24 * 60);
  db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());
  db().prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha256(t), userId, expires);
  (await cookies()).set(SESSION_COOKIE, t, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function endSession() {
  const jar = await cookies();
  const t = jar.get(SESSION_COOKIE)?.value;
  if (t) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(t));
  jar.delete(SESSION_COOKIE);
}

/** The logged-in user, or null. Cached per request. */
export const currentUser = cache(async (): Promise<User | null> => {
  const t = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!t) return null;
  const row = db()
    .prepare("SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?")
    .get(sha256(t), new Date().toISOString()) as User | undefined;
  return row ? { id: row.id, email: row.email, name: row.name } : null;
});

export const isAuthenticated = async () => (await currentUser()) !== null;

/** Use at the top of every page and server action. */
export async function requireAuth(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

// --- Password reset -----------------------------------------------------------------
/** Creates a reset token for the email, or null if there is no such user. */
export function createResetToken(email: string): { token: string; user: User } | null {
  const row = findByEmail(email);
  if (!row) return null;
  const t = token();
  db().prepare("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?").run(row.id, new Date().toISOString());
  db().prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha256(t), row.id, inMinutes(RESET_MINUTES));
  return { token: t, user: { id: row.id, email: row.email, name: row.name } };
}

export function resetTokenValid(t: string): boolean {
  return !!db().prepare("SELECT 1 FROM password_resets WHERE token_hash = ? AND expires_at > ?").get(sha256(t), new Date().toISOString());
}

/** Sets the new password if the token is valid. Single use; ends all sessions. */
export async function resetPassword(t: string, password: string): Promise<boolean> {
  const row = db()
    .prepare("SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?")
    .get(sha256(t), new Date().toISOString()) as { user_id: number } | undefined;
  if (!row) return false;
  await setPassword(row.user_id, password);
  return true;
}

// --- Rate limiting (in memory) -------------------------------------------------------
const hits = new Map<string, number[]>();
const recentHits = (key: string, windowMin: number) => (hits.get(key) ?? []).filter((t) => t > Date.now() - windowMin * 60_000);
/** True if `key` already reached `max` recorded events in the last `windowMin` minutes. */
export const isBlocked = (key: string, max: number, windowMin: number) => recentHits(key, windowMin).length >= max;
export const recordHit = (key: string) => hits.set(key, [...recentHits(key, 24 * 60), Date.now()]);
