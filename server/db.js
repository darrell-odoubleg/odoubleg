const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const file = process.env.DB_PATH || path.join(__dirname, '..', 'db', 'requests.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'New',
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  event_name TEXT NOT NULL,
  venue TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  city_state TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  onsite_contact TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS request_crew (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  position TEXT NOT NULL,
  qty INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  call_time TEXT NOT NULL DEFAULT '',
  hours REAL,
  details TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_crew_request ON request_crew(request_id);
`);

// Added 2026-12-11: the Lasso event made from a booked request.
const columns = db.prepare('PRAGMA table_info(requests)').all().map((c) => c.name);
// Added 2026-12-11: requests sent from the client portal. portal_venue_id is left over
// from a first try against the FRA portal and is unused; the O Double G client portal
// (client.odoubleg.com, 2026-12-12) uses portal_client_id / portal_client_name.
for (const [col, type] of [['lasso_event_id', 'INTEGER'], ['lasso_code', 'TEXT'], ['lasso_created_at', 'TEXT'], ['lasso_created_by', 'TEXT'],
  ['source', "TEXT NOT NULL DEFAULT 'web'"], ['portal_email', 'TEXT'], ['portal_venue_id', 'INTEGER'],
  ['portal_client_id', 'INTEGER'], ['portal_client_name', 'TEXT'], ['booked_email_at', 'TEXT'], ['booked_email_by', 'TEXT']]) {
  if (!columns.includes(col)) db.exec(`ALTER TABLE requests ADD COLUMN ${col} ${type}`);
}

// Added 2026-12-12: changes clients make to booked requests from the client portal.
// status: pending (needs staff) / applied (put into Lasso) / handled (dealt with by hand).
db.exec(`
CREATE TABLE IF NOT EXISTS request_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  by_email TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  done_at TEXT,
  done_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_changes_request ON request_changes(request_id);
`);

module.exports = db;
