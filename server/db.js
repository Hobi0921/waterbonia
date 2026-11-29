// Database connection and schema. Money is stored as integer centavos, timestamps as UTC ISO strings,
// and delivery dates as local YYYY-MM-DD strings.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('customer','dispatcher','driver','manager')),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS driver_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  vehicle TEXT NOT NULL,
  capacity_gallons INTEGER NOT NULL CHECK (capacity_gallons > 0)
);
-- the days a driver is on duty every week (Monday = 0 ... Sunday = 6), repeating for ever
CREATE TABLE IF NOT EXISTS driver_weekdays (
  driver_id INTEGER NOT NULL REFERENCES users(id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  PRIMARY KEY (driver_id, weekday)
);
-- one-date changes: an extra day on duty (driver_shifts), or a day off in a driver's week (driver_days_off)
CREATE TABLE IF NOT EXISTS driver_shifts (
  driver_id INTEGER NOT NULL REFERENCES users(id),
  shift_date TEXT NOT NULL,
  PRIMARY KEY (driver_id, shift_date)
);
CREATE TABLE IF NOT EXISTS driver_days_off (
  driver_id INTEGER NOT NULL REFERENCES users(id),
  off_date TEXT NOT NULL,
  PRIMARY KEY (driver_id, off_date)
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  user_id INTEGER UNIQUE REFERENCES users(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  label TEXT NOT NULL,
  house_no TEXT NOT NULL,
  street TEXT NOT NULL,
  zone TEXT NOT NULL,
  house_street TEXT NOT NULL,
  barangay TEXT NOT NULL,
  city TEXT NOT NULL,
  landmark TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  lat REAL,
  lng REAL,
  status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified','verified','needs_review')),
  verified_by INTEGER REFERENCES users(id),
  verified_at TEXT,
  verified_how TEXT CHECK (verified_how IN ('call','site','driver')),
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_addresses_customer ON addresses(customer_id);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('container','refill','equipment','consumable')),
  unit TEXT NOT NULL,
  low_at INTEGER NOT NULL DEFAULT 0,
  refillable INTEGER NOT NULL DEFAULT 0,
  orderable INTEGER NOT NULL DEFAULT 0,
  track_stock INTEGER NOT NULL DEFAULT 1,
  price_cents INTEGER,
  container_price_cents INTEGER
);

-- One row per physical movement. A NULL bucket is outside the system (supplier, used up).
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id),
  from_bucket TEXT CHECK (from_bucket IN ('full','empty','truck_full','truck_empty','customer','write_off')),
  to_bucket TEXT CHECK (to_bucket IN ('full','empty','truck_full','truck_empty','customer','write_off')),
  qty INTEGER NOT NULL CHECK (qty > 0),
  reason TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id),
  run_id INTEGER REFERENCES runs(id),
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  CHECK (from_bucket IS NOT NULL OR to_bucket IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_movements_item ON stock_movements(item_id, created_at);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  driver_id INTEGER NOT NULL REFERENCES users(id),
  run_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','out','closed','cancelled')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  departed_at TEXT,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_date ON runs(run_date, status);
CREATE INDEX IF NOT EXISTS idx_runs_driver ON runs(driver_id, run_date);

CREATE TABLE IF NOT EXISTS run_loads (
  run_id INTEGER NOT NULL REFERENCES runs(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  loaded INTEGER NOT NULL DEFAULT 0,
  expected_full INTEGER,
  expected_empty INTEGER,
  counted_full INTEGER,
  counted_empty INTEGER,
  PRIMARY KEY (run_id, item_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  address_id INTEGER NOT NULL REFERENCES addresses(id),
  address_snapshot TEXT,
  delivery_date TEXT NOT NULL,
  time_window TEXT NOT NULL CHECK (time_window IN ('morning','afternoon')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','assigned','out_for_delivery','delivered','failed','cancelled')),
  notes TEXT,
  source TEXT NOT NULL CHECK (source IN ('customer','dispatcher')),
  placed_by INTEGER NOT NULL REFERENCES users(id),
  idem_key TEXT,
  total_cents INTEGER NOT NULL,
  run_id INTEGER REFERENCES runs(id),
  stop_seq INTEGER,
  delivered_at TEXT,
  was_late INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, delivery_date);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(delivery_date);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_run ON orders(run_id, stop_seq);
CREATE INDEX IF NOT EXISTS idx_orders_address ON orders(address_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idem ON orders(placed_by, idem_key) WHERE idem_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  new_containers INTEGER NOT NULL DEFAULT 0 CHECK (new_containers >= 0),
  unit_price_cents INTEGER NOT NULL,
  container_price_cents INTEGER NOT NULL DEFAULT 0,
  delivered_qty INTEGER,
  empties_collected INTEGER,
  PRIMARY KEY (order_id, item_id),
  CHECK (new_containers <= qty)
);
CREATE INDEX IF NOT EXISTS idx_order_items_item ON order_items(item_id);

CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  status TEXT NOT NULL,
  note TEXT,
  actor_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_order ON order_events(order_id, id);
CREATE INDEX IF NOT EXISTS idx_events_status ON order_events(status, created_at);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  method TEXT NOT NULL CHECK (method IN ('cash','gcash')),
  reference TEXT,
  received_by INTEGER REFERENCES users(id),
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(received_at);

CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('wrong_address','cannot_find','wrong_gallon_type','short_delivery','damaged_container','customer_unavailable','customer_refused','vehicle_problem','inventory_variance','other')),
  order_id INTEGER REFERENCES orders(id),
  run_id INTEGER REFERENCES runs(id),
  address_id INTEGER REFERENCES addresses(id),
  driver_id INTEGER REFERENCES users(id),
  notes TEXT,
  reported_by INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolution TEXT,
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_issues_status ON issues(status, created_at);
CREATE INDEX IF NOT EXISTS idx_issues_address ON issues(address_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_issues_order_type ON issues(order_id, type) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  // databases made before this column existed
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'must_change_password')) {
    db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
  }
  // The station no longer has a separate dispatcher: one admin does that work. Old dispatcher logins are switched off.
  const old = db.prepare("SELECT id FROM users WHERE role = 'dispatcher' AND active = 1").all();
  for (const u of old) {
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  }
  return db;
}

// Every state change runs in one transaction, so a failed check leaves no half-written order or stock row.
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const DEFAULT_SETTINGS = {
  station_name: 'AQUA GAB Water Refilling Station',
  station_address: '#28 Pasacola St., Brgy. Nagkaisang Nayon, Novaliches, Quezon City',
  // beside #33 Pasacola Road, the closest house number on the map. Move it to the real gate in Settings.
  station_lat: '14.718664',
  station_lng: '121.032679',
  station_phone: '0968 621 9684',
  station_phone_2: '0993 800 4511',
  batch_min_gallons: '12',
  dispatch_cutoff_minutes: '120',
};

export const getSettings = (db) => {
  const saved = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  return { ...DEFAULT_SETTINGS, ...saved };
};
