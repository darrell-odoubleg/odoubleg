// Creates a Lasso event (odoubleg.lasso.io) from a booked labor request.
// Events are created UNPUBLISHED and their positions PENDING, so no crew sees or is
// invited to anything until staff do that in Lasso. The API key is the same one the
// Equifax app uses (LASSO_API_KEY in .env).
const BASE = (process.env.LASSO_BASE_URL || 'https://odoubleg.lasso.io/api/v1').replace(/\/$/, '');

class LassoError extends Error {}

async function call(method, path, body) {
  const key = process.env.LASSO_API_KEY;
  if (!key) throw new LassoError('Lasso is not set up on this server (LASSO_API_KEY is missing).');
  const res = await fetch(BASE + path, {
    method,
    headers: { 'LASSO-APIKEY': key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const textBody = await res.text();
  let out = null;
  try { out = textBody ? JSON.parse(textBody) : null; } catch { out = textBody; }
  if (!res.ok) {
    const detail = out && typeof out === 'object' ? JSON.stringify(out).slice(0, 400) : String(textBody).slice(0, 200);
    throw new LassoError(`Lasso said ${res.status} on ${method} ${path.split('?')[0]}: ${detail}`);
  }
  return out;
}

async function all(path) {
  const rows = [];
  for (let offset = 0; offset < 5000; offset += 200) {
    const page = await call('GET', `${path}${path.includes('?') ? '&' : '?'}limit=200&offset=${offset}`);
    rows.push(...page.results);
    if (!page.next) break;
  }
  return rows;
}

// Clients, venues and positions for the form. Cached briefly; a create clears it.
let cache = null;
async function options() {
  if (cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.data;
  const [clients, venues, positions, events] = await Promise.all([all('/clients'), all('/venues'), all('/positions'), all('/events')]);
  // Each client's usual venue: the one most of their Lasso events are at.
  const counts = {};
  for (const e of events) if (e.client && e.venue) ((counts[e.client] ||= {})[e.venue] = (counts[e.client][e.venue] || 0) + 1);
  const usualVenue = {};
  for (const [c, vs] of Object.entries(counts)) usualVenue[c] = Number(Object.entries(vs).sort((a, b) => b[1] - a[1])[0][0]);
  const byName = (a, b) => a.name.localeCompare(b.name);
  let managers = { people: [], pm: [], am: [] };
  try { managers = await managerOptions(); } catch (e) { console.error('Lasso managers:', e.message); }
  const data = {
    managers,
    clients: clients.filter((c) => c.status !== 'inactive').map((c) => ({ id: c.id, name: c.name })).sort(byName),
    venues: venues.filter((v) => v.status !== 'inactive').map((v) => ({
      id: v.id, name: v.name, locality: v.locality, region: v.region, airport: v.airport,
    })).sort(byName),
    positions: positions.filter((p) => p.status !== 'inactive').map((p) => ({ id: p.id, name: p.name })).sort(byName),
    usualVenue,
  };
  cache = { at: Date.now(), data };
  return data;
}

// Project manager / account manager choices (2026-12-15): the defaults in .env
// (LASSO_PROJECT_MANAGER_EMAILS / LASSO_ACCOUNT_MANAGER_EMAILS, comma lists, looked up
// with GET /crew?email=) plus O Double G people who have held either role on an event.
const emailList = (v) => String(v || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
async function crewByEmail(email) {
  const r = await call('GET', `/crew?email=${encodeURIComponent(email)}&limit=5`);
  return ((r && r.results) || []).find((c) => String(c.email || '').trim().toLowerCase() === email) || null;
}
async function managerOptions() {
  const pmEmails = emailList(process.env.LASSO_PROJECT_MANAGER_EMAILS);
  const amEmails = emailList(process.env.LASSO_ACCOUNT_MANAGER_EMAILS);
  const people = new Map();
  const add = (c) => { if (c && c.status !== 'inactive') people.set(c.id, { id: c.id, name: `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.email, email: String(c.email || '').toLowerCase() }); };
  for (const e of new Set([...pmEmails, ...amEmails])) add(await crewByEmail(e));
  // Only people with an O Double G email from past roles: clients' own staff sometimes hold one.
  const past = new Set((await all('/event_roles')).filter((x) => x.role === 'project-manager' || x.role === 'account-manager').map((x) => x.crew));
  for (const id of past) if (!people.has(id)) {
    const c = await call('GET', `/crew/${id}`);
    if (/@odoubleg\.com$/i.test(String(c.email || '').trim())) add(c);
  }
  const ids = (emails) => [...people.values()].filter((p) => emails.includes(p.email)).map((p) => p.id);
  return { people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)), pm: ids(pmEmails), am: ids(amEmails) };
}

async function airportForZip(zip) {
  const out = await call('GET', `/airports?zip=${encodeURIComponent(zip)}`);
  const a = out.results && out.results[0];
  return a ? { code: a.id, name: a.name } : null;
}

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// Checks the form. Returns { error } or { plan }.
function check(b) {
  const plan = { name: str(b.name, 200), date_begin: str(b.date_begin, 10), date_end: str(b.date_end, 10), lines: [] };
  if (!plan.name) return { error: 'Enter the event name.' };
  if (!isDate(plan.date_begin) || !isDate(plan.date_end) || plan.date_end < plan.date_begin) return { error: 'Check the event dates.' };

  if (b.client === 'new') {
    plan.newClient = str(b.client_name, 200);
    if (!plan.newClient) return { error: 'Enter the new client\'s name.' };
  } else if (Number.isInteger(Number(b.client)) && Number(b.client) > 0) plan.client = Number(b.client);
  else return { error: 'Choose a client.' };

  if (b.venue === 'new') {
    const v = b.new_venue || {};
    plan.newVenue = {
      name: str(v.name, 200), street1: str(v.street1, 200) || null, locality: str(v.locality, 100),
      region: str(v.region, 2).toUpperCase(), postal_code: str(v.postal_code, 10) || null, airport: str(v.airport, 4).toUpperCase(),
    };
    const nv = plan.newVenue;
    if (!nv.name || !nv.locality || !/^[A-Z]{2}$/.test(nv.region)) return { error: 'The new venue needs a name, city and 2-letter state.' };
    if (!/^[A-Z0-9]{3,4}$/.test(nv.airport)) return { error: 'The new venue needs its nearest airport code (use Look up with the ZIP).' };
  } else if (Number.isInteger(Number(b.venue)) && Number(b.venue) > 0) plan.venue = Number(b.venue);
  else return { error: 'Choose a venue.' };

  const lines = Array.isArray(b.lines) ? b.lines.slice(0, 60) : [];
  for (const [n, l] of lines.entries()) {
    const line = {
      position: Number(l.position), quantity: Number(l.quantity), date: str(l.date, 10),
      start: str(l.start, 5), end: str(l.end, 5), note: str(l.note, 2048),
    };
    const where = `Line ${n + 1}`;
    if (!Number.isInteger(line.position) || line.position <= 0) return { error: `${where}: choose the Lasso position.` };
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 500) return { error: `${where}: enter how many.` };
    if (!isDate(line.date)) return { error: `${where}: enter the date.` };
    if (!isTime(line.start) || !isTime(line.end)) return { error: `${where}: enter a start and end time.` };
    plan.lines.push(line);
  }
  if (!plan.lines.length) return { error: 'Add at least one position.' };
  const ids = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 10);
  plan.pm = ids(b.project_managers);
  plan.am = ids(b.account_managers);
  return { plan };
}

// Runs the plan. Returns { event, warnings }. Throws if the event itself can't be made.
async function create(plan, request) {
  if (!Number(process.env.LASSO_DIVISION_ID) || !Number(process.env.LASSO_EVENT_STATUS_ID)) {
    throw new LassoError('Lasso needs a division and an event status for new events, and none are set up yet (LASSO_DIVISION_ID / LASSO_EVENT_STATUS_ID in .env).');
  }
  let client = plan.client;
  if (plan.newClient) client = (await call('POST', '/clients', { name: plan.newClient, phone: request.phone || null })).id;

  let venue = plan.venue;
  let airport;
  if (plan.newVenue) {
    const v = await call('POST', '/venues', { ...plan.newVenue, country: 'USA' });
    venue = v.id;
    airport = v.airport;
  } else {
    airport = (await call('GET', `/venues/${venue}`)).airport;
  }

  const description = [
    `From labor request ${request.ref} (requests.odoubleg.com)`,
    `Contact: ${request.name}${request.company ? `, ${request.company}` : ''} | ${request.email} | ${request.phone}`,
    request.onsite_contact ? `On site: ${request.onsite_contact}` : null,
    request.notes ? `\n${request.notes}` : null,
  ].filter(Boolean).join('\n');

  // Primary client contact = the person who sent the request (2026-12-12): their
  // existing Lasso client contact (same email), else a new contact on that client.
  const warnings = [];
  let primary = null;
  const contactEmail = String(request.portal_email || request.email || '').trim().toLowerCase();
  if (contactEmail) {
    try {
      const found = (await call('GET', `/client_contacts?client=${client}&limit=200`)).results || [];
      const same = found.find((c) => String(c.email || '').trim().toLowerCase() === contactEmail);
      if (same) primary = same.id;
      else {
        const [first, ...rest] = String(request.name || '').trim().split(/\s+/);
        primary = (await call('POST', '/client_contacts', {
          client, type: 'main', first_name: first || null, last_name: rest.join(' ') || null,
          email: contactEmail, phone: request.phone || null,
        })).id;
      }
    } catch (e) { warnings.push(`The client contact could not be set: ${e.message}`); }
  }

  const event = await call('POST', '/events', {
    client_primary_contact: primary,
    name: plan.name, client, venue, nearest_airport: airport || null,
    date_begin: plan.date_begin, date_end: plan.date_end,
    status: 'unpublished', external_code: request.ref, description,
    // The API requires both (null makes it fail with a 500), though events made in
    // the Lasso website leave them blank. Set in .env.
    division: Number(process.env.LASSO_DIVISION_ID), account_event_status: Number(process.env.LASSO_EVENT_STATUS_ID),
    // Leaving these out also makes the API fail with a 500 (found 2026-12-12).
    local_only: false, hide_client: false, hide_name: false,
  });
  cache = null;

  // Labor coordinator: Amanda (her Lasso labor-coordinator role id in .env).
  const lc = Number(process.env.LASSO_LABOR_COORDINATOR_ROLE_ID);
  if (lc) {
    try { await call('POST', '/event_account_user_role_relationships', { event: event.id, account_user_role: lc }); }
    catch (e) { warnings.push(`The labor coordinator could not be set: ${e.message}`); }
  }

  // Project managers and account managers (2026-12-15): POST /event_roles per person.
  // group must be sent, even as null. (Labor coordinators use the call above instead.)
  for (const [role, label, list] of [['project-manager', 'project manager', plan.pm || []], ['account-manager', 'account manager', plan.am || []]]) {
    for (const crew of list) {
      try { await call('POST', '/event_roles', { event: event.id, crew, role, group: null }); }
      catch (e) { warnings.push(`${label === 'account manager' ? 'An' : 'A'} ${label} (Lasso crew ${crew}) could not be set: ${e.message}`); }
    }
  }

  let group;
  try {
    group = (await call('POST', '/event_groups', { event: event.id, name: plan.name.slice(0, 256), venue, sequence: 1 })).id;
  } catch (e) {
    warnings.push(`The event was made, but its group could not be: ${e.message}`);
    return { event, warnings };
  }
  for (const [n, l] of plan.lines.entries()) {
    try {
      const pos = await call('POST', '/event_positions', {
        event: event.id, group, position: l.position, quantity: l.quantity,
        rate_setting: 'crew_default', status: 'pending', opportunity_type: 'invite',
        schedule_begin: l.date, schedule_end: l.date, sequence: n, note: l.note || null,
        external_code: request.ref,
      });
      await call('POST', '/schedule_entries', {
        event: event.id, event_position: pos.id, row: 1, date: l.date,
        start_time: `${l.start}:00`, end_time: `${l.end}:00`, type: 'shift',
      });
    } catch (e) {
      warnings.push(`Position line ${n + 1} was not fully added: ${e.message}`);
    }
  }
  return { event, warnings };
}

// Updating an event made from a request (client changes, 2026-12-12) -------------------
const hhmm = (t) => String(t || '').slice(0, 5);

// What the event looks like in Lasso now, for staff to compare with the request.
async function snapshot(eventId) {
  const e = await call('GET', `/events/${eventId}`);
  const names = new Map((await options()).positions.map((p) => [p.id, p.name]));
  const crewOn = {};
  for (const r of e.roster_positions || []) if (r.status === 'approved') crewOn[r.event_position] = (crewOn[r.event_position] || 0) + 1;
  return {
    id: e.id, code: e.code, name: e.name, date_begin: e.date_begin, date_end: e.date_end, status: e.status,
    archived: !!e.date_archived,
    positions: (e.positions || []).map((p) => {
      const se = (p.schedule_entries || []).slice().sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
      return {
        id: p.id, position: p.position, position_name: names.get(p.position) || `Position ${p.position}`, quantity: p.quantity,
        note: p.note || '', crew: crewOn[p.id] || 0, shifts: se.length,
        date: se[0] ? se[0].date : p.schedule_begin, start: se[0] ? hhmm(se[0].start_time) : '', end: se[0] ? hhmm(se[0].end_time) : '',
      };
    }),
  };
}

// Puts staff's reviewed version into Lasso. body: { name, date_begin, date_end,
// keep: [{ id, quantity, date, start, end, note }], remove: [id], add: [{ position, quantity, date, start, end, note }] }.
// Returns { done: [...], warnings: [...] }. Only touches positions that belong to this event.
async function applySync(eventId, body, ref) {
  const b = body || {};
  const name = str(b.name, 200);
  const date_begin = str(b.date_begin, 10);
  const date_end = str(b.date_end, 10);
  if (!name) throw new LassoError('Enter the event name.');
  if (!isDate(date_begin) || !isDate(date_end) || date_end < date_begin) throw new LassoError('Check the event dates.');
  const line = (l, where, withPosition) => {
    const x = { quantity: Number(l.quantity), date: str(l.date, 10), start: str(l.start, 5), end: str(l.end, 5), note: str(l.note, 2048) };
    if (withPosition) {
      x.position = Number(l.position);
      if (!Number.isInteger(x.position) || x.position <= 0) throw new LassoError(`${where}: choose the Lasso position.`);
    }
    if (!Number.isInteger(x.quantity) || x.quantity < 1 || x.quantity > 500) throw new LassoError(`${where}: enter how many.`);
    if (!isDate(x.date)) throw new LassoError(`${where}: enter the date.`);
    if (!isTime(x.start) || !isTime(x.end)) throw new LassoError(`${where}: enter a start and end time.`);
    return x;
  };
  const keep = (Array.isArray(b.keep) ? b.keep : []).slice(0, 100).map((l, n) => ({ id: Number(l.id), ...line(l, `Lasso line ${n + 1}`) }));
  const remove = (Array.isArray(b.remove) ? b.remove : []).slice(0, 100).map(Number);
  const add = (Array.isArray(b.add) ? b.add : []).slice(0, 60).map((l, n) => line(l, `New line ${n + 1}`, true));

  const e = await call('GET', `/events/${eventId}`);
  const mine = new Map((e.positions || []).map((p) => [p.id, p]));
  for (const id of [...keep.map((k) => k.id), ...remove]) {
    if (!mine.has(id)) throw new LassoError('A position has changed in Lasso since you opened this. Close it and open it again.');
  }

  const done = [];
  const warnings = [];
  if (name !== e.name || date_begin !== e.date_begin || date_end !== e.date_end) {
    await call('PATCH', `/events/${eventId}`, { name, date_begin, date_end });
    done.push('Event name and dates');
  }
  for (const k of keep) {
    const p = mine.get(k.id);
    const se = (p.schedule_entries || []).slice().sort((a, c) => (a.date + a.start_time).localeCompare(c.date + c.start_time));
    try {
      if (p.quantity !== k.quantity || (p.note || '') !== k.note || (se.length <= 1 && (p.schedule_begin !== k.date || p.schedule_end !== k.date))) {
        await call('PATCH', `/event_positions/${k.id}`, {
          quantity: k.quantity, note: k.note || null, ...(se.length <= 1 ? { schedule_begin: k.date, schedule_end: k.date } : {}),
        });
      }
      if (se.length === 1) {
        const x = se[0];
        if (x.date !== k.date || hhmm(x.start_time) !== k.start || hhmm(x.end_time) !== k.end) {
          await call('PATCH', `/schedule_entries/${x.id}`, { date: k.date, start_time: `${k.start}:00`, end_time: `${k.end}:00` });
        }
      } else if (se.length === 0) {
        await call('POST', '/schedule_entries', { event: eventId, event_position: k.id, row: 1, date: k.date, start_time: `${k.start}:00`, end_time: `${k.end}:00`, type: 'shift' });
      } else {
        const f = se[0];
        if (f.date !== k.date || hhmm(f.start_time) !== k.start || hhmm(f.end_time) !== k.end) {
          warnings.push(`Position ${k.id} has ${se.length} shifts in Lasso; its shift times were not changed. Change them in Lasso.`);
        }
      }
      done.push(`Updated position ${k.id}`);
    } catch (err) { warnings.push(`Position ${k.id} was not updated: ${err.message}`); }
  }
  for (const id of remove) {
    try { await call('DELETE', `/event_positions/${id}`); done.push(`Removed position ${id}`); } catch (err) { warnings.push(`Position ${id} was not removed: ${err.message}`); }
  }
  if (add.length) {
    let group = (e.positions || []).map((p) => p.group).find(Boolean) || ((e.groups || [])[0] || {}).id;
    if (group && typeof group === 'object') group = group.id;
    try {
      if (!group) group = (await call('POST', '/event_groups', { event: eventId, name: name.slice(0, 256), venue: e.venue, sequence: 1 })).id;
      let seq = (e.positions || []).length;
      for (const [n, l] of add.entries()) {
        try {
          const pos = await call('POST', '/event_positions', {
            event: eventId, group, position: l.position, quantity: l.quantity,
            rate_setting: 'crew_default', status: 'pending', opportunity_type: 'invite',
            schedule_begin: l.date, schedule_end: l.date, sequence: seq++, note: l.note || null, external_code: ref || null,
          });
          await call('POST', '/schedule_entries', { event: eventId, event_position: pos.id, row: 1, date: l.date, start_time: `${l.start}:00`, end_time: `${l.end}:00`, type: 'shift' });
          done.push(`Added position ${pos.id}`);
        } catch (err) { warnings.push(`New line ${n + 1} was not fully added: ${err.message}`); }
      }
    } catch (err) { warnings.push(`New lines were not added: ${err.message}`); }
  }
  cache = null;
  return { done, warnings };
}

module.exports = { options, airportForZip, check, create, call, LassoError, snapshot, applySync };
