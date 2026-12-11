(() => {
  const $ = (id) => document.getElementById(id);
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'class') n.className = v;
      else if (k === 'onclick') n.addEventListener('click', v);
      else if (k.startsWith('aria-')) n.setAttribute(k, v);
      else n[k] = v;
    });
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  }
  async function api(url, opts) {
    const res = await fetch(url, opts);
    if (res.status === 401) { location.href = '/login.html'; throw new Error('Signed out'); }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || 'Request failed');
    return out;
  }

  const day = (s) => new Date(`${s}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const span = (a, b) => (a === b ? day(a) : `${day(a)} to ${day(b)}`);
  const when = (s) => new Date(`${s.replace(' ', 'T')}Z`).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const time = (t) => {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };

  let statuses = [];
  let requests = [];
  let current = null;

  function renderList() {
    const f = $('filter').value;
    const shown = requests.filter((r) => f === 'all' || r.status === f);
    $('state').hidden = shown.length > 0;
    $('state').textContent = requests.length ? 'No requests with this status.' : 'No requests yet. They\'ll show up here as people send them.';
    $('list').hidden = !shown.length;
    $('list').replaceChildren(...shown.map((r) => el('li', {}, el('button', {
      type: 'button', 'aria-current': String(r.id === current), onclick: () => open(r.id),
    },
      el('span', { class: 'req-title' }, el('span', {}, r.event_name), el('span', { class: `badge ${r.status}` }, r.status)),
      el('span', { class: 'req-sub' }, `${r.name}${r.company ? `, ${r.company}` : ''}`),
      el('span', { class: 'req-sub' }, `${span(r.start_date, r.end_date)} · ${r.city_state} · ${r.people} ${r.people === 1 ? 'person' : 'people'}`)))));
  }

  async function load() {
    const out = await api('/api/admin/requests');
    statuses = out.statuses;
    requests = out.requests;
    const sel = $('filter');
    if (!sel.options.length) {
      sel.append(el('option', { value: 'all' }, 'All requests'), ...statuses.map((s) => el('option', { value: s }, s)));
    }
    renderList();
  }

  const row = (label, value) => (value ? [el('dt', {}, label), el('dd', {}, value)] : []);

  async function open(id) {
    current = id;
    renderList();
    const r = await api(`/api/admin/requests/${id}`);
    const people = r.crew.reduce((s, c) => s + c.qty, 0);
    const mail = `mailto:${encodeURIComponent(r.email).replace(/%40/, '@')}?subject=${encodeURIComponent(`Labor request ${r.ref}: ${r.event_name}`)}`;

    const status = el('select', { id: 'd-status' }, statuses.map((s) => el('option', { value: s, selected: s === r.status }, s)));
    const notes = el('textarea', { id: 'd-notes', rows: 4, maxLength: 5000, value: r.internal_notes });
    const msg = el('span', { class: 'muted', role: 'status' });

    const d = $('detail');
    d.hidden = false;
    d.replaceChildren(
      el('div', { class: 'head-row' },
        el('div', {}, el('h2', {}, r.event_name), el('p', { class: 'muted' }, `${r.ref} · received ${when(r.created_at)}`))),
      el('h3', {}, 'Event'),
      el('dl', {},
        row('Dates', span(r.start_date, r.end_date)), row('Venue', r.venue), row('Address', r.address),
        row('City', r.city_state), row('On site', r.onsite_contact)),
      el('h3', {}, `Crew (${people} ${people === 1 ? 'person' : 'people'})`),
      el('table', { class: 'pick crew-table' },
        el('thead', {}, el('tr', {}, ['Date', 'Qty', 'Position', 'Call', 'Hrs', 'Details'].map((h) => el('th', {}, h)))),
        el('tbody', {}, r.crew.map((c) => el('tr', {},
          el('td', {}, new Date(`${c.work_date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })),
          el('td', {}, String(c.qty)), el('td', {}, c.position), el('td', {}, time(c.call_time)),
          el('td', {}, c.hours == null ? '' : String(c.hours)), el('td', {}, c.details))))),
      r.notes ? [el('h3', {}, 'Notes'), el('p', { class: 'pre' }, r.notes)] : null,
      el('h3', {}, 'Contact'),
      el('dl', {},
        row('Name', r.name), row('Company', r.company), row('Email', el('a', { href: mail }, r.email)),
        row('Phone', el('a', { href: `tel:${r.phone.replace(/[^\d+]/g, '')}` }, r.phone))),
      el('h3', {}, 'Your notes'),
      el('div', { class: 'field' }, el('label', { htmlFor: 'd-status' }, 'Status'), status),
      el('div', { class: 'field' }, el('label', { htmlFor: 'd-notes' }, 'Private notes'), notes),
      el('div', { class: 'save-row' },
        el('button', { class: 'btn btn-go', type: 'button', onclick: async () => {
          msg.textContent = 'Saving…';
          try {
            await api(`/api/admin/requests/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: status.value, internal_notes: notes.value }) });
            msg.textContent = 'Saved';
            await load();
          } catch (e) { msg.textContent = e.message; }
        } }, 'Save'),
        msg),
      el('div', { class: 'save-row' },
        el('button', { class: 'btn-del', type: 'button', onclick: async () => {
          if (!confirm(`Delete request ${r.ref} for ${r.event_name}? This can't be undone.`)) return;
          try {
            await api(`/api/admin/requests/${id}`, { method: 'DELETE' });
            current = null;
            d.hidden = true;
            await load();
          } catch (e) { msg.textContent = e.message; }
        } }, 'Delete request')),
    );
    if (window.innerWidth <= 860) d.scrollIntoView({ behavior: 'smooth' });
  }

  $('filter').addEventListener('change', renderList);
  $('logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.href = '/login.html';
  });
  load().catch((e) => { $('state').textContent = e.message; });
})();
