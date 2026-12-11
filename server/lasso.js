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
  const [clients, venues, positions] = await Promise.all([all('/clients'), all('/venues'), all('/positions')]);
  const byName = (a, b) => a.name.localeCompare(b.name);
  const data = {
    clients: clients.filter((c) => c.status !== 'inactive').map((c) => ({ id: c.id, name: c.name })).sort(byName),
    venues: venues.filter((v) => v.status !== 'inactive').map((v) => ({
      id: v.id, name: v.name, locality: v.locality, region: v.region, airport: v.airport,
    })).sort(byName),
    positions: positions.filter((p) => p.status !== 'inactive').map((p) => ({ id: p.id, name: p.name })).sort(byName),
  };
  cache = { at: Date.now(), data };
  return data;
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

  const event = await call('POST', '/events', {
    name: plan.name, client, venue, nearest_airport: airport || null,
    date_begin: plan.date_begin, date_end: plan.date_end,
    status: 'unpublished', external_code: request.ref, description,
    // The API requires both (null makes it fail with a 500), though events made in
    // the Lasso website leave them blank. Set in .env.
    division: Number(process.env.LASSO_DIVISION_ID), account_event_status: Number(process.env.LASSO_EVENT_STATUS_ID),
  });
  cache = null;

  const warnings = [];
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
        label: request.ref,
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

module.exports = { options, airportForZip, check, create, call, LassoError };
