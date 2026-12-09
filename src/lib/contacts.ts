/**
 * Former guests imported from the old guest list (server only), so they can get
 * promotional emails too. Import: a CSV file (Excel: "Speichern unter" → CSV).
 *
 * - Columns are recognised by their header (Anrede, Vorname, Name/Nachname,
 *   E-Mail, Mobil/Telefon, Firma, Anschrift or Straße/PLZ/Ort), in any order.
 *   Cells with just "x" or "-" count as empty; "Frau Mojca" as first name gives
 *   salutation Frau and first name Mojca.
 * - Separator ; , or tab; UTF-8 or Windows-1252 (what German Excel writes).
 * - One entry per email address: importing again updates the entry and only
 *   overwrites fields that are filled in the file.
 */
import "server-only";
import { db, transaction } from "./db";
import { normalizeSalutation, type Salutation } from "./types";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));

export type Contact = {
  id: number;
  email: string;
  salutation: Salutation;
  firstName: string;
  lastName: string;
  company: string;
  mobile: string;
  address: string;
};

const toContact = (r: Row): Contact => ({
  id: Number(r.id), email: s(r.email), salutation: normalizeSalutation(r.salutation), firstName: s(r.first_name),
  lastName: s(r.last_name), company: s(r.company), mobile: s(r.mobile), address: s(r.address),
});

export const listContacts = () => (db().prepare("SELECT * FROM contacts ORDER BY last_name, first_name, email").all() as Row[]).map(toContact);
export const countContacts = () => Number((db().prepare("SELECT COUNT(*) AS c FROM contacts").get() as Row).c);
export const deleteContact = (id: number) => db().prepare("DELETE FROM contacts WHERE id = ?").run(id);
export const deleteAllContacts = () => db().prepare("DELETE FROM contacts").run();

// --- CSV ------------------------------------------------------------------------------------
/** UTF-8 if valid, otherwise Windows-1252 (Excel on German Windows). */
export function decodeText(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.replace(/^﻿/, "");
}

/** RFC 4180-style parser (quoted fields, "" escapes, line breaks inside quotes). */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [";", ",", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  const sep = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

type Field = "salutation" | "firstName" | "lastName" | "fullName" | "email" | "mobile" | "company" | "address" | "street" | "zip" | "city";

const HEADERS: Record<string, Field> = {
  anrede: "salutation", salutation: "salutation",
  vorname: "firstName", firstname: "firstName",
  nachname: "lastName", familienname: "lastName", lastname: "lastName", surname: "lastName",
  name: "fullName", fullname: "fullName", gast: "fullName", kunde: "fullName",
  email: "email", emailadresse: "email", mail: "email", mailadresse: "email",
  mobil: "mobile", mobile: "mobile", mobilnummer: "mobile", mobiltelefon: "mobile", handy: "mobile", handynummer: "mobile", telefon: "mobile", telefonnummer: "mobile", tel: "mobile", phone: "mobile",
  firma: "company", unternehmen: "company", company: "company", organisation: "company",
  anschrift: "address", adresse: "address", address: "address",
  strasse: "street", strassehausnummer: "street", street: "street",
  plz: "zip", postleitzahl: "zip", zip: "zip",
  ort: "city", stadt: "city", city: "city", wohnort: "city",
};
const headerKey = (h: string) =>
  h.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z]/g, "");

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(e);

export type ImportResult = { added: number; updated: number; skipped: number; error?: string };

export function importContactsCsv(bytes: Buffer): ImportResult {
  const rows = parseCsv(decodeText(bytes));
  if (rows.length < 2) return { added: 0, updated: 0, skipped: 0, error: "Die Datei enthält keine Daten (erste Zeile = Spaltenüberschriften)." };
  const columns = rows[0].map((h) => HEADERS[headerKey(h)]);
  if (!columns.includes("email")) return { added: 0, updated: 0, skipped: 0, error: "Keine Spalte „E-Mail“ gefunden. Bitte die Spaltenüberschriften prüfen." };
  // "Name" is the last name when there is a separate first name column, otherwise the full name.
  const hasFirst = columns.includes("firstName");

  const d = db();
  const now = new Date().toISOString();
  const find = d.prepare("SELECT id FROM contacts WHERE email = ?");
  const upsert = d.prepare(
    `INSERT INTO contacts (email, salutation, first_name, last_name, company, mobile, address, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       salutation = CASE WHEN excluded.salutation != '' THEN excluded.salutation ELSE salutation END,
       first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE first_name END,
       last_name = CASE WHEN excluded.last_name != '' THEN excluded.last_name ELSE last_name END,
       company = CASE WHEN excluded.company != '' THEN excluded.company ELSE company END,
       mobile = CASE WHEN excluded.mobile != '' THEN excluded.mobile ELSE mobile END,
       address = CASE WHEN excluded.address != '' THEN excluded.address ELSE address END,
       updated_at = excluded.updated_at`,
  );

  const result: ImportResult = { added: 0, updated: 0, skipped: 0 };
  transaction(d, () => {
    for (const cells of rows.slice(1)) {
      const v: Partial<Record<Field, string>> = {};
      columns.forEach((f, i) => {
        const val = (cells[i] ?? "").trim();
        // "x", "-" or "/" mark an empty cell in hand-kept lists.
        if (f && val && !/^(x|-|–|\/)$/i.test(val) && !v[f]) v[f] = val;
      });
      const email = (v.email ?? "").toLowerCase().replace(/^mailto:/, "");
      if (!validEmail(email)) { result.skipped++; continue; }
      // "Frau Mojca" / "Herr" in the first name column: take the salutation from there.
      let first = v.firstName ?? "";
      const lead = /^(Herr|Herrn|Frau|Hr\.|Fr\.)(\s+|$)/i.exec(first);
      if (lead) {
        v.salutation ||= lead[1];
        first = first.slice(lead[0].length).trim();
      }
      let last = v.lastName ?? "";
      if (v.fullName) {
        if (hasFirst || last) last ||= v.fullName;
        else {
          const parts = v.fullName.split(/\s+/);
          last = parts.pop() ?? "";
          first = parts.join(" ");
        }
      }
      const cityLine = [v.zip, v.city].filter(Boolean).join(" ");
      const address = v.address || [v.street, cityLine].filter(Boolean).join("\n");
      const existed = !!find.get(email);
      upsert.run(email, normalizeSalutation(v.salutation), first.slice(0, 80), last.slice(0, 80), (v.company ?? "").slice(0, 120),
        (v.mobile ?? "").slice(0, 60), address.slice(0, 300), now, now);
      if (existed) result.updated++;
      else result.added++;
    }
  });
  return result;
}
