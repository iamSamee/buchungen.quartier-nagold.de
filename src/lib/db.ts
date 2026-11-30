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
  apartment_id INTEGER NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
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
`;

/**
 * Starting data taken from the website (two apartments, prices and extras as
 * listed there). Everything can be changed in the app afterwards.
 */
function seed(db: DatabaseSync) {
  const apt = db.prepare("INSERT INTO apartments (name, color, max_guests, min_nights, sort) VALUES (?, ?, ?, ?, ?)");
  const rate = db.prepare("INSERT INTO rates (apartment_id, label, min_nights, price_cents, unit, per_person) VALUES (?, ?, ?, ?, ?, ?)");
  const apartments: [string, string][] = [
    ["Quartier", "#2563eb"],
    ["Quartier mit Doppelbett", "#0d9488"],
  ];
  apartments.forEach(([name, color], i) => {
    const id = Number(apt.run(name, color, 2, 29, i).lastInsertRowid);
    rate.run(id, "Unter 3 Monaten", 1, 6200, "night", 1);
    rate.run(id, "Ab 3 Monaten", 90, 140000, "month", 1);
    rate.run(id, "Ab 6 Monaten", 180, 129000, "month", 1);
    rate.run(id, "Ab 9 Monaten", 270, 118000, "month", 1);
  });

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
  if (n === 0) transaction(d, () => seed(d));
  instance = d;
  return d;
}

export function transaction<T>(d: DatabaseSync, fn: () => T): T {
  d.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    d.exec("COMMIT");
    return result;
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  }
}
