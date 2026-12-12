// Add or reset a staff login for /staff:
//   node scripts/staff.js <email> <name> [password]
// Without a password, one is made up and printed.
//   node scripts/staff.js --copy-from-requests <email>
// copies that person's login (same password) from requests.odoubleg.com.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const crypto = require('crypto');
const db = require('../server/db');
const { hashPassword } = require('../server/auth');

const args = process.argv.slice(2);
if (args[0] === '--copy-from-requests') {
  const Database = require('better-sqlite3');
  const src = new Database('/var/www/requests-odoubleg/db/requests.db', { readonly: true });
  const u = src.prepare('SELECT email, name, password_hash FROM users WHERE email = ? COLLATE NOCASE').get(args[1] || '');
  if (!u) { console.error('No such login in requests.odoubleg.com'); process.exit(1); }
  db.prepare(`INSERT INTO staff (email, name, password_hash) VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash`).run(u.email, u.name, u.password_hash);
  console.log(`Staff login ${u.email} copied (same password as the labor request inbox).`);
  process.exit(0);
}
const [email, name, given] = args;
if (!email || !name) { console.error('Usage: node scripts/staff.js <email> <name> [password]'); process.exit(1); }
const pw = given || crypto.randomBytes(9).toString('base64url');
db.prepare(`INSERT INTO staff (email, name, password_hash) VALUES (?, ?, ?)
  ON CONFLICT(email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash`).run(email, name, hashPassword(pw));
console.log(`Staff login ${email} saved.${given ? '' : ` Password: ${pw}`}`);
