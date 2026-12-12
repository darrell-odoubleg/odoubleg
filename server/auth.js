// Client and staff sign-in, set-password links, and a SQLite session store so a
// restart doesn't sign everyone out. Passwords are scrypt hashes.
const crypto = require('crypto');
const session = require('express-session');
const db = require('./db');

const MAX_FAILS = 6;
const WINDOW_MS = 15 * 60 * 1000;
const fails = new Map();
setInterval(() => {
  const cutoff = Date.now() - WINDOW_MS;
  for (const [k, v] of fails) if (v.first < cutoff) fails.delete(k);
}, WINDOW_MS).unref();

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const DUMMY = hashPassword(crypto.randomBytes(8).toString('hex'));

function passwordProblem(pw) {
  const s = String(pw || '');
  if (s.length < 10) return 'Use at least 10 characters.';
  if (s.length > 200) return 'That password is too long.';
  if (!/[A-Za-z]/.test(s) || !/[^A-Za-z]/.test(s)) return 'Use letters and at least one number or symbol.';
  return null;
}

function tooMany(key) {
  const e = fails.get(key);
  return e && Date.now() - e.first < WINDOW_MS && e.count >= MAX_FAILS;
}
function noteFail(key) {
  const e = fails.get(key);
  if (!e || Date.now() - e.first >= WINDOW_MS) fails.set(key, { first: Date.now(), count: 1 });
  else e.count += 1;
}

// kind: 'client' (users table) or 'staff'.
function loginHandler(kind) {
  return (req, res) => {
    const key = `${kind}:${req.ip}`;
    if (tooMany(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    const email = String((req.body || {}).email || '').trim();
    const password = (req.body || {}).password;
    const row = kind === 'staff'
      ? db.prepare('SELECT * FROM staff WHERE email = ?').get(email)
      : db.prepare(`SELECT u.*, c.name AS client_name FROM users u JOIN clients c ON c.id = u.client_id
          WHERE u.email = ?`).get(email);
    const ok = checkPassword(password, (row && row.password_hash) || DUMMY) && !!row && (kind === 'staff' || row.active === 1);
    if (!ok) {
      noteFail(key);
      return res.status(401).json({ error: 'Wrong email or password.' });
    }
    fails.delete(key);
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: 'Could not sign in. Please try again.' });
      if (kind === 'staff') req.session.staffId = row.id;
      else {
        req.session.userId = row.id;
        db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(row.id);
      }
      res.json({ ok: true, name: row.name });
    });
  };
}

function logout(req, res) {
  req.session.destroy(() => { res.clearCookie('ogclient.sid'); res.json({ ok: true }); });
}

// Loads the signed-in client login onto req.user, or turns the request away.
function requireClient(req, res, next) {
  const id = req.session && req.session.userId;
  const user = id && db.prepare(`SELECT u.id, u.email, u.name, u.phone, u.client_id, c.name AS client_name, c.lasso_client_id
    FROM users u JOIN clients c ON c.id = u.client_id WHERE u.id = ? AND u.active = 1`).get(id);
  if (user) { req.user = user; return next(); }
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  return res.redirect('/login');
}
function requireStaff(req, res, next) {
  const id = req.session && req.session.staffId;
  const staff = id && db.prepare('SELECT id, email, name FROM staff WHERE id = ?').get(id);
  if (staff) { req.staff = staff; return next(); }
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Not signed in' });
  return res.redirect('/staff/login');
}

// Set-password links ----------------------------------------------------------
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const LINK_DAYS = { welcome: 14, reset: 1 };

function makeLink(userId, purpose) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('UPDATE tokens SET used_at = datetime(\'now\') WHERE user_id = ? AND used_at IS NULL').run(userId);
  db.prepare(`INSERT INTO tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, datetime('now', ?))`)
    .run(sha(token), userId, purpose, `+${LINK_DAYS[purpose] || 1} days`);
  const base = (process.env.PUBLIC_BASE_URL || 'https://client.odoubleg.com').replace(/\/$/, '');
  return { url: `${base}/set-password#${token}`, days: LINK_DAYS[purpose] || 1 };
}

function findToken(token) {
  if (!token || String(token).length > 100) return null;
  return db.prepare(`SELECT t.*, u.email, u.name, u.active FROM tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > datetime('now')`).get(sha(token)) || null;
}

function checkLink(req, res) {
  const key = `link:${req.ip}`;
  if (tooMany(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const t = findToken((req.body || {}).token);
  if (!t || !t.active) { noteFail(key); return res.status(404).json({ error: 'This link has expired or was already used.' }); }
  res.json({ email: t.email, name: t.name, purpose: t.purpose });
}

function setPassword(req, res) {
  const key = `link:${req.ip}`;
  if (tooMany(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const { token, password } = req.body || {};
  const t = findToken(token);
  if (!t || !t.active) { noteFail(key); return res.status(404).json({ error: 'This link has expired or was already used. Ask O Double G for a new one.' }); }
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json({ error: problem });
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), t.user_id);
    db.prepare("UPDATE tokens SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL").run(t.user_id);
  })();
  req.session.regenerate((err) => {
    if (err) return res.json({ ok: true });
    req.session.userId = t.user_id;
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(t.user_id);
    res.json({ ok: true });
  });
}

// Session store ---------------------------------------------------------------
class SqliteStore extends session.Store {
  constructor() {
    super();
    this.getQ = db.prepare('SELECT data FROM sessions WHERE sid = ? AND expires > ?');
    this.setQ = db.prepare('INSERT INTO sessions (sid, data, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires = excluded.expires');
    this.delQ = db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.touchQ = db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?');
    setInterval(() => db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now()), 60 * 60 * 1000).unref();
  }
  static expiry(sess) {
    const e = sess && sess.cookie && sess.cookie.expires;
    return e ? new Date(e).getTime() : Date.now() + 864e5;
  }
  get(sid, cb) {
    try { const r = this.getQ.get(sid, Date.now()); cb(null, r ? JSON.parse(r.data) : null); } catch (e) { cb(e); }
  }
  set(sid, sess, cb) {
    try { this.setQ.run(sid, JSON.stringify(sess), SqliteStore.expiry(sess)); cb && cb(null); } catch (e) { cb && cb(e); }
  }
  destroy(sid, cb) {
    try { this.delQ.run(sid); cb && cb(null); } catch (e) { cb && cb(e); }
  }
  touch(sid, sess, cb) {
    try { this.touchQ.run(SqliteStore.expiry(sess), sid); cb && cb(null); } catch (e) { cb && cb(e); }
  }
}

// Signs a client login out everywhere (used when staff turn a login off).
function endSessionsFor(userId) {
  for (const r of db.prepare('SELECT sid, data FROM sessions').all()) {
    try { if (JSON.parse(r.data).userId === userId) db.prepare('DELETE FROM sessions WHERE sid = ?').run(r.sid); } catch { /* skip */ }
  }
}

module.exports = {
  hashPassword, checkPassword, passwordProblem, loginHandler, logout, requireClient, requireStaff,
  makeLink, checkLink, setPassword, SqliteStore, endSessionsFor, tooMany, noteFail,
};
