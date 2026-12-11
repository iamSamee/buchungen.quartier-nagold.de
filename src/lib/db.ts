/**
 * SQLite database (server only), using Node's built-in node:sqlite, so there is
 * no native dependency to compile. Location: $DATA_DIR/buchungen.db (default ./data).
 * The schema is created and seeded on first start.
 */
import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// turbopackIgnore: the folder is only read at runtime; it is not part of the build.
const DATA_DIR = process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS apartments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2563eb',
  max_guests INTEGER NOT NULL DEFAULT 2,
  min_nights INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY,
  apartment_id INTEGER REFERENCES apartments(id) ON DELETE CASCADE, -- NULL = Standardpreis für alle Quartiere
  label TEXT NOT NULL DEFAULT '',
  min_nights INTEGER NOT NULL DEFAULT 1,
  price_cents INTEGER NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('night','month')),
  per_person INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY,
  apartment_id INTEGER REFERENCES apartments(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  price_cents INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS extras (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('once','night','person','person_night','use')),
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY,
  apartment_id INTEGER NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('request','option','confirmed','declined','cancelled')),
  apartment_id INTEGER REFERENCES apartments(id) ON DELETE SET NULL,
  arrival TEXT NOT NULL,
  departure TEXT NOT NULL,
  guests INTEGER NOT NULL DEFAULT 1,
  salutation TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  inquiry_type TEXT NOT NULL DEFAULT '',
  price_override_cents INTEGER,
  total_cents INTEGER NOT NULL DEFAULT 0,
  deposit_cents INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'open' CHECK (payment_status IN ('open','partial','paid')),
  paid_cents INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  billing_address TEXT NOT NULL DEFAULT '',
  vat_id TEXT NOT NULL DEFAULT '',
  access_codes TEXT NOT NULL DEFAULT '',
  confirmation_sent_at TEXT,
  review_sent_at TEXT,
  cleaning_notified_at TEXT,
  cleaning_done_at TEXT,
  offer_sent_at TEXT,
  offer_json TEXT NOT NULL DEFAULT '',
  offer_response TEXT NOT NULL DEFAULT '',
  offer_responded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_dates ON bookings(arrival, departure);
CREATE INDEX IF NOT EXISTS bookings_status ON bookings(status);
CREATE TABLE IF NOT EXISTS booking_extras (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  extra_id INTEGER REFERENCES extras(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS booking_events (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  pages TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','paid','cancelled')),
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  service_start TEXT NOT NULL DEFAULT '',
  service_end TEXT NOT NULL DEFAULT '',
  recipient TEXT NOT NULL,
  recipient_email TEXT NOT NULL DEFAULT '',
  lines_json TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  paid_before_cents INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  issuer_json TEXT NOT NULL, -- snapshot of the sender data, so old invoices never change
  sent_at TEXT,
  sent_to TEXT NOT NULL DEFAULT '',
  paid_at TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS invoices_booking ON invoices(booking_id);
CREATE TABLE IF NOT EXISTS email_optouts (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','done','stopped')),
  cta_label TEXT NOT NULL DEFAULT '',
  cta_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS campaign_recipients (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  first_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  greeting TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  error TEXT NOT NULL DEFAULT '',
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS campaign_recipients_status ON campaign_recipients(campaign_id, status);
-- Former guests imported from the old guest list (for promotional emails).
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salutation TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

/** 10 well distinguishable calendar colours for Quartier 1-10. */
export const UNIT_COLORS = ["#2563eb", "#0d9488", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#0891b2", "#ca8a04", "#4f46e5", "#dc2626"];
export const UNIT_COUNT = 10;
const DEFAULT_RATES: [string, number, number, "night" | "month"][] = [
  ["Unter 3 Monaten", 1, 6200, "night"],
  ["Ab 3 Monaten", 90, 140000, "month"],
  ["Ab 6 Monaten", 180, 129000, "month"],
  ["Ab 9 Monaten", 270, 118000, "month"],
];
const SCHEMA_VERSION = 8;

/**
 * Starting data: the 10 units from the website, prices and extras as listed there.
 * Everything can be changed in the app afterwards.
 */
function seed(db: DatabaseSync) {
  // Quartier 1-10 share the standard prices (apartment_id NULL); each can get its own later.
  const apt = db.prepare("INSERT INTO apartments (name, color, max_guests, min_nights, sort) VALUES (?, ?, ?, ?, ?)");
  for (let i = 0; i < UNIT_COUNT; i++) apt.run(`Quartier ${i + 1}`, UNIT_COLORS[i], 2, 29, i + 1);
  const rate = db.prepare("INSERT INTO rates (apartment_id, label, min_nights, price_cents, unit, per_person) VALUES (NULL, ?, ?, ?, ?, 1)");
  for (const [label, min, cents, unit] of DEFAULT_RATES) rate.run(label, min, cents, unit);

  const extra = db.prepare("INSERT INTO extras (name, price_cents, unit, sort) VALUES (?, ?, ?, ?)");
  (
    [
      ["Reinigung Quartier inkl. Küche und Bad", 3500, "once"],
      ["Frische Bettwäsche und Handtücher", 1200, "once"],
      ["Reinigung inkl. Bettwäsche und Handtücher", 4000, "once"],
      ["Waschmaschine", 100, "use"],
      ["Trockner", 50, "use"],
    ] as const
  ).forEach(([name, cents, unit], i) => extra.run(name, cents, unit, i));

  db.prepare("INSERT INTO settings (key, value) VALUES ('default_deposit_cents', '15000')").run();
}

let instance: DatabaseSync | null = null;

export function db(): DatabaseSync {
  if (instance) return instance;
  mkdirSync(DATA_DIR, { recursive: true });
  const d = new DatabaseSync(path.join(DATA_DIR, "buchungen.db"));
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  d.exec(SCHEMA);
  const { n } = d.prepare("SELECT COUNT(*) AS n FROM apartments").get() as { n: number };
  const version = (d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (n === 0) transaction(d, () => seed(d));
  else if (version < 1) transaction(d, () => migrateToUnits(d));
  if (version < 8) addColumns(d);
  d.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  instance = d;
  return d;
}

/** Folder for the database and uploaded files (e.g. the guest folder PDF). */
export const dataDir = () => DATA_DIR;

/**
 * Columns added after the first release (missing ones are added, existing ones left alone).
 * v2: VAT ID, access codes, "confirmation sent". v3: "review request sent". v4: salutation, greeting.
 * v5: call-to-action button of promotional emails. v6: cleaning job sent / done.
 * v7: offers (sent, snapshot, guest's answer); user roles and page permissions.
 * v8: booking groups (one request for several Quartiere) and the number of Quartiere asked for.
 */
function addColumns(d: DatabaseSync) {
  const add: [string, string, string][] = [
    ["bookings", "vat_id", "TEXT NOT NULL DEFAULT ''"],
    ["bookings", "access_codes", "TEXT NOT NULL DEFAULT ''"],
    ["bookings", "confirmation_sent_at", "TEXT"],
    ["bookings", "review_sent_at", "TEXT"],
    ["bookings", "salutation", "TEXT NOT NULL DEFAULT ''"],
    ["campaign_recipients", "greeting", "TEXT NOT NULL DEFAULT ''"],
    ["campaigns", "cta_label", "TEXT NOT NULL DEFAULT ''"],
    ["campaigns", "cta_url", "TEXT NOT NULL DEFAULT ''"],
    ["bookings", "cleaning_notified_at", "TEXT"],
    ["bookings", "cleaning_done_at", "TEXT"],
    ["bookings", "offer_sent_at", "TEXT"],
    ["bookings", "offer_json", "TEXT NOT NULL DEFAULT ''"],
    ["bookings", "offer_response", "TEXT NOT NULL DEFAULT ''"],
    ["bookings", "offer_responded_at", "TEXT"],
    ["users", "role", "TEXT NOT NULL DEFAULT 'admin'"],
    ["users", "pages", "TEXT NOT NULL DEFAULT ''"],
    ["bookings", "group_id", "INTEGER"],
    ["bookings", "rooms", "INTEGER NOT NULL DEFAULT 1"],
  ];
  for (const [table, name, def] of add) {
    const have = (d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === name);
    if (!have) d.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  }
}

/**
 * v1: from two apartment types to the individual units Quartier 1-10.
 * - bookings get a billing address column
 * - rates.apartment_id may be NULL (= standard price for all units)
 * - the old per-type prices become the standard prices; identical copies are removed
 * - the two seeded types are renamed to Quartier 1 / 2, missing units up to 10 are added
 */
function migrateToUnits(d: DatabaseSync) {
  const cols = (table: string) => (d.prepare(`PRAGMA table_info(${table})`).all() as { name: string; notnull: number }[]);
  if (!cols("bookings").some((c) => c.name === "billing_address")) {
    d.exec("ALTER TABLE bookings ADD COLUMN billing_address TEXT NOT NULL DEFAULT ''");
  }
  if (cols("rates").find((c) => c.name === "apartment_id")?.notnull) {
    d.exec(`
      CREATE TABLE rates_new (
        id INTEGER PRIMARY KEY,
        apartment_id INTEGER REFERENCES apartments(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT '',
        min_nights INTEGER NOT NULL DEFAULT 1,
        price_cents INTEGER NOT NULL,
        unit TEXT NOT NULL CHECK (unit IN ('night','month')),
        per_person INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO rates_new SELECT id, apartment_id, label, min_nights, price_cents, unit, per_person FROM rates;
      DROP TABLE rates;
      ALTER TABLE rates_new RENAME TO rates;
    `);
  }

  type R = { apartment_id: number | null; label: string; min_nights: number; price_cents: number; unit: string; per_person: number };
  const key = (rs: R[]) => rs.map((r) => [r.label, r.min_nights, r.price_cents, r.unit, r.per_person].join("|")).sort().join(";");
  const apartments = d.prepare("SELECT id, name, notes, min_nights, max_guests FROM apartments ORDER BY sort, id").all() as
    { id: number; name: string; notes: string; min_nights: number; max_guests: number }[];
  const ratesOf = (id: number) => d.prepare("SELECT * FROM rates WHERE apartment_id = ?").all(id) as R[];

  if (!d.prepare("SELECT 1 FROM rates WHERE apartment_id IS NULL").get()) {
    const source = apartments.find((a) => ratesOf(a.id).length > 0);
    const ins = d.prepare("INSERT INTO rates (apartment_id, label, min_nights, price_cents, unit, per_person) VALUES (NULL, ?, ?, ?, ?, ?)");
    if (source) for (const r of ratesOf(source.id)) ins.run(r.label, r.min_nights, r.price_cents, r.unit, r.per_person);
    else for (const [label, min, cents, unit] of DEFAULT_RATES) ins.run(label, min, cents, unit, 1);
    const standard = key(d.prepare("SELECT * FROM rates WHERE apartment_id IS NULL").all() as R[]);
    for (const a of apartments) if (key(ratesOf(a.id)) === standard) d.prepare("DELETE FROM rates WHERE apartment_id = ?").run(a.id);
  }

  const names = new Set(apartments.map((a) => a.name));
  const rename = (from: string, to: string, note: string) => {
    const a = apartments.find((x) => x.name === from);
    if (!a || names.has(to)) return;
    d.prepare("UPDATE apartments SET name = ?, notes = CASE WHEN notes = '' THEN ? ELSE notes END WHERE id = ?").run(to, note, a.id);
    names.delete(from);
    names.add(to);
  };
  rename("Quartier", "Quartier 1", "");
  rename("Quartier mit Doppelbett", "Quartier 2", "Doppelbett");

  const template = apartments[0];
  const ins = d.prepare("INSERT INTO apartments (name, color, max_guests, min_nights, sort) VALUES (?, ?, ?, ?, ?)");
  let count = apartments.length;
  for (let i = 1; i <= UNIT_COUNT && count < UNIT_COUNT; i++) {
    if (names.has(`Quartier ${i}`)) continue;
    ins.run(`Quartier ${i}`, UNIT_COLORS[i - 1], template?.max_guests ?? 2, template?.min_nights ?? 29, i);
    count++;
  }
  // Sort the units by their number.
  for (let i = 1; i <= UNIT_COUNT; i++) d.prepare("UPDATE apartments SET sort = ? WHERE name = ?").run(i, `Quartier ${i}`);
}

let depth = 0;
/** Runs fn in a transaction; nested calls become savepoints inside the outer one. */
export function transaction<T>(d: DatabaseSync, fn: () => T): T {
  const sp = `sp${depth}`;
  d.exec(depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${sp}`);
  depth++;
  try {
    const result = fn();
    depth--;
    d.exec(depth === 0 ? "COMMIT" : `RELEASE ${sp}`);
    return result;
  } catch (err) {
    depth--;
    d.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw err;
  }
}
