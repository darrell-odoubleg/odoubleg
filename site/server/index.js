// odoubleg.com: the public website that replaces the WordPress site (2026-12-16).
// Pages are lists of content blocks kept in SQLite (db/site.db) and drawn by render.js.
// O Double G staff edit them at /admin, signed in with Microsoft (O Double G tenant) or a
// password. The contact form and crew applications email CONTACT_TO through Microsoft 365.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const compression = require('compression');
const multer = require('multer');
const sharp = require('sharp');
const Database = require('better-sqlite3');
const { renderPage, render404, url, SITE } = require('./render');
const { sanitize, esc, safeHref } = require('./sanitize');
const { CHOOSABLE } = require('./icons');
const mail = require('./mail');

const PORT = Number(process.env.PORT) || 5900;
const PROD = process.env.NODE_ENV === 'production';
const ROOT = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT, 'db');
const MEDIA_DIR = path.join(ROOT, 'media');
const PUBLIC_DIR = path.join(ROOT, 'public');
fs.mkdirSync(DB_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });
const IDLE_MS = 30 * 60000; // editors are signed out after 30 idle minutes
// Search engines index the site only on its real address (new.odoubleg.com is a preview).
const LIVE_HOSTS = new Set(['odoubleg.com', 'www.odoubleg.com']);

// ---------- database ----------
const db = new Database(path.join(DB_DIR, 'site.db'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS pages (
    slug TEXT PRIMARY KEY, name TEXT NOT NULL, title TEXT, description TEXT, og_image TEXT,
    blocks TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, updated_at INTEGER, updated_by TEXT);
  CREATE TABLE IF NOT EXISTS page_versions (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL, name TEXT, title TEXT, description TEXT, blocks TEXT NOT NULL,
    saved_at INTEGER NOT NULL, saved_by TEXT);
  CREATE INDEX IF NOT EXISTS page_versions_slug ON page_versions (slug, saved_at);
  CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, alt TEXT, width INTEGER, height INTEGER,
    bytes INTEGER, uploaded_at INTEGER, uploaded_by TEXT);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'contact', name TEXT, email TEXT, phone TEXT,
    subject TEXT, message TEXT, details TEXT, ip TEXT, emailed INTEGER NOT NULL DEFAULT 0, error TEXT);
  CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT, what TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
    created_at INTEGER, last_login INTEGER);
`);

function seed() {
  if (db.prepare('SELECT COUNT(*) n FROM pages').get().n) return;
  const { pages, settings } = require('./seed/pages');
  const now = Date.now();
  db.transaction(() => {
    const ins = db.prepare('INSERT INTO pages (slug, name, title, description, blocks, sort, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    pages.forEach((p, i) => ins.run(p.slug, p.name, p.title, p.description, JSON.stringify(p.blocks), i, now, 'Setup'));
    for (const [k, v] of Object.entries(settings)) db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, JSON.stringify(v));
    db.prepare('INSERT INTO activity (at, who, what) VALUES (?, ?, ?)').run(now, 'Setup', 'New website built from the WordPress text, in the business card design');
  })();
}
seed();

const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(r.value)]));
const allPages = () => db.prepare('SELECT slug, name, title, description, og_image, sort, updated_at, updated_by FROM pages ORDER BY sort, slug').all();
const getPage = (slug) => {
  const p = db.prepare('SELECT * FROM pages WHERE slug = ?').get(slug);
  return p ? { ...p, blocks: JSON.parse(p.blocks) } : null;
};
const log = (who, what) => db.prepare('INSERT INTO activity (at, who, what) VALUES (?, ?, ?)').run(Date.now(), who, what);

// ---------- passwords ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(String(pw), salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const DUMMY = hashPassword(crypto.randomBytes(8).toString('hex'));

// ---------- app ----------
const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(compression());

const isLive = (req) => LIVE_HOSTS.has(String(req.hostname || '').toLowerCase());
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.set('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:", "font-src 'self'",
    "connect-src 'self'", "frame-src 'self'", "frame-ancestors 'self'", "form-action 'self' https://login.microsoftonline.com", "base-uri 'self'", "object-src 'none'",
  ].join('; '));
  if (!isLive(req)) res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// www → bare domain.
app.use((req, res, next) => {
  if (String(req.hostname).toLowerCase() === 'www.odoubleg.com') return res.redirect(301, `https://odoubleg.com${req.originalUrl}`);
  next();
});

app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '7d' }));
app.use('/img', express.static(path.join(PUBLIC_DIR, 'img'), { maxAge: '30d' }));
app.use('/files', express.static(path.join(PUBLIC_DIR, 'files'), { maxAge: '7d' }));
app.use('/media', express.static(MEDIA_DIR, { maxAge: '30d' }));
app.use('/admin-assets', express.static(path.join(PUBLIC_DIR, 'admin'), { maxAge: 0 }));

// ---------- search engines ----------
app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  if (!isLive(req)) return res.send('User-agent: *\nDisallow: /\n');
  res.send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /auth/\n\nSitemap: ${SITE}/sitemap.xml\n`);
});
app.get(['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml', '/page-sitemap.xml', '/post-sitemap.xml'], (req, res) => {
  if (req.path !== '/sitemap.xml') return res.redirect(301, '/sitemap.xml');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${allPages().map((p) => `  <url><loc>${SITE}${url(p.slug)}</loc><lastmod>${new Date(p.updated_at || Date.now()).toISOString().slice(0, 10)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
});

// ---------- old WordPress addresses ----------
// Staff-only WordPress pages (I-9, employee forms, calendars) are not carried over.
const OLD = {
  'about-us': 'about', 'contact-us': 'contact', lasso: 'crew', application_form: 'careers', 'application-form': 'careers',
  employee: '', 'employee-access': '', content: '', 'e-cal': '', cal: '', event_calendar: '', availability: '', 'reset-password': '',
  'i-9-employment-eligibility-verification': '', 'i-9-verification-form': '', 'hello-world': '',
  'elevate-your-events-with-o-double-g-llc-behind-the-scenes-of-seamless-productions': 'about',
};
app.get('/client-login', (req, res) => res.redirect(301, getSettings().client_login_url || '/'));
app.get('/client-login/', (req, res) => res.redirect(301, getSettings().client_login_url || '/'));
app.get(['/wp-admin', '/wp-admin/*', '/wp-login.php'], (req, res) => res.redirect(302, '/admin'));
app.get(['/feed', '/feed/', '/comments/feed/', '/index.php', '/home', '/home/', '/category/*', '/author/*', '/blog', '/blog/'], (req, res) => res.redirect(301, '/'));
app.all(['/xmlrpc.php', '/wp-json*', '/wp-includes/*', '/wp-content/*'], (req, res) => res.status(410).type('text/plain').send('Gone'));

// ---------- contact form + crew applications ----------
const sentBy = new Map(); // ip → [timestamps], 5 a hour
const clip = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const row = (k, v) => (v ? `<tr><td style="padding:3px 14px 3px 0;color:#667;vertical-align:top;white-space:nowrap">${esc(k)}</td><td>${v}</td></tr>` : '');
const mailWrap = (title, rows, body, foot) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d1f2b;max-width:620px">
<h2 style="color:#2f3a9e;margin:0 0 10px">${title}</h2><table style="border-collapse:collapse;margin-bottom:12px">${rows}</table>
${body ? `<div style="white-space:pre-wrap;border-left:4px solid #3a47c4;padding:8px 12px;background:#f1f3fc">${esc(body)}</div>` : ''}
<p style="color:#667;font-size:13px">${foot}</p></div>`;

function formHandler(kind) {
  return async (req, res) => {
    const wantsJson = /json/.test(req.get('accept') || '') || req.is('json');
    const back = kind === 'application' ? '/careers/' : '/contact/';
    const anchor = kind === 'application' ? '#apply' : '#contact';
    const done = (status, msg, ok) => (wantsJson ? res.status(status).json(ok ? { ok: true, message: msg } : { error: msg }) : res.redirect(303, `${back}?${ok ? 'sent=1' : 'error=1'}${anchor}`));
    const b = req.body || {};
    const s = getSettings();
    // Bots: the hidden "website" box is filled, or the form came back faster than a person types.
    const started = Number(b.t) || 0;
    if (b.website || (started && Date.now() - started < 2500)) return done(200, 'Thanks! Your message was sent.', true);
    const v = {
      first: clip(b.first, 80), last: clip(b.last, 80), email: clip(b.email, 160), phone: clip(b.phone, 40),
      company: clip(b.company, 120), event_date: clip(b.event_date, 60), subject: clip(b.subject, 150), message: clip(b.message, 5000),
      city: clip(b.city, 80), experience: clip(b.experience, 3000), availability: clip(b.availability, 200),
      positions: (Array.isArray(b.positions) ? b.positions : b.positions ? [b.positions] : []).map((p) => clip(p, 60)).filter(Boolean).slice(0, 20),
    };
    if (kind === 'contact' && (!v.first || !v.email || !v.message)) return done(400, 'Please fill in your first name, email address and message.');
    if (kind === 'application' && (!v.first || !v.last || !v.email || !v.phone || !v.city)) return done(400, 'Please fill in your name, email, mobile phone and city.');
    if (!emailOk(v.email)) return done(400, 'Please check your email address.');
    const now = Date.now();
    const recent = (sentBy.get(req.ip) || []).filter((t) => now - t < 3600000);
    if (recent.length >= 5) return done(429, `You've sent several messages already. Please call us at ${s.phone_display}.`);
    sentBy.set(req.ip, [...recent, now]);

    const name = `${v.first} ${v.last}`.trim();
    const tel = v.phone ? `<a href="tel:${esc(v.phone.replace(/[^\d+]/g, ''))}">${esc(v.phone)}</a>` : '';
    let subject, html, stored, details;
    if (kind === 'contact') {
      subject = `Website message: ${v.subject || 'Contact'} from ${name}${v.company ? ` (${v.company})` : ''}`;
      stored = v.message;
      details = { company: v.company, event_date: v.event_date };
      html = mailWrap(`Website message from ${esc(name)}`,
        row('Name', esc(name)) + row('Email', `<a href="mailto:${esc(v.email)}">${esc(v.email)}</a>`) + row('Phone', tel) + row('Company / venue', esc(v.company)) + row('Event date', esc(v.event_date)) + row('About', esc(v.subject)),
        v.message, `Sent from the contact form on odoubleg.com. Reply to this email to answer ${esc(v.first)}.`);
    } else {
      subject = `Crew application: ${name}, ${v.city}`;
      stored = v.experience;
      details = { city: v.city, positions: v.positions, availability: v.availability };
      html = mailWrap(`Crew application from ${esc(name)}`,
        row('Name', esc(name)) + row('Email', `<a href="mailto:${esc(v.email)}">${esc(v.email)}</a>`) + row('Mobile', tel) + row('City / town', esc(v.city)) + row('Interested in', esc(v.positions.join(', '))) + row('Availability', esc(v.availability)),
        v.experience ? `Experience:\n${v.experience}` : '', `Sent from the Careers page on odoubleg.com. Reply to this email to answer ${esc(v.first)}.`);
    }
    const id = db.prepare('INSERT INTO messages (at, kind, name, email, phone, subject, message, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(now, kind, name, v.email, v.phone, kind === 'contact' ? v.subject : 'Crew application', stored, JSON.stringify(details), req.ip).lastInsertRowid;
    try {
      await mail.send({ to: process.env.CONTACT_TO, replyTo: { address: v.email, name }, subject, html });
      db.prepare('UPDATE messages SET emailed = 1 WHERE id = ?').run(id);
      done(200, kind === 'contact' ? "Thanks! Your message was sent. We'll get back to you soon." : "Thanks! Your application was sent. We'll be in touch by text or email.", true);
    } catch (e) {
      console.error(`${kind} email`, e.message);
      db.prepare('UPDATE messages SET error = ? WHERE id = ?').run(String(e.message).slice(0, 300), id);
      // It's kept (staff see it under Messages), so the visitor still gets a thank-you.
      done(200, `Thanks! We got it. If it's urgent, please call ${s.phone_display}.`, true);
    }
  };
}
const formBody = [express.urlencoded({ extended: false, limit: '40kb' }), express.json({ limit: '40kb' })];
app.post('/contact/send', ...formBody, formHandler('contact'));
app.post('/careers/apply', ...formBody, formHandler('application'));

// ---------- staff sign-in ----------
if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set in .env');
app.use(['/api', '/auth', '/admin'], session({
  name: 'odgsite.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  rolling: true, // every request restarts the 30 minutes
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: IDLE_MS },
}));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api', express.json({ limit: '2mb' }));

const signInAs = (req, u, cb) => req.session.regenerate((err) => {
  if (err) return cb(err);
  req.session.userId = u.id;
  db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(Date.now(), u.id);
  cb();
});
// Microsoft 365 sign-in: anyone in the O Double G tenant may edit the website; a first
// sign-in makes their login here (with an unusable random password).
require('./msauth').mount(app, {
  signIn: (req, p) => {
    let u = db.prepare('SELECT * FROM users WHERE email = ?').get(p.email);
    if (!u) {
      const id = db.prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)').run(p.email, p.name || p.email, hashPassword(crypto.randomBytes(24).toString('hex')), Date.now()).lastInsertRowid;
      u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      log(u.name, 'First sign-in with Microsoft');
    }
    db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(Date.now(), u.id);
    return u;
  },
  setSession: (req, u) => { req.session.userId = u.id; },
  after: '/admin',
  loginPage: '/admin',
});

const fails = new Map();
app.post('/api/login', (req, res) => {
  const now = Date.now();
  const f = fails.get(req.ip);
  if (f && now - f.first < 15 * 60000 && f.count >= 5) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  const ok = checkPassword(password, u ? u.password_hash : DUMMY) && !!u;
  if (!ok) {
    if (!f || now - f.first >= 15 * 60000) fails.set(req.ip, { first: now, count: 1 }); else f.count += 1;
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  fails.delete(req.ip);
  signInAs(req, u, (err) => (err ? res.status(500).json({ error: 'Could not sign in' }) : res.json({ ok: true, name: u.name })));
});
app.post('/api/logout', (req, res) => req.session.destroy(() => { res.clearCookie('odgsite.sid'); res.json({ ok: true }); }));

function requireStaff(req, res, next) {
  const u = req.session && req.session.userId ? db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(req.session.userId) : null;
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  req.user = u;
  next();
}
app.get(['/admin', '/admin/'], (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(PUBLIC_DIR, 'admin', 'index.html')); });

const A = express.Router();
A.use(requireStaff);
A.get('/state', (req, res) => {
  res.json({
    me: { name: req.user.name, email: req.user.email },
    settings: getSettings(),
    pages: allPages().map((p) => ({ ...p, versions: db.prepare('SELECT COUNT(*) n FROM page_versions WHERE slug = ?').get(p.slug).n })),
    unread: db.prepare('SELECT COUNT(*) n FROM messages WHERE at > ?').get(Date.now() - 7 * 864e5).n,
    icons: CHOOSABLE,
    mail_ready: mail.ready(),
  });
});

// Every block type, with the fields it may keep. Anything else is dropped on save.
const STR = (n) => ['str', n], RICH = ['rich'], IMG = ['img'], NUM = ['num'], BOOL = ['bool'];
const LIST = (fields) => ['list', fields], LINES = ['lines'];
const SCHEMA = {
  hero: { heading: STR(60), subheading: STR(80), tagline: STR(120), text: STR(300), button1_label: STR(40), button1_link: STR(300), button2_label: STR(40), button2_link: STR(300) },
  page_head: { kicker: STR(60), heading: STR(120), subheading: STR(250), image: IMG },
  heading: { kicker: STR(60), text: STR(200), align: STR(10) },
  text: { html: RICH, align: STR(10), big: BOOL },
  cards: { kicker: STR(60), heading: STR(200), intro: STR(400), items: LIST({ icon: STR(20), title: STR(100), text: STR(400), link: STR(300) }) },
  split: { kicker: STR(60), heading: STR(200), html: RICH, image: IMG, image_alt: STR(300), flip: BOOL, button_label: STR(40), button_link: STR(300) },
  points: { kicker: STR(60), heading: STR(200), intro: STR(400), items: LIST({ icon: STR(20), title: STR(100), text: STR(600) }) },
  stats: { items: LIST({ number: STR(12), suffix: STR(4), label: STR(60) }) },
  bars: { kicker: STR(60), heading: STR(200), items: LIST({ label: STR(80), percent: NUM }) },
  list: { kicker: STR(60), heading: STR(200), intro: STR(400), columns: BOOL, items: LINES },
  service: { anchor: STR(30), icon: STR(20), kicker: STR(60), heading: STR(120), text: STR(600), image: IMG, image_alt: STR(300), groups: LIST({ title: STR(120), items: LINES }) },
  gallery: { kicker: STR(60), heading: STR(200), images: LIST({ src: IMG, alt: STR(300), caption: STR(200) }) },
  cta: { kicker: STR(60), heading: STR(200), text: STR(400), button_label: STR(40), button_link: STR(300) },
  links: { kicker: STR(60), heading: STR(200), items: LIST({ icon: STR(20), title: STR(80), text: STR(200), link: STR(300) }) },
  crew_app: { kicker: STR(60), heading: STR(200), text: RICH, image: IMG, image_alt: STR(300) },
  contact: { kicker: STR(60), heading: STR(200), text: RICH, topics: LINES },
  apply: { kicker: STR(60), heading: STR(200), text: RICH, positions: LINES },
};
const imgOk = (s) => { const v = String(s || '').trim(); return /^\/(img|media)\/[\w\-./%]+$/.test(v) && !v.includes('..') ? v : /^https:\/\/[^\s"'<>]+$/.test(v) ? v : ''; };
function clean(value, spec, key) {
  const [kind, n] = spec;
  if (kind === 'str') { const v = String(value == null ? '' : value).slice(0, n); return /link$/.test(key) && v ? safeHref(v) || '' : v; }
  if (kind === 'rich') return sanitize(String(value || '').slice(0, 60000));
  if (kind === 'img') return imgOk(value);
  if (kind === 'num') return Number(value) || 0;
  if (kind === 'bool') return !!value;
  if (kind === 'lines') return (Array.isArray(value) ? value : []).slice(0, 60).map((t) => String(t || '').replace(/[<>]/g, '').trim().slice(0, 600)).filter(Boolean);
  if (kind === 'list') return (Array.isArray(value) ? value : []).slice(0, 60).map((it) => cleanFields(it || {}, n));
  return null;
}
function cleanFields(obj, fields) {
  const out = {};
  for (const [k, spec] of Object.entries(fields)) out[k] = clean(obj[k], spec, k);
  if ('anchor' in out) out.anchor = String(out.anchor || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  return out;
}
function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) throw new Error('blocks must be a list');
  return blocks.slice(0, 80).filter((b) => b && SCHEMA[b.type]).map((b) => ({ type: b.type, ...cleanFields(b, SCHEMA[b.type]) }));
}
function pageFrom(body, slug) {
  const cur = getPage(slug);
  if (!cur) return null;
  return {
    ...cur,
    name: String(body.name || cur.name).trim().slice(0, 40) || cur.name,
    title: String(body.title ?? cur.title).trim().slice(0, 120),
    description: String(body.description ?? cur.description).trim().slice(0, 320),
    blocks: cleanBlocks(body.blocks),
  };
}
const slugParam = (req) => (req.params.slug === 'home' ? '' : req.params.slug);

A.get('/pages/:slug', (req, res) => {
  const slug = slugParam(req);
  const p = getPage(slug);
  if (!p) return res.status(404).json({ error: 'No such page' });
  p.versions = db.prepare('SELECT id, saved_at, saved_by FROM page_versions WHERE slug = ? ORDER BY saved_at DESC LIMIT 30').all(slug);
  res.json(p);
});
A.put('/pages/:slug', (req, res) => {
  const slug = slugParam(req);
  let p;
  try { p = pageFrom(req.body || {}, slug); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!p) return res.status(404).json({ error: 'No such page' });
  const cur = getPage(slug);
  if (req.body.base && cur.updated_at && Number(req.body.base) !== cur.updated_at) {
    return res.status(409).json({ error: `${cur.updated_by || 'Someone'} saved this page after you opened it. Reload it to see their changes, then make yours again.` });
  }
  const now = Date.now();
  db.transaction(() => {
    // Keep the version being replaced, so it can be put back.
    db.prepare('INSERT INTO page_versions (slug, name, title, description, blocks, saved_at, saved_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(slug, cur.name, cur.title, cur.description, JSON.stringify(cur.blocks), cur.updated_at || now, cur.updated_by);
    db.prepare('UPDATE pages SET name = ?, title = ?, description = ?, blocks = ?, updated_at = ?, updated_by = ? WHERE slug = ?')
      .run(p.name, p.title, p.description, JSON.stringify(p.blocks), now, req.user.name, slug);
    db.prepare('DELETE FROM page_versions WHERE slug = ? AND id NOT IN (SELECT id FROM page_versions WHERE slug = ? ORDER BY saved_at DESC LIMIT 50)').run(slug, slug);
  })();
  log(req.user.name, `Saved the ${p.name} page`);
  res.json({ ok: true, updated_at: now });
});
A.get('/pages/:slug/versions/:id', (req, res) => {
  const v = db.prepare('SELECT * FROM page_versions WHERE id = ? AND slug = ?').get(req.params.id, slugParam(req));
  if (!v) return res.status(404).json({ error: 'No such version' });
  res.json({ ...v, blocks: JSON.parse(v.blocks) });
});
// A page drawn from unsaved edits, for the editor's preview pane.
A.post('/preview/:slug', (req, res) => {
  let p;
  try { p = pageFrom(req.body || {}, slugParam(req)); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (!p) return res.status(404).json({ error: 'No such page' });
  res.type('html').send(renderPage(p, allPages(), getSettings(), { noindex: true }));
});

// Business details and links.
const SETTING_KEYS = {
  business_name: STR(80), legal_name: STR(120), tagline: STR(120), footer_text: STR(300), city: STR(80), state: STR(20), state_name: STR(40),
  phone_display: STR(40), phone_tel: STR(20), email: STR(120), facebook_url: STR(300), instagram_url: STR(300),
  request_crew_url: STR(300), client_login_url: STR(300), lasso_register_url: STR(300), lasso_play_url: STR(300), lasso_apple_url: STR(300), lasso_help_url: STR(300),
  copyright_year: STR(4),
};
A.put('/settings', (req, res) => {
  const b = req.body || {};
  const changed = [];
  db.transaction(() => {
    for (const [k, spec] of Object.entries(SETTING_KEYS)) {
      if (!(k in b)) continue;
      let v = clean(b[k], spec, k);
      if (/_url$/.test(k) && v) v = /^https:\/\//.test(v) ? v : '';
      if (k === 'phone_tel') v = String(v).replace(/[^\d]/g, '');
      const before = db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
      if (before && before.value === JSON.stringify(v)) continue;
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
      changed.push(k);
    }
  })();
  if (changed.length) log(req.user.name, `Changed business details: ${changed.join(', ').replace(/_/g, ' ')}`);
  res.json({ ok: true, changed });
});

// Photos: uploads are resized (max 2000 px), turned the right way up and saved under /media.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 20 } });
A.post('/media', upload.array('files', 20), async (req, res) => {
  const out = [];
  for (const f of req.files || []) {
    try {
      const im = sharp(f.buffer, { failOn: 'error' }).rotate();
      const meta = await im.metadata();
      if (!['jpeg', 'png', 'webp', 'gif', 'heif', 'avif', 'tiff'].includes(meta.format)) throw new Error('not a picture');
      const keepPng = meta.format === 'png' && meta.hasAlpha;
      const resized = im.resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true });
      const buf = keepPng ? await resized.png({ compressionLevel: 9 }).toBuffer() : await resized.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
      const info = await sharp(buf).metadata();
      const d = new Date();
      const dir = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      fs.mkdirSync(path.join(MEDIA_DIR, dir), { recursive: true });
      const base = (path.parse(f.originalname).name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'photo').slice(0, 50);
      const name = `${base}-${crypto.randomBytes(3).toString('hex')}.${keepPng ? 'png' : 'jpg'}`;
      fs.writeFileSync(path.join(MEDIA_DIR, dir, name), buf);
      const p = `/media/${dir}/${name}`;
      db.prepare('INSERT INTO media (path, alt, width, height, bytes, uploaded_at, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p, '', info.width, info.height, buf.length, Date.now(), req.user.name);
      out.push({ path: p, width: info.width, height: info.height });
    } catch (e) {
      out.push({ error: `${f.originalname}: this isn't a picture we can use (${e.message})` });
    }
  }
  const good = out.filter((o) => o.path).length;
  if (good) log(req.user.name, `Uploaded ${good} photo${good === 1 ? '' : 's'}`);
  res.json({ files: out });
});
A.get('/media', (req, res) => {
  const up = db.prepare('SELECT path, width, height, uploaded_at, uploaded_by FROM media ORDER BY uploaded_at DESC').all().map((m) => ({ ...m, from: 'Uploaded' }));
  const built = fs.readdirSync(path.join(PUBLIC_DIR, 'img')).filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && !/^icon-/.test(f)).map((f) => ({ path: `/img/${f}`, from: 'Website' }));
  res.json({ media: [...up, ...built] });
});
A.delete('/media', (req, res) => {
  const p = String(req.query.path || '');
  const r = db.prepare('SELECT * FROM media WHERE path = ?').get(p);
  if (!r) return res.status(404).json({ error: 'Only uploaded photos can be deleted' });
  const used = db.prepare('SELECT name FROM pages WHERE instr(blocks, ?) > 0').all(p).map((x) => x.name);
  if (used.length) return res.status(409).json({ error: `This photo is still used on: ${used.join(', ')}. Take it off those pages first.` });
  const file = path.join(MEDIA_DIR, p.replace(/^\/media\//, ''));
  if (file.startsWith(MEDIA_DIR + path.sep) && fs.existsSync(file)) fs.unlinkSync(file);
  db.prepare('DELETE FROM media WHERE id = ?').run(r.id);
  log(req.user.name, `Deleted a photo (${path.basename(p)})`);
  res.json({ ok: true });
});

A.get('/messages', (req, res) => res.json({ messages: db.prepare('SELECT id, at, kind, name, email, phone, subject, message, details, emailed, error FROM messages ORDER BY at DESC LIMIT 300').all().map((m) => ({ ...m, details: JSON.parse(m.details || '{}') })) }));
A.delete('/messages/:id', (req, res) => { db.prepare('DELETE FROM messages WHERE id = ?').run(req.params.id); log(req.user.name, 'Deleted a message'); res.json({ ok: true }); });
A.get('/activity', (req, res) => res.json({ activity: db.prepare('SELECT at, who, what FROM activity ORDER BY at DESC LIMIT 300').all() }));
app.use('/api/admin', A);

// ---------- public pages ----------
app.get('*', (req, res) => {
  const p = req.path;
  const m = p.match(/^\/([a-z0-9_-]+)\/?$/i);
  if (m) {
    const k = m[1].toLowerCase();
    const want = k in OLD ? OLD[k] : k;
    if (getPage(want) && (want !== m[1] || !p.endsWith('/'))) return res.redirect(301, `${url(want)}${req.originalUrl.slice(req.path.length)}`);
  }
  const slug = p === '/' ? '' : m && p.endsWith('/') ? m[1] : null;
  if (p === '/' && (req.query.p || req.query.page_id)) return res.redirect(301, '/');
  const page = slug != null ? getPage(slug) : null;
  const s = getSettings();
  if (!page) return res.status(404).send(render404(allPages(), s));
  res.set('Cache-Control', 'public, max-age=60');
  res.send(renderPage(page, allPages(), s, { noindex: !isLive(req) }));
});

app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong' });
});

module.exports = { hashPassword, db };
if (require.main === module) app.listen(PORT, '127.0.0.1', () => console.log(`odoubleg-site on ${PORT}`));
