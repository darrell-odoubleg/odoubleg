// Read-only Lasso (odoubleg.lasso.io) lookups for the "Booked events" tab: the events
// of the Lasso client a portal account is linked to. Rates, crew names, notes and
// descriptions are never passed on to clients. Same API key as the Equifax and
// labor-requests apps (LASSO_API_KEY in .env).
const BASE = (process.env.LASSO_BASE_URL || 'https://odoubleg.lasso.io/api/v1').replace(/\/$/, '');

class LassoError extends Error {}

async function get(path) {
  const key = process.env.LASSO_API_KEY;
  if (!key) throw new LassoError('Lasso is not set up (LASSO_API_KEY is missing).');
  const res = await fetch(BASE + path, {
    headers: { 'LASSO-APIKEY': key, Accept: 'application/json' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new LassoError(`Lasso said ${res.status} on ${path.split('?')[0]}`);
  return res.json();
}

async function all(path) {
  const rows = [];
  for (let offset = 0; offset < 10000; offset += 200) {
    const page = await get(`${path}${path.includes('?') ? '&' : '?'}limit=200&offset=${offset}`);
    rows.push(...page.results);
    if (!page.next) break;
  }
  return rows;
}

// Everything is cached for a few minutes: there are few events and clients, and a
// tab switch shouldn't cost several Lasso calls.
const TTL = 5 * 60 * 1000;
let cache = null;
let loading = null;
async function snapshot() {
  if (cache && Date.now() - cache.at < TTL) return cache;
  if (!loading) {
    loading = (async () => {
      const [events, venues, positions, clients] = await Promise.all([all('/events'), all('/venues'), all('/positions'), all('/clients')]);
      cache = {
        at: Date.now(),
        events,
        venues: new Map(venues.map((v) => [v.id, v])),
        positions: new Map(positions.map((p) => [p.id, p.name])),
        clients: clients.map((c) => ({ id: c.id, name: c.name, status: c.status })),
      };
      return cache;
    })().finally(() => { loading = null; });
  }
  return loading;
}

async function clientList() {
  const s = await snapshot();
  return s.clients.filter((c) => c.status !== 'inactive').sort((a, b) => a.name.localeCompare(b.name));
}

const STATUS_LABEL = { published: 'Confirmed', unpublished: 'Confirmed', completed: 'Completed' };

// Booked events for one Lasso client, soonest upcoming first, then past events.
async function eventsFor(lassoClientId) {
  if (!lassoClientId) return [];
  const s = await snapshot();
  const today = new Date().toISOString().slice(0, 10);
  const out = s.events
    .filter((e) => e.client === lassoClientId && STATUS_LABEL[e.status] && !e.date_archived)
    .map((e) => {
      const v = s.venues.get(e.venue);
      // One line per day + position + shift time, counting the people on it.
      const lines = new Map();
      for (const p of e.positions || []) {
        if (p.status === 'canceled' || p.status === 'cancelled') continue;
        const name = p.label || s.positions.get(p.position) || 'Crew';
        const entries = (p.schedule_entries || []).filter((x) => x.type !== 'break');
        if (!entries.length) {
          const key = `${p.schedule_begin || e.date_begin}|${name}||`;
          const l = lines.get(key) || { date: p.schedule_begin || e.date_begin, position: name, start: '', end: '', qty: 0 };
          l.qty += p.quantity || 1;
          lines.set(key, l);
          continue;
        }
        for (const x of entries) {
          const start = (x.start_time || '').slice(0, 5);
          const end = p.hide_end_time ? '' : (x.end_time || '').slice(0, 5);
          const key = `${x.date}|${name}|${start}|${end}`;
          const l = lines.get(key) || { date: x.date, position: name, start, end, qty: 0 };
          l.qty += 1;
          lines.set(key, l);
        }
      }
      const crew = [...lines.values()].sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.start.localeCompare(b.start) || a.position.localeCompare(b.position));
      const end = e.date_end || e.date_begin || '';
      return {
        id: e.id,
        code: e.code,
        name: e.name,
        date_begin: e.date_begin,
        date_end: e.date_end,
        status: e.status === 'completed' || (end && end < today) ? 'Completed' : 'Confirmed',
        venue: v ? { name: v.name, street: v.street1 || '', city: v.locality || '', region: v.region || '' } : null,
        crew,
      };
    });
  const upcoming = out.filter((e) => e.status !== 'Completed').sort((a, b) => (a.date_begin || '').localeCompare(b.date_begin || ''));
  const past = out.filter((e) => e.status === 'Completed').sort((a, b) => (b.date_begin || '').localeCompare(a.date_begin || ''));
  return [...upcoming, ...past];
}

module.exports = { LassoError, clientList, eventsFor, snapshot };
