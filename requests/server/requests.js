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
      r.start_date, r.end_date, r.created_at, r.source, COALESCE(SUM(c.qty), 0) AS people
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
  const requests = db.prepare(`SELECT r.id, r.ref, r.status, r.event_name, r.venue, r.city_state, r.start_date, r.end_date,
      r.created_at, r.updated_at, r.name, r.portal_email, COALESCE(SUM(c.qty), 0) AS people
    FROM requests r LEFT JOIN request_crew c ON c.request_id = r.id
    WHERE r.source = 'portal' AND r.portal_client_id = ?
    GROUP BY r.id ORDER BY r.created_at DESC, r.id DESC LIMIT 200`).all(clientId);
  const crew = db.prepare(`SELECT position, qty, work_date, call_time, hours, details FROM request_crew
    WHERE request_id = ? ORDER BY work_date, call_time, id`);
  for (const r of requests) { r.crew = crew.all(r.id); delete r.id; }
  const last = db.prepare(`SELECT name, company, phone, onsite_contact FROM requests
    WHERE portal_email = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1`).get(email) || null;
  return { requests, last };
}

const deleteRequest = (id) => db.prepare('DELETE FROM requests WHERE id = ?').run(id).changes;

module.exports = { STATUSES, POSITIONS, validate, saveRequest, portalList, listRequests, getRequest, updateRequest, deleteRequest };
