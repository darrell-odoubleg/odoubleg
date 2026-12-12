const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const db = require('./db');
const auth = require('./auth');
const lasso = require('./lasso');
const mail = require('./mail');

const PORT = Number(process.env.PORT) || 5700;
const PUBLIC = path.join(__dirname, '..', 'public');
const PAGES = path.join(__dirname, 'pages');
const FILES = path.join(__dirname, '..', 'data', 'files');
const PROD = process.env.NODE_ENV === 'production';
const REQUESTS_URL = (process.env.REQUESTS_URL || 'http://127.0.0.1:5600').replace(/\/$/, '');
if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set');
fs.mkdirSync(FILES, { recursive: true });

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  next();
});
app.use(express.json({ limit: '256kb' }));
app.use(session({
  name: 'ogclient.sid',
  store: new auth.SqliteStore(),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 14 * 24 * 60 * 60 * 1000 },
}));
// JSON writes must come from our own pages (blocks cross-site form posts).
// The set-password steps are exempt: they need the secret token from the link, and
// email link scanners/viewers (e.g. Mimecast at Cascade County) send other Origins.
const ORIGIN_EXEMPT = new Set(['/link/check', '/link/set-password']);
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || ORIGIN_EXEMPT.has(req.path)) return next();
  const origin = req.get('origin');
  if (origin && origin !== `${req.protocol}://${req.get('host')}`) {
    console.warn(`Blocked ${req.method} ${req.originalUrl} from Origin ${origin}`);
    return res.status(403).json({ error: 'Not allowed' });
  }
  next();
});

const page = (name) => (req, res) => res.sendFile(path.join(PAGES, name));
const log = (who, clientId, action) => db.prepare('INSERT INTO activity (who, client_id, action) VALUES (?, ?, ?)').run(who, clientId || null, action);
const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// Pages ------------------------------------------------------------------------
app.get('/', auth.requireClient, page('portal.html'));
app.get('/login', page('login.html'));
app.get('/forgot', page('forgot.html'));
app.get('/set-password', page('set-password.html'));
app.get('/staff', auth.requireStaff, page('staff.html'));
app.get('/staff/login', page('staff-login.html'));

// Client sign-in ------------------------------------------------------------------
app.post('/api/login', auth.loginHandler('client'));
app.post('/api/logout', auth.logout);
app.post('/api/link/check', auth.checkLink);
app.post('/api/link/set-password', auth.setPassword);

app.post('/api/forgot', async (req, res) => {
  const key = `forgot:${req.ip}`;
  if (auth.tooMany(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  auth.noteFail(key); // every ask counts, found or not
  const email = clean((req.body || {}).email, 200);
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter the email address you sign in with.' });
  const user = db.prepare(`SELECT u.*, c.name AS client_name FROM users u JOIN clients c ON c.id = u.client_id
    WHERE u.email = ? AND u.active = 1`).get(email);
  const emailed = mail.clientMailReady();
  // Same answer whether or not the email has a login.
  res.json({ ok: true, emailed });
  if (!user) return;
  try {
    if (emailed) {
      const link = auth.makeLink(user.id, 'reset');
      await mail.sendToClient({ to: user.email, subject: 'Your O Double G client portal password', text: mail.resetText(user.name, link) });
      log(user.email, user.client_id, 'Asked for a password link (emailed)');
    } else {
      log(user.email, user.client_id, 'Asked for a password link');
      await mail.alertStaff({
        subject: `Client portal: ${user.name} needs a password link`,
        replyTo: user.email,
        text: `${user.name} (${user.email}, ${user.client_name}) asked for a new client portal password.\n\nMake a link at https://client.odoubleg.com/staff and send it to them.`,
      });
    }
  } catch (e) { console.error('Forgot-password mail failed:', e.message); }
});

// Client portal data ---------------------------------------------------------------
app.get('/api/me', auth.requireClient, (req, res) => {
  const u = req.user;
  res.json({ name: u.name, email: u.email, phone: u.phone, client: u.client_name, has_events: !!u.lasso_client_id });
});

app.post('/api/password', auth.requireClient, (req, res) => {
  const { current, password } = req.body || {};
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  const key = `pw:${req.user.id}`;
  if (auth.tooMany(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const ok = auth.checkPassword(current, row.password_hash);
  if (!ok) { auth.noteFail(key); return res.status(400).json({ error: 'Your current password is not right.' }); }
  const problem = auth.passwordProblem(password);
  if (problem) return res.status(400).json({ error: problem });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(password), req.user.id);
  log(req.user.email, req.user.client_id, 'Changed their password');
  res.json({ ok: true });
});

app.get('/api/events', auth.requireClient, async (req, res) => {
  try {
    res.json({ linked: !!req.user.lasso_client_id, events: await lasso.eventsFor(req.user.lasso_client_id) });
  } catch (e) {
    console.error('Lasso events:', e.message);
    res.status(502).json({ error: 'Your events could not be loaded right now. Please try again in a few minutes.' });
  }
});

// Labor requests live in requests.odoubleg.com; this server vouches for who the client is.
async function requestsApi(method, pathAndQuery, body) {
  const r = await fetch(REQUESTS_URL + pathAndQuery, {
    method,
    headers: { 'X-Internal-Key': process.env.REQUESTS_PORTAL_KEY || '', Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
const unreachable = (res) => res.status(502).json({ error: 'Labor requests could not be reached right now. Please try again in a few minutes, or email requests@odoubleg.com.' });

app.get('/api/positions', auth.requireClient, async (req, res) => {
  try { const r = await requestsApi('GET', '/api/positions'); res.status(r.status).json(r.data); } catch { res.json({}); }
});
app.get('/api/requests', auth.requireClient, async (req, res) => {
  const q = new URLSearchParams({ email: req.user.email, client_id: String(req.user.client_id) });
  try { const r = await requestsApi('GET', `/internal/client/requests?${q}`); res.status(r.status).json(r.data); } catch { unreachable(res); }
});
app.post('/api/requests', auth.requireClient, async (req, res) => {
  const body = { ...(req.body || {}) };
  body.email = req.user.email; // always the signed-in login
  if (!clean(body.company, 160)) body.company = req.user.client_name;
  const q = new URLSearchParams({ email: req.user.email, client_id: String(req.user.client_id), client_name: req.user.client_name });
  try {
    const r = await requestsApi('POST', `/internal/client/requests?${q}`, body);
    if (r.status === 201) log(req.user.email, req.user.client_id, `Sent labor request ${r.data.ref}`);
    res.status(r.status).json(r.data);
  } catch { unreachable(res); }
});

// A client changes one of their booked requests; staff review it before Lasso changes.
app.put('/api/requests/:ref', auth.requireClient, async (req, res) => {
  const ref = String(req.params.ref || '');
  if (!/^L-[A-Z0-9]{4,10}$/.test(ref)) return res.status(404).json({ error: 'Request not found' });
  const body = { ...(req.body || {}) };
  body.email = req.user.email;
  if (!clean(body.company, 160)) body.company = req.user.client_name;
  const q = new URLSearchParams({ email: req.user.email, client_id: String(req.user.client_id), client_name: req.user.client_name });
  let r;
  try { r = await requestsApi('PUT', `/internal/client/requests/${encodeURIComponent(ref)}?${q}`, body); } catch { return unreachable(res); }
  res.status(r.status).json(r.data);
  if (r.status !== 200) return;
  log(req.user.email, req.user.client_id, `Changed booked labor request ${ref}`);
  mail.sendToClient({
    to: req.user.email,
    subject: `Changes received: ${r.data.event_name} (${ref})`,
    text: mail.changeText(req.user.name, ref, r.data.event_name, r.data.changes || []),
  }).catch((e) => console.error(`Change confirmation for ${ref} failed:`, e.message));
});

const docFields = 'id, title, category, filename, mime, size, created_at';
app.get('/api/documents', auth.requireClient, (req, res) => {
  res.json(db.prepare(`SELECT ${docFields} FROM documents WHERE client_id = ? ORDER BY created_at DESC, id DESC`).all(req.user.client_id));
});
function sendDoc(res, d) {
  const file = path.join(FILES, d.stored_name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'That file is missing. Please ask O Double G for a new copy.' });
  res.set('Cache-Control', 'private, no-store');
  res.download(file, d.filename, { headers: { 'Content-Type': d.mime } });
}
app.get('/api/documents/:id/download', auth.requireClient, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ? AND client_id = ?').get(Number(req.params.id), req.user.client_id);
  if (!d) return res.status(404).json({ error: 'Document not found' });
  log(req.user.email, req.user.client_id, `Downloaded "${d.title}"`);
  sendDoc(res, d);
});

// Staff ---------------------------------------------------------------------------
// Microsoft 365 sign-in for staff (O Double G tenant, 2026-12-12): any O Double G
// account may sign in; one without a staff login gets one (unusable random password).
require('./msauth').mount(app, {
  signIn: (req, p) => {
    let s = db.prepare('SELECT * FROM staff WHERE email = ?').get(p.email);
    if (!s) {
      const id = db.prepare('INSERT INTO staff (email, name, password_hash) VALUES (?, ?, ?)')
        .run(p.email, p.name, auth.hashPassword(crypto.randomBytes(24).toString('hex'))).lastInsertRowid;
      s = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
    }
    return s;
  },
  setSession: (req, s) => { req.session.staffId = s.id; },
  after: '/staff',
  loginPage: '/staff/login',
});
app.post('/api/staff/login', auth.loginHandler('staff'));
app.post('/api/staff/logout', auth.logout);
const staffOnly = auth.requireStaff;

app.get('/api/staff/me', staffOnly, (req, res) => res.json({
  name: req.staff.name, email: req.staff.email, client_mail: mail.clientMailReady(),
}));

app.get('/api/staff/lasso-clients', staffOnly, async (req, res) => {
  try { res.json(await lasso.clientList()); } catch (e) { res.status(502).json({ error: `Lasso: ${e.message}` }); }
});

app.get('/api/staff/clients', staffOnly, (req, res) => {
  res.json(db.prepare(`SELECT c.id, c.name, c.lasso_client_id, c.created_at,
      (SELECT COUNT(*) FROM users u WHERE u.client_id = c.id AND u.active = 1) AS logins,
      (SELECT COUNT(*) FROM documents d WHERE d.client_id = c.id) AS documents,
      (SELECT MAX(last_login_at) FROM users u WHERE u.client_id = c.id) AS last_login
    FROM clients c ORDER BY c.name COLLATE NOCASE`).all());
});

function clientInput(b) {
  const name = clean(b.name, 160);
  const lassoId = b.lasso_client_id === '' || b.lasso_client_id == null ? null : Number(b.lasso_client_id);
  if (!name) return { error: 'Enter the client name.' };
  if (lassoId !== null && (!Number.isInteger(lassoId) || lassoId <= 0)) return { error: 'Pick a Lasso client from the list.' };
  return { value: { name, lasso_client_id: lassoId, notes: String(b.notes || '').trim().slice(0, 2000) } };
}

app.post('/api/staff/clients', staffOnly, (req, res) => {
  const { error, value } = clientInput(req.body || {});
  if (error) return res.status(400).json({ error });
  const { lastInsertRowid } = db.prepare('INSERT INTO clients (name, lasso_client_id, notes) VALUES (@name, @lasso_client_id, @notes)').run(value);
  log(req.staff.name, lastInsertRowid, `Added client ${value.name}`);
  res.status(201).json({ id: lastInsertRowid });
});

app.get('/api/staff/clients/:id', staffOnly, (req, res) => {
  const id = Number(req.params.id);
  const c = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  c.users = db.prepare(`SELECT id, email, name, phone, active, last_login_at, created_at, created_by,
      password_hash IS NOT NULL AS has_password FROM users WHERE client_id = ? ORDER BY name COLLATE NOCASE`).all(id);
  c.documents = db.prepare(`SELECT ${docFields}, uploaded_by FROM documents WHERE client_id = ? ORDER BY created_at DESC, id DESC`).all(id);
  c.activity = db.prepare('SELECT at, who, action FROM activity WHERE client_id = ? ORDER BY id DESC LIMIT 40').all(id);
  res.json(c);
});

app.put('/api/staff/clients/:id', staffOnly, (req, res) => {
  const { error, value } = clientInput(req.body || {});
  if (error) return res.status(400).json({ error });
  const n = db.prepare('UPDATE clients SET name = @name, lasso_client_id = @lasso_client_id, notes = @notes WHERE id = @id').run({ ...value, id: Number(req.params.id) }).changes;
  if (!n) return res.status(404).json({ error: 'Client not found' });
  log(req.staff.name, Number(req.params.id), 'Edited the client details');
  res.json({ ok: true });
});

app.delete('/api/staff/clients/:id', staffOnly, (req, res) => {
  const id = Number(req.params.id);
  const c = db.prepare('SELECT name FROM clients WHERE id = ?').get(id);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  const files = db.prepare('SELECT stored_name FROM documents WHERE client_id = ?').all(id);
  for (const u of db.prepare('SELECT id FROM users WHERE client_id = ?').all(id)) auth.endSessionsFor(u.id);
  db.prepare('DELETE FROM clients WHERE id = ?').run(id);
  for (const f of files) fs.rm(path.join(FILES, f.stored_name), { force: true }, () => {});
  log(req.staff.name, null, `Deleted client ${c.name}`);
  res.json({ ok: true });
});

// Makes a set-password link and emails it if client email is set up.
async function issueLink(user, clientName, purpose, sendEmail) {
  const link = auth.makeLink(user.id, purpose);
  let emailed = false;
  let emailError = null;
  if (sendEmail && mail.clientMailReady()) {
    try {
      emailed = await mail.sendToClient(purpose === 'welcome'
        ? { to: user.email, subject: 'Your O Double G client portal login', text: mail.welcomeText(user.name, clientName, link) }
        : { to: user.email, subject: 'Your O Double G client portal password', text: mail.resetText(user.name, link) });
    } catch (e) { emailError = 'The email could not be sent. Copy the link and send it yourself.'; console.error('Client mail:', e.message); }
  }
  return { url: link.url, days: link.days, emailed, email_error: emailError };
}

app.post('/api/staff/clients/:id/users', staffOnly, async (req, res) => {
  const c = db.prepare('SELECT * FROM clients WHERE id = ?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Client not found' });
  const b = req.body || {};
  const user = { name: clean(b.name, 120), email: clean(b.email, 200).toLowerCase(), phone: clean(b.phone, 40) };
  if (!user.name) return res.status(400).json({ error: 'Enter their name.' });
  if (!validEmail(user.email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  const taken = db.prepare('SELECT u.id, c.name FROM users u JOIN clients c ON c.id = u.client_id WHERE u.email = ?').get(user.email);
  if (taken) return res.status(409).json({ error: `That email already has a login (${taken.name}).` });
  const { lastInsertRowid } = db.prepare('INSERT INTO users (client_id, email, name, phone, created_by) VALUES (?, ?, ?, ?, ?)')
    .run(c.id, user.email, user.name, user.phone, req.staff.name);
  log(req.staff.name, c.id, `Added login ${user.email}`);
  res.status(201).json(await issueLink({ id: lastInsertRowid, ...user }, c.name, 'welcome', !!b.send_email));
});

app.put('/api/staff/users/:id', staffOnly, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Login not found' });
  const b = req.body || {};
  const name = clean(b.name ?? u.name, 120);
  const phone = clean(b.phone ?? u.phone, 40);
  const active = b.active === undefined ? u.active : (b.active ? 1 : 0);
  if (!name) return res.status(400).json({ error: 'Enter their name.' });
  db.prepare('UPDATE users SET name = ?, phone = ?, active = ? WHERE id = ?').run(name, phone, active, u.id);
  if (!active) auth.endSessionsFor(u.id);
  if (active !== u.active) log(req.staff.name, u.client_id, `${active ? 'Turned on' : 'Turned off'} login ${u.email}`);
  res.json({ ok: true });
});

app.post('/api/staff/users/:id/link', staffOnly, async (req, res) => {
  const u = db.prepare('SELECT u.*, c.name AS client_name FROM users u JOIN clients c ON c.id = u.client_id WHERE u.id = ?').get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Login not found' });
  if (!u.active) return res.status(409).json({ error: 'Turn this login on first.' });
  const purpose = u.password_hash ? 'reset' : 'welcome';
  log(req.staff.name, u.client_id, `Made a password link for ${u.email}`);
  res.json(await issueLink(u, u.client_name, purpose, !!(req.body || {}).send_email));
});

app.delete('/api/staff/users/:id', staffOnly, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Login not found' });
  auth.endSessionsFor(u.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  log(req.staff.name, u.client_id, `Deleted login ${u.email}`);
  res.json({ ok: true });
});

// Documents: staff upload, clients download.
const ALLOWED = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.zip': 'application/zip',
};
const upload = multer({
  storage: multer.diskStorage({
    destination: FILES,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, !!ALLOWED[path.extname(file.originalname).toLowerCase()]),
});

app.post('/api/staff/clients/:id/documents', staffOnly, (req, res) => {
  upload.single('file')(req, res, (err) => {
    const drop = () => req.file && fs.rm(req.file.path, { force: true }, () => {});
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is over 50 MB.' : 'The upload failed.' });
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF, Word, Excel, CSV, text, JPG, PNG or ZIP file.' });
    const c = db.prepare('SELECT id FROM clients WHERE id = ?').get(Number(req.params.id));
    if (!c) { drop(); return res.status(404).json({ error: 'Client not found' }); }
    const filename = path.basename(Buffer.from(req.file.originalname, 'latin1').toString('utf8')).replace(/[\r\n"]/g, '').slice(0, 200);
    const ext = path.extname(filename).toLowerCase();
    const title = clean(req.body.title, 200) || filename.replace(/\.[^.]+$/, '');
    const category = clean(req.body.category, 60);
    const { lastInsertRowid } = db.prepare(`INSERT INTO documents (client_id, title, category, filename, stored_name, mime, size, uploaded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(c.id, title, category, filename, req.file.filename, ALLOWED[ext], req.file.size, req.staff.name);
    log(req.staff.name, c.id, `Uploaded "${title}"`);
    res.status(201).json({ id: lastInsertRowid });
  });
});

app.get('/api/staff/documents/:id/download', staffOnly, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Document not found' });
  sendDoc(res, d);
});

app.delete('/api/staff/documents/:id', staffOnly, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Document not found' });
  db.prepare('DELETE FROM documents WHERE id = ?').run(d.id);
  fs.rm(path.join(FILES, d.stored_name), { force: true }, () => {});
  log(req.staff.name, d.client_id, `Deleted "${d.title}"`);
  res.json({ ok: true });
});

app.use(express.static(PUBLIC, { index: false }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'That request could not be read.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our end. Please try again.' });
});

app.listen(PORT, '127.0.0.1', () => console.log(`client-odoubleg on 127.0.0.1:${PORT}`));
