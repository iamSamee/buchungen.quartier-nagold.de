#!/usr/bin/env node
/**
 * Manage logins for the booking app from the command line.
 *
 *   node scripts/user.mjs list
 *   node scripts/user.mjs add <email> [Name]      creates the user, prints a password
 *   node scripts/user.mjs password <email>        sets a new random password, ends sessions
 *   node scripts/user.mjs remove <email>
 *
 * On the server use the wrapper:  sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh …
 * Database: $DATA_DIR/buchungen.db (default ./data). Password hashes use the same
 * format as src/lib/auth.ts.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes, scryptSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "buchungen.db"));
db.exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);`);

const N = 16384, r = 8, p = 1;
function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize("NFKC"), salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

// 16 characters without look-alikes (0/O, 1/l/I), grouped in fours: easy to read out.
function generatePassword() {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const chars = [];
  while (chars.length < 16) {
    const b = randomBytes(1)[0];
    if (b < 256 - (256 % alphabet.length)) chars.push(alphabet[b % alphabet.length]); // no modulo bias
  }
  return chars.join("").replace(/(.{4})(?!$)/g, "$1-");
}

const [cmd, emailArg, ...rest] = process.argv.slice(2);
const email = (emailArg ?? "").trim().toLowerCase();
const fail = (msg) => {
  console.error(`Fehler: ${msg}`);
  process.exit(1);
};
const needEmail = () => {
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) fail("Bitte eine gültige E-Mail-Adresse angeben.");
};
const find = () => db.prepare("SELECT id, email, name FROM users WHERE email = ?").get(email);
const showPassword = (pw) => {
  console.log(`\n  E-Mail:   ${email}\n  Passwort: ${pw}\n`);
  console.log("Das Passwort wird nur jetzt angezeigt. Ändern: in der App unter Einstellungen oder über „Passwort vergessen“.");
};

switch (cmd) {
  case "list": {
    const users = db.prepare("SELECT email, name, created_at FROM users ORDER BY email").all();
    if (!users.length) console.log("Noch keine Benutzer. Anlegen mit: add <email> [Name]");
    for (const u of users) console.log(`${u.email}${u.name ? `  (${u.name})` : ""}  · angelegt ${u.created_at.slice(0, 10)}`);
    break;
  }
  case "add": {
    needEmail();
    if (find()) fail(`${email} existiert bereits. Neues Passwort: password ${email}`);
    const pw = generatePassword();
    db.prepare("INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)").run(email, rest.join(" ").trim(), hashPassword(pw), new Date().toISOString());
    console.log("Benutzer angelegt.");
    showPassword(pw);
    break;
  }
  case "password": {
    needEmail();
    const user = find() ?? fail(`${email} gibt es nicht.`);
    const pw = generatePassword();
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(pw), user.id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    db.prepare("DELETE FROM password_resets WHERE user_id = ?").run(user.id);
    console.log("Neues Passwort gesetzt, alle Sitzungen beendet.");
    showPassword(pw);
    break;
  }
  case "remove": {
    needEmail();
    const user = find() ?? fail(`${email} gibt es nicht.`);
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM users").get();
    if (n <= 1) fail("Das ist der letzte Benutzer – zuerst einen anderen anlegen.");
    db.prepare("DELETE FROM users WHERE id = ?").run(user.id);
    console.log(`${email} gelöscht und abgemeldet.`);
    break;
  }
  default:
    console.log(`Benutzer verwalten:
  list                      alle Benutzer anzeigen
  add <email> [Name]        Benutzer anlegen (Passwort wird erzeugt)
  password <email>          neues Passwort erzeugen, alle Sitzungen beenden
  remove <email>            Benutzer löschen`);
    if (cmd && cmd !== "help") process.exit(1);
}
