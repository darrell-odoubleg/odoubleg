const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const express = require('express');
const session = require('express-session');
const auth = require('./auth');
const rq = require('./requests');
const { sendAlert, sendChangeAlert, sendBooked, bookedMailReady } = require('./notify');
const lasso = require('./lasso');
const db = require('./db');

const PORT = Number(process.env.PORT) || 5600;
const PUBLIC = path.join(__dirname, '..', 'public');
const PROD = process.env.NODE_ENV === 'production';
if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  next();
});
app.use(express.json({ limit: '128kb' }));
app.use(session({
  name: 'requests.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 12 * 60 * 60 * 1000 },
}));

// Microsoft 365 sign-in (O Double G tenant, 2026-12-12): any O Double G account may
// sign in; one without a login here gets one (with an unusable random password).
require('./msauth').mount(app, {
  signIn: (req, p) => {
    const udb = require('./db');
    let u = udb.prepare('SELECT * FROM users WHERE email = ?').get(p.email);
    if (!u) {
      const pw = require('./auth').hashPassword(require('crypto').randomBytes(24).toString('hex'));
      const id = udb.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(p.email, p.name, pw).lastInsertRowid;
      u = udb.prepare('SELECT * FROM users WHERE id = ?').get(id);
    }
    return u;
  },
  setSession: (req, u) => { req.session.userId = u.id; },
  after: '/admin',
  loginPage: '/login.html',
});

// Public ---------------------------------------------------------------------
app.get('/api/positions', (req, res) => res.json(rq.POSITIONS));

const SUBMIT_LIMIT = 6;
const SUBMIT_WINDOW_MS = 60 * 60 * 1000;
const submits = new Map();
setInterval(() => {
  const cutoff = Date.now() - SUBMIT_WINDOW_MS;
  for (const [ip, times] of submits) {
    const kept = times.filter((t) => t > cutoff);
    if (kept.length) submits.set(ip, kept); else submits.delete(ip);
  }
}, SUBMIT_WINDOW_MS).unref();

app.post('/api/requests', (req, res) => {
  const body = req.body || {};
  // Hidden field people never see; pretend it worked so a bot doesn't adapt.
  if (body.website) return res.json({ ok: true, ref: 'L-RECEIVED' });

  const recent = (submits.get(req.ip) || []).filter((t) => t > Date.now() - SUBMIT_WINDOW_MS);
  if (recent.length >= SUBMIT_LIMIT) {
    return res.status(429).json({ error: 'Too many requests from this connection. Please try again in an hour.' });
  }
  const { errors, value, crew } = rq.validate(body);
  if (errors) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });

  const ref = rq.saveRequest(value, crew);
  recent.push(Date.now());
  submits.set(req.ip, recent);
  res.status(201).json({ ok: true, ref });
  sendAlert(ref, value, crew).catch((e) => console.error(`Alert for ${ref} failed:`, e.message));
});

// O Double G client portal (client.odoubleg.com) ------------------------------------
// Server to server on this machine only: the portal checks who the client is, then
// calls these with REQUESTS_PORTAL_KEY. nginx always adds X-Forwarded-For, so its
// absence means a direct local call.
const crypto = require('crypto');
function portalOnly(req, res, next) {
  const key = process.env.REQUESTS_PORTAL_KEY || '';
  const got = String(req.get('x-internal-key') || '');
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.get('x-forwarded-for');
  const ok = key && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
  if (!local || !ok) return res.status(404).json({ error: 'Not found' });
  next();
}
const portalEmail = (req) => String(req.query.email || '').trim().toLowerCase();
const portalClientId = (req) => Number(req.query.client_id);

app.get('/internal/client/requests', portalOnly, (req, res) => {
  const email = portalEmail(req);
  const clientId = portalClientId(req);
  if (!email || !Number.isInteger(clientId) || clientId <= 0) return res.status(400).json({ error: 'email and client_id are required' });
  res.json(rq.portalList(email, clientId));
});

const portalSubmits = new Map();
app.post('/internal/client/requests', portalOnly, (req, res) => {
  const email = portalEmail(req);
  const clientId = portalClientId(req);
  const clientName = String(req.query.client_name || '').trim().slice(0, 160);
  if (!email || !Number.isInteger(clientId) || clientId <= 0) return res.status(400).json({ error: 'email and client_id are required' });
  const recent = (portalSubmits.get(email) || []).filter((t) => t > Date.now() - SUBMIT_WINDOW_MS);
  if (recent.length >= 10) return res.status(429).json({ error: 'That\'s a lot of requests in one hour. Please try again later, or email requests@odoubleg.com.' });
  const { errors, value, crew } = rq.validate(req.body || {});
  if (errors) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
  const portal = { email, client_id: clientId, client_name: clientName };
  const ref = rq.saveRequest(value, crew, portal);
  recent.push(Date.now());
  portalSubmits.set(email, recent);
  res.status(201).json({ ok: true, ref });
  sendAlert(ref, value, crew, portal).catch((e) => console.error(`Alert for ${ref} failed:`, e.message));
});

// A client changes a booked request. Same checks as a new request; the email is the
// portal login's, never the form's.
const portalChanges = new Map();
app.put('/internal/client/requests/:ref', portalOnly, (req, res) => {
  const email = portalEmail(req);
  const clientId = portalClientId(req);
  const clientName = String(req.query.client_name || '').trim().slice(0, 160);
  if (!email || !Number.isInteger(clientId) || clientId <= 0) return res.status(400).json({ error: 'email and client_id are required' });
  const recent = (portalChanges.get(email) || []).filter((t) => t > Date.now() - SUBMIT_WINDOW_MS);
  if (recent.length >= 20) return res.status(429).json({ error: 'That\'s a lot of changes in one hour. Please try again later, or email requests@odoubleg.com.' });
  const body = { ...(req.body || {}), email };
  const { errors, value, crew } = rq.validate(body);
  if (errors) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
  let out;
  try {
    out = rq.clientChange(String(req.params.ref), clientId, email, value, crew);
  } catch (e) {
    if (e instanceof rq.ChangeError) return res.status(e.message === 'Request not found' ? 404 : 409).json({ error: e.message });
    throw e;
  }
  recent.push(Date.now());
  portalChanges.set(email, recent);
  res.json({ ok: true, ref: out.request.ref, event_name: out.request.event_name, changes: out.lines });
  sendChangeAlert(out.request, out.lines, { email, client_id: clientId, client_name: clientName })
    .catch((e) => console.error(`Change alert for ${out.request.ref} failed:`, e.message));
});

// Private inbox --------------------------------------------------------------
app.post('/api/login', auth.login);
app.post('/api/logout', auth.logout);
app.get('/admin', auth.requireAuth, (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

app.get('/api/admin/requests', auth.requireAuth, (req, res) => {
  res.json({ statuses: rq.STATUSES, requests: rq.listRequests() });
});
app.get('/api/admin/requests/:id', auth.requireAuth, (req, res) => {
  const r = rq.getRequest(Number(req.params.id));
  if (!r) return res.status(404).json({ error: 'Request not found' });
  r.lasso_ready = !!(process.env.LASSO_API_KEY && Number(process.env.LASSO_DIVISION_ID) && Number(process.env.LASSO_EVENT_STATUS_ID));
  r.changes = rq.changesFor(r.id);
  r.booked_mail_ready = bookedMailReady();
  res.json(r);
});
app.put('/api/admin/requests/:id', auth.requireAuth, (req, res) => {
  const { status, internal_notes } = req.body || {};
  if (!rq.STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' });
  if (!rq.updateRequest(Number(req.params.id), { status, internal_notes })) return res.status(404).json({ error: 'Request not found' });
  res.json({ ok: true });
});
// Email the client that their request is booked (ticked on Save, or the button).
const mailing = new Set();
app.post('/api/admin/requests/:id/email-booked', auth.requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const r = rq.getRequest(id);
  if (!r) return res.status(404).json({ error: 'Request not found' });
  if (r.status !== 'Booked') return res.status(409).json({ error: 'Mark the request Booked and save first.' });
  if (mailing.has(id)) return res.status(409).json({ error: 'Already sending.' });
  mailing.add(id);
  try {
    const to = await sendBooked(r);
    db.prepare("UPDATE requests SET booked_email_at = datetime('now'), booked_email_by = ? WHERE id = ?").run(staffName(req), id);
    res.json({ ok: true, to });
  } catch (e) {
    console.error(`Booked email for ${r.ref} failed:`, e.message);
    res.status(502).json({ error: e.message });
  } finally {
    mailing.delete(id);
  }
});

app.delete('/api/admin/requests/:id', auth.requireAuth, (req, res) => {
  if (!rq.deleteRequest(Number(req.params.id))) return res.status(404).json({ error: 'Request not found' });
  res.json({ ok: true });
});

// Lasso ----------------------------------------------------------------------
const lassoFail = (res, e) => {
  if (!(e instanceof lasso.LassoError)) console.error(e);
  res.status(502).json({ error: e instanceof lasso.LassoError ? e.message : 'Could not reach Lasso. Please try again.' });
};
app.get('/api/admin/lasso/options', auth.requireAuth, async (req, res) => {
  try { res.json(await lasso.options()); } catch (e) { lassoFail(res, e); }
});
app.get('/api/admin/lasso/airport', auth.requireAuth, async (req, res) => {
  const zip = String(req.query.zip || '').trim();
  if (!/^\d{5}$/.test(zip)) return res.status(400).json({ error: 'Enter a 5-digit ZIP.' });
  try {
    const a = await lasso.airportForZip(zip);
    if (!a) return res.status(404).json({ error: 'No airport found for that ZIP. Type the code instead.' });
    res.json(a);
  } catch (e) { lassoFail(res, e); }
});
const creating = new Set();
app.post('/api/admin/requests/:id/lasso', auth.requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const r = rq.getRequest(id);
  if (!r) return res.status(404).json({ error: 'Request not found' });
  if (r.status !== 'Booked') return res.status(409).json({ error: 'Mark the request Booked and save first.' });
  if (r.lasso_event_id) return res.status(409).json({ error: `Already in Lasso as ${r.lasso_code || r.lasso_event_id}.` });
  if (creating.has(id)) return res.status(409).json({ error: 'Already being created. Wait a moment.' });
  const { plan, error } = lasso.check(req.body || {});
  if (error) return res.status(400).json({ error });
  creating.add(id);
  try {
    const { event, warnings } = await lasso.create(plan, r);
    const who = db.prepare('SELECT name FROM users WHERE id = ?').get(req.session.userId);
    db.prepare(`UPDATE requests SET lasso_event_id = ?, lasso_code = ?, lasso_created_at = datetime('now'), lasso_created_by = ?,
      updated_at = datetime('now') WHERE id = ?`).run(event.id, event.code || null, who ? who.name : '', id);
    res.status(201).json({ ok: true, id: event.id, code: event.code, warnings });
  } catch (e) {
    lassoFail(res, e);
  } finally {
    creating.delete(id);
  }
});

// Client changes: compare with Lasso, apply, or mark handled -------------------------
const staffName = (req) => (db.prepare('SELECT name FROM users WHERE id = ?').get(req.session.userId) || {}).name || '';
app.get('/api/admin/requests/:id/lasso/now', auth.requireAuth, async (req, res) => {
  const r = rq.getRequest(Number(req.params.id));
  if (!r) return res.status(404).json({ error: 'Request not found' });
  if (!r.lasso_event_id) return res.status(409).json({ error: 'This request is not in Lasso.' });
  try {
    const [event, opts] = await Promise.all([lasso.snapshot(r.lasso_event_id), lasso.options()]);
    res.json({ event, positions: opts.positions });
  } catch (e) { lassoFail(res, e); }
});
const syncing = new Set();
app.post('/api/admin/requests/:id/lasso/apply', auth.requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const r = rq.getRequest(id);
  if (!r) return res.status(404).json({ error: 'Request not found' });
  if (!r.lasso_event_id) return res.status(409).json({ error: 'This request is not in Lasso.' });
  if (syncing.has(id)) return res.status(409).json({ error: 'Already being updated. Wait a moment.' });
  syncing.add(id);
  try {
    const out = await lasso.applySync(r.lasso_event_id, req.body || {}, r.ref);
    const ids = (Array.isArray((req.body || {}).changes) ? req.body.changes : []).map(Number);
    rq.markChanges(id, ids, 'applied', staffName(req));
    res.json({ ok: true, ...out });
  } catch (e) {
    lassoFail(res, e);
  } finally {
    syncing.delete(id);
  }
});
app.post('/api/admin/requests/:id/changes/handled', auth.requireAuth, (req, res) => {
  const ids = (Array.isArray((req.body || {}).changes) ? req.body.changes : []).map(Number);
  res.json({ ok: true, marked: rq.markChanges(Number(req.params.id), ids, 'handled', staffName(req)) });
});

app.use(express.static(PUBLIC));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    return res.status(400).json({ error: 'That request could not be read.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our end. Please try again.' });
});

app.listen(PORT, '127.0.0.1', () => console.log(`requests-odoubleg on 127.0.0.1:${PORT}`));
