// Public labor-request intake and the private inbox queries.
const crypto = require('crypto');
const db = require('./db');
const POSITIONS = require('../data/positions.json');

const STATUSES = ['New', 'Quoted', 'Booked', 'Declined', 'Closed'];
const MAX_LINES = 60;
const MAX_QTY = 500;

const text = (v, max) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);
const oneLine = (v, max) => text(v, max).replace(/\s+/g, ' ');

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// Returns { errors } keyed by field, or { value, crew } ready to save.
function validate(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const value = {
    name: oneLine(b.name, 120),
    company: oneLine(b.company, 160),
    email: oneLine(b.email, 200),
    phone: oneLine(b.phone, 40),
    event_name: oneLine(b.event_name, 200),
    venue: oneLine(b.venue, 200),
    address: oneLine(b.address, 300),
    city_state: oneLine(b.city_state, 120),
    start_date: oneLine(b.start_date, 10),
    end_date: oneLine(b.end_date, 10),
    onsite_contact: oneLine(b.onsite_contact, 200),
    notes: text(b.notes, 4000),
  };

  if (!value.name) errors.name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) errors.email = 'Enter a valid email address.';
  if ((value.phone.match(/\d/g) || []).length < 7) errors.phone = 'Enter a phone number.';
  if (!value.event_name) errors.event_name = 'Enter the event name.';
  if (!value.city_state) errors.city_state = 'Enter the city and state.';

  // Yesterday is the cutoff so a requester a time zone behind the server isn't refused.
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  if (!validDate(value.start_date)) errors.start_date = 'Enter the first day of the event.';
  else if (value.start_date < yesterday) errors.start_date = 'This date has already passed.';
  if (!validDate(value.end_date)) errors.end_date = 'Enter the last day of the event.';
  else if (!errors.start_date && value.end_date < value.start_date) errors.end_date = 'This can\'t be before the first day.';

  const lines = Array.isArray(b.crew) ? b.crew : [];
  const crew = [];
  let bad = lines.length > MAX_LINES ? 'Too many crew lines. Put the rest in the notes.' : '';
  lines.slice(0, MAX_LINES).forEach((line, n) => {
    const l = line && typeof line === 'object' ? line : {};
    const position = oneLine(l.position, 120);
    const qty = Number(l.qty);
    const work_date = oneLine(l.work_date, 10);
    const call_time = oneLine(l.call_time, 5);
    const hoursRaw = String(l.hours == null ? '' : l.hours).trim();
    const hours = hoursRaw === '' ? null : Number(hoursRaw);
    const where = `Crew line ${n + 1}`;
    if (!position) bad ||= `${where}: choose or type a position.`;
    else if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) bad ||= `${where}: enter how many people, 1 to ${MAX_QTY}.`;
    else if (!validDate(work_date)) bad ||= `${where}: enter the date.`;
    else if (call_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(call_time)) bad ||= `${where}: enter a valid call time.`;
    else if (hours !== null && (!Number.isFinite(hours) || hours <= 0 || hours > 24)) bad ||= `${where}: hours must be between 0 and 24.`;
    else crew.push({ position, qty, work_date, call_time, hours, details: oneLine(l.details, 500) });
  });
  if (bad) errors.crew = bad;
  else if (!crew.length) errors.crew = 'Add at least one crew line.';

  return Object.keys(errors).length ? { errors } : { value, crew };
}

const insertRequest = db.prepare(`INSERT INTO requests
  (ref, name, company, email, phone, event_name, venue, address, city_state, start_date, end_date, onsite_contact, notes)
  VALUES (@ref, @name, @company, @email, @phone, @event_name, @venue, @address, @city_state, @start_date, @end_date, @onsite_contact, @notes)`);
const insertCrew = db.prepare(`INSERT INTO request_crew (request_id, position, qty, work_date, call_time, hours, details)
  VALUES (?, ?, ?, ?, ?, ?, ?)`);

const REF_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newRef() {
  let out = 'L-';
  for (let i = 0; i < 6; i++) out += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  return db.prepare('SELECT 1 FROM requests WHERE ref = ?').get(out) ? newRef() : out;
}

const saveRequest = db.transaction((value, crew, portal) => {
  const ref = newRef();
  const { lastInsertRowid } = insertRequest.run({ ...value, ref });
  if (portal) {
    db.prepare("UPDATE requests SET source = 'portal', portal_email = ?, portal_client_id = ?, portal_client_name = ? WHERE id = ?")
      .run(portal.email, portal.client_id, portal.client_name, lastInsertRowid);
  }
  for (const c of crew) insertCrew.run(lastInsertRowid, c.position, c.qty, c.work_date, c.call_time, c.hours, c.details);
  return ref;
});

function listRequests() {
  return db.prepare(`SELECT r.id, r.ref, r.status, r.name, r.company, r.event_name, r.city_state,
      r.start_date, r.end_date, r.created_at, r.source, COALESCE(SUM(c.qty), 0) AS people,
      (SELECT COUNT(*) FROM request_changes x WHERE x.request_id = r.id AND x.status = 'pending') AS pending_changes
    FROM requests r LEFT JOIN request_crew c ON c.request_id = r.id
    GROUP BY r.id ORDER BY r.created_at DESC, r.id DESC`).all();
}

function getRequest(id) {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
  if (!r) return null;
  r.crew = db.prepare(`SELECT position, qty, work_date, call_time, hours, details FROM request_crew
    WHERE request_id = ? ORDER BY work_date, call_time, id`).all(id);
  return r;
}

function updateRequest(id, { status, internal_notes }) {
  return db.prepare(`UPDATE requests SET status = ?, internal_notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(status, text(internal_notes, 5000), id).changes;
}

// For the O Double G client portal (client.odoubleg.com): every request any login of
// this client account sent, newest first, with its crew lines, and the contact details
// this login used last time (to fill the form in again).
function portalList(email, clientId) {
  const requests = db.prepare(`SELECT r.id, r.ref, r.status, r.event_name, r.venue, r.address, r.city_state, r.start_date, r.end_date,
      r.onsite_contact, r.notes, r.company, r.phone, r.lasso_event_id,
      r.created_at, r.updated_at, r.name, r.portal_email, COALESCE(SUM(c.qty), 0) AS people
    FROM requests r LEFT JOIN request_crew c ON c.request_id = r.id
    WHERE r.source = 'portal' AND r.portal_client_id = ?
    GROUP BY r.id ORDER BY r.created_at DESC, r.id DESC LIMIT 200`).all(clientId);
  const crew = db.prepare(`SELECT position, qty, work_date, call_time, hours, details FROM request_crew
    WHERE request_id = ? ORDER BY work_date, call_time, id`);
  for (const r of requests) {
    r.crew = crew.all(r.id);
    r.editable = r.status === 'Booked';
    r.change_locked = r.editable && changeLocked(r.start_date);
    r.change_phone = CHANGE_PHONE;
    r.changes = changesFor(r.id).slice(0, 5).map((c) => ({ created_at: c.created_at, status: c.status, summary: c.summary }));
    delete r.id;
  }
  const last = db.prepare(`SELECT name, company, phone, onsite_contact FROM requests
    WHERE portal_email = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1`).get(email) || null;
  return { requests, last };
}

// Client changes to booked requests ------------------------------------------------
// Clients can change a booked request in the portal until one week before the first
// day (Mountain time); from then on they have to call (2026-12-12).
const CHANGE_PHONE = '406.403.4354';
const CHANGE_LOCK_DAYS = 7;
function todayDenver() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function changeLocked(startDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return false;
  const [y, m, d] = startDate.split('-').map(Number);
  const cutoff = new Date(Date.UTC(y, m - 1, d - CHANGE_LOCK_DAYS)).toISOString().slice(0, 10);
  return todayDenver() >= cutoff;
}
const lockedMessage = () => `Changes can't be made here within a week of the event. Please call ${CHANGE_PHONE}.`;
const FIELD_LABELS = {
  event_name: 'Event name', venue: 'Venue', address: 'Street address', city_state: 'City and state',
  start_date: 'First day', end_date: 'Last day', onsite_contact: 'On-site contact', notes: 'Notes',
  name: 'Contact name', company: 'Company', phone: 'Phone',
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function niceDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return s || '';
  const [y, m, d] = s.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${MONTHS[m - 1]} ${d}, ${y}`;
}
function niceTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const lineText = (c) => `${niceDate(c.work_date)}: ${c.qty} × ${c.position}${c.call_time ? `, call ${niceTime(c.call_time)}` : ''}${c.hours ? `, ${c.hours} hrs` : ''}${c.details ? ` (${c.details})` : ''}`;

// Plain-English list of what changed between two versions of a request.
function describeChanges(before, after) {
  const out = [];
  for (const [k, label] of Object.entries(FIELD_LABELS)) {
    const a = String(before[k] == null ? '' : before[k]);
    const b = String(after[k] == null ? '' : after[k]);
    if (a === b) continue;
    const show = (v) => (k.endsWith('_date') ? niceDate(v) : v) || '(blank)';
    out.push(k === 'notes' ? `${label} changed to: ${show(b)}` : `${label}: ${show(a)} → ${show(b)}`);
  }
  // Crew: drop identical lines, then pair what's left by day + position and say what differs.
  const removed = before.crew.slice();
  const added = after.crew.slice();
  for (const c of [...removed]) {
    const i = added.findIndex((x) => lineText(x) === lineText(c));
    if (i >= 0) { added.splice(i, 1); removed.splice(removed.indexOf(c), 1); }
  }
  const pk = (c) => `${c.work_date}|${String(c.position).trim().toLowerCase()}`;
  for (const c of [...removed]) {
    const j = added.findIndex((x) => pk(x) === pk(c));
    if (j < 0) continue;
    const n = added[j];
    const bits = [];
    if (c.qty !== n.qty) bits.push(`${c.qty} → ${n.qty} people`);
    if ((c.call_time || '') !== (n.call_time || '')) bits.push(`call ${niceTime(c.call_time) || '(none)'} → ${niceTime(n.call_time) || '(none)'}`);
    if ((c.hours ?? '') !== (n.hours ?? '')) bits.push(`hours ${c.hours ?? '(none)'} → ${n.hours ?? '(none)'}`);
    if ((c.details || '') !== (n.details || '')) bits.push(`details "${c.details || ''}" → "${n.details || ''}"`);
    out.push(`Crew changed, ${niceDate(c.work_date)} ${c.position}: ${bits.join('; ')}`);
    added.splice(j, 1); removed.splice(removed.indexOf(c), 1);
  }
  for (const c of removed) out.push(`Crew removed: ${lineText(c)}`);
  for (const c of added) out.push(`Crew added: ${lineText(c)}`);
  return out;
}

class ChangeError extends Error {}

// A client changes their own booked request. Returns { request, before, lines, changeId }.
const clientChange = db.transaction((ref, clientId, email, value, crew) => {
  const row = db.prepare("SELECT id, status FROM requests WHERE ref = ? AND source = 'portal' AND portal_client_id = ?").get(ref, clientId);
  if (!row) throw new ChangeError('Request not found');
  if (row.status !== 'Booked') throw new ChangeError('Only booked requests can be changed here. Email requests@odoubleg.com for anything else.');
  if (changeLocked(db.prepare('SELECT start_date FROM requests WHERE id = ?').get(row.id).start_date)) throw new ChangeError(lockedMessage());
  const before = getRequest(row.id);
  const lines = describeChanges(before, { ...value, crew });
  if (!lines.length) throw new ChangeError('Nothing was changed.');
  db.prepare(`UPDATE requests SET name = @name, company = @company, phone = @phone, event_name = @event_name, venue = @venue,
      address = @address, city_state = @city_state, start_date = @start_date, end_date = @end_date,
      onsite_contact = @onsite_contact, notes = @notes, updated_at = datetime('now') WHERE id = @id`).run({ ...value, id: row.id });
  db.prepare('DELETE FROM request_crew WHERE request_id = ?').run(row.id);
  for (const c of crew) insertCrew.run(row.id, c.position, c.qty, c.work_date, c.call_time, c.hours, c.details);
  const after = getRequest(row.id);
  const { lastInsertRowid } = db.prepare(`INSERT INTO request_changes (request_id, by_email, summary, before_json, after_json)
    VALUES (?, ?, ?, ?, ?)`).run(row.id, email, JSON.stringify(lines), JSON.stringify(before), JSON.stringify(after));
  return { request: after, before, lines, changeId: lastInsertRowid };
});

function changesFor(requestId) {
  return db.prepare('SELECT id, by_email, summary, status, done_at, done_by, created_at FROM request_changes WHERE request_id = ? ORDER BY id DESC')
    .all(requestId).map((c) => ({ ...c, summary: JSON.parse(c.summary) }));
}

function markChanges(requestId, ids, status, by) {
  const q = db.prepare(`UPDATE request_changes SET status = ?, done_at = datetime('now'), done_by = ?
    WHERE id = ? AND request_id = ? AND status = 'pending'`);
  let n = 0;
  for (const id of ids) n += q.run(status, by, id, requestId).changes;
  return n;
}

const deleteRequest = (id) => db.prepare('DELETE FROM requests WHERE id = ?').run(id).changes;

module.exports = {
  STATUSES, POSITIONS, validate, saveRequest, portalList, listRequests, getRequest, updateRequest, deleteRequest,
  clientChange, changesFor, markChanges, describeChanges, ChangeError, lineText, changeLocked,
};
