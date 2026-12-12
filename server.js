require('dotenv').config();
const express = require('express');
const session = require('express-session');
const SqliteStoreFactory = require('better-sqlite3-session-store');
const SQLiteStore = SqliteStoreFactory(session);
const path = require('path');

const db = require('./db/init'); // ensures DB + tables exist, bootstraps admin

const app = express();
const PORT = process.env.PORT || 3300;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  store: new SQLiteStore({ client: db, expired: { clear: true, intervalMs: 1000 * 60 * 60 * 24 } }),
  secret: process.env.SESSION_SECRET || 'dev_secret_change_me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 1000 * 60 * 60 * 24 * 7, // 1 week
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true
  }
}));

app.use(express.static(path.join(__dirname, 'public')));

// Microsoft 365 sign-in for admins (O Double G tenant, 2026-12-12): any O Double G
// account may sign in; one without an admin login gets one (unusable random password).
require('./msauth').mount(app, {
  signIn: (req, p) => {
    const edb = require('./db/init');
    let a = edb.prepare('SELECT * FROM admins WHERE lower(email) = ?').get(p.email);
    if (!a) {
      const pw = require('bcryptjs').hashSync(require('crypto').randomBytes(24).toString('hex'), 10);
      const id = edb.prepare('INSERT INTO admins (email, name, password_hash) VALUES (?, ?, ?)').run(p.email, p.name, pw).lastInsertRowid;
      a = edb.prepare('SELECT * FROM admins WHERE id = ?').get(id);
    }
    return a;
  },
  setSession: (req, a) => { req.session.adminId = a.id; },
  after: '/admin-dashboard.html',
  loginPage: '/admin-login.html',
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/gigs', require('./routes/gigs'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/crew', require('./routes/crew'));
app.use('/api/schedule', require('./routes/schedule'));
app.use('/api/scholarships', require('./routes/scholarships'));
app.use('/api/quotes', require('./routes/quotes'));

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`events.odoubleg.com server running on port ${PORT}`);
});
