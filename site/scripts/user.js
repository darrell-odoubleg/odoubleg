// Add a website editor or reset a password (backup for "Sign in with Microsoft"):
//   node scripts/user.js <email> "<name>"            asks for the password
// Run it in a terminal; the password is never on the command line.
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const Database = require('better-sqlite3');
const [email, name] = process.argv.slice(2);
if (!email || !name) { console.error('Usage: node scripts/user.js <email> "<name>"'); process.exit(1); }
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl.stdoutMuted = true;
rl._writeToOutput = function (s) { if (!rl.stdoutMuted || /Password/.test(s)) rl.output.write(s); };
rl.question('Password (12+ characters): ', (pw) => {
  rl.close(); process.stdout.write('\n');
  if (String(pw).length < 12) { console.error('Too short'); process.exit(1); }
  const salt = crypto.randomBytes(16);
  const hash = `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
  const db = new Database(path.join(__dirname, '..', 'db', 'site.db'));
  db.prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash').run(email.trim(), name.trim(), hash, Date.now());
  console.log(`Saved ${email}`);
});
