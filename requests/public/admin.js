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
      r.pending_changes ? el('span', { class: 'req-sub' }, el('span', { class: 'tag tag-change' }, `${r.pending_changes} client ${r.pending_changes === 1 ? 'change' : 'changes'} to review`)) : null,
      el('span', { class: 'req-sub' }, `${r.name}${r.company ? `, ${r.company}` : ''}`, r.source === 'portal' ? el('span', { class: 'tag' }, 'Client portal') : null),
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
    const to = r.portal_email || r.email;
    // Booking email: a tick box when changing to Booked, a button once it's Booked.
    const mailTick = el('input', { type: 'checkbox', id: 'd-mail', checked: true });
    const mailRow = el('div', { class: 'field mail-row' }, el('label', { class: 'inline', htmlFor: 'd-mail' }, mailTick, ` Email ${to} that it's booked`));
    const showTick = () => { mailRow.hidden = !r.booked_mail_ready || r.status === 'Booked' || status.value !== 'Booked'; };
    status.addEventListener('change', showTick);
    showTick();
    const mailMsg = el('span', { class: 'muted', role: 'status' });
    const sendBooked = async () => (await api(`/api/admin/requests/${id}/email-booked`, { method: 'POST' })).to;
    const mailBox = r.status === 'Booked' && r.booked_mail_ready ? el('div', { class: 'save-row' },
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: async (e) => {
        if (!confirm(`${r.booked_email_at ? 'Send the booking email again' : 'Email the booking confirmation'} to ${to}?`)) return;
        e.target.disabled = true;
        mailMsg.textContent = 'Sending…';
        try { await sendBooked(); await open(id); } catch (ex) { mailMsg.textContent = ex.message; e.target.disabled = false; }
      } }, r.booked_email_at ? 'Send booking email again' : 'Email booking confirmation'),
      el('span', { class: 'muted' }, r.booked_email_at ? `Booking email sent ${when(r.booked_email_at)}${r.booked_email_by ? ` by ${r.booked_email_by}` : ''}.` : 'No booking email sent yet.'),
      mailMsg) : null;

    const d = $('detail');
    d.hidden = false;
    const put = (...kids) => d.replaceChildren(...kids.flat().filter((k) => k != null));
    put(
      el('div', { class: 'head-row' },
        el('div', {}, el('h2', {}, r.event_name), el('p', { class: 'muted' }, `${r.ref} · received ${when(r.created_at)}${r.source === 'portal' ? ` · from the client portal (${r.portal_client_name ? `${r.portal_client_name}, ` : ''}${r.portal_email})` : ''}`))),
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
      changesSection(r),
      lassoSection(r),
      el('h3', {}, 'Your notes'),
      el('div', { class: 'field' }, el('label', { htmlFor: 'd-status' }, 'Status'), status),
      mailRow,
      el('div', { class: 'field' }, el('label', { htmlFor: 'd-notes' }, 'Private notes'), notes),
      el('div', { class: 'save-row' },
        el('button', { class: 'btn btn-go', type: 'button', onclick: async () => {
          msg.textContent = 'Saving…';
          const email = !mailRow.hidden && mailTick.checked;
          let note = 'Saved';
          try {
            await api(`/api/admin/requests/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: status.value, internal_notes: notes.value }) });
            if (email) {
              try { note = `Saved, and the booking email went to ${await sendBooked()}.`; } catch (ex) { note = `Saved, but the booking email failed: ${ex.message}`; }
            }
            await load();
            await open(id);
            const m = document.querySelector('.save-row [role=status]');
            if (m) m.textContent = note;
          } catch (e) { msg.textContent = e.message; }
        } }, 'Save'),
        msg),
      mailBox,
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

  // Lasso -------------------------------------------------------------------
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // Loose name match: ignores case, spaces, punctuation and plural s ("Concession Cashier" = "Concessions-Cashier").
  const loose = (x) => norm(x).replace(/s/g, '');
  const same = (a, b) => !!norm(a) && loose(a) === loose(b);
  // Venue: exact-ish name first, then one name containing the other (same city preferred).
  function venueFor(venues, name, city) {
    if (!loose(name)) return null;
    const exact = venues.find((v) => same(v.name, name));
    if (exact) return exact;
    const near = venues.filter((v) => loose(v.name).includes(loose(name)) || loose(name).includes(loose(v.name)));
    return near.find((v) => city && norm(v.locality) === norm(city)) || (near.length === 1 ? near[0] : null);
  }
  const addMinutes = (t, hours) => {
    if (!t || !hours) return '';
    const [h, m] = t.split(':').map(Number);
    const total = (h * 60 + m + Math.round(hours * 60)) % 1440;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  };
  const input = (props) => el('input', props);
  const field = (label, control, hint) => el('div', { class: 'field' }, el('label', { htmlFor: control.id }, label), hint ? el('p', { class: 'hint' }, hint) : null, control);

  function lassoSection(r) {
    const box = el('div', { class: 'lasso' });
    if (r.lasso_event_id) {
      box.append(el('h3', {}, 'Lasso'),
        el('p', { class: 'lasso-done' }, `In Lasso as ${r.lasso_code || `event ${r.lasso_event_id}`}`),
        el('p', { class: 'muted' }, `Created ${when(r.lasso_created_at)}${r.lasso_created_by ? ` by ${r.lasso_created_by}` : ''}. It was made unpublished with positions pending: publish it and invite crew in Lasso.`),
        el('p', { class: 'lasso-todo' }, `To do in Lasso (the API can't set these): Event image/logo → Client; venue contact${String(r.lasso_created_at || '') < '2026-12-15' ? '; project manager and account manager → Darrell & Amanda' : ''}.`));
      return box;
    }
    if (r.status !== 'Booked' || !r.lasso_ready) return null;
    const start = el('button', { class: 'btn btn-go', type: 'button' }, 'Create in Lasso');
    box.append(el('h3', {}, 'Lasso'), el('p', { class: 'muted' }, 'This request is booked. Create the event in Lasso with its crew lines filled in.'), start);
    start.addEventListener('click', async () => {
      start.disabled = true;
      start.textContent = 'Loading Lasso…';
      try {
        const opts = await api('/api/admin/lasso/options');
        box.replaceChildren(lassoForm(r, opts));
      } catch (e) {
        start.disabled = false;
        start.textContent = 'Create in Lasso';
        box.append(el('p', { class: 'err' }, e.message));
      }
    });
    return box;
  }

  function lassoForm(r, opts) {
    const form = el('form', { class: 'lasso-form', noValidate: true });
    const [city, st] = r.city_state.split(',').map((x) => x.trim());

    const name = input({ id: 'l-name', value: r.event_name, maxLength: 200 });
    const begin = input({ id: 'l-begin', type: 'date', value: r.start_date });
    const end = input({ id: 'l-end', type: 'date', value: r.end_date });

    // Client: match the company, then the contact's name.
    const clientMatch = opts.clients.find((c) => same(c.name, r.company)) || opts.clients.find((c) => r.company && loose(c.name).includes(loose(r.company)))
      || opts.clients.find((c) => same(c.name, r.portal_client_name));
    const client = el('select', { id: 'l-client' },
      el('option', { value: '' }, 'Choose a client…'),
      el('option', { value: 'new' }, '+ New client'),
      opts.clients.map((c) => el('option', { value: c.id, selected: clientMatch && c.id === clientMatch.id }, c.name)));
    if (!clientMatch) client.value = 'new';
    const clientName = input({ id: 'l-client-name', value: r.company || r.name, maxLength: 200 });
    const clientNew = field('New client name', clientName);

    // Venue: match by name.
    // Venue: an exact name match, else the client's usual Lasso venue (where most of
    // their events are, e.g. Pacific Steel for Montana Expo Park), else a partial match.
    const usual = (id) => opts.venues.find((v) => v.id === (opts.usualVenue || {})[id]);
    const exactVenue = opts.venues.find((v) => same(v.name, r.venue));
    const venueMatch = exactVenue || (clientMatch && usual(clientMatch.id)) || venueFor(opts.venues, r.venue, city);
    const venue = el('select', { id: 'l-venue' },
      el('option', { value: '' }, 'Choose a venue…'),
      el('option', { value: 'new' }, '+ New venue'),
      opts.venues.map((v) => el('option', { value: v.id, selected: venueMatch && v.id === venueMatch.id }, `${v.name} (${v.locality}, ${v.region})`)));
    if (!venueMatch) venue.value = 'new';
    const zipGuess = (r.address.match(/\b\d{5}\b/) || [''])[0];
    const nv = {
      name: input({ id: 'l-v-name', value: r.venue || r.event_name, maxLength: 200 }),
      street1: input({ id: 'l-v-street', value: r.address.replace(/,?\s*\d{5}(-\d{4})?\s*$/, ''), maxLength: 200 }),
      locality: input({ id: 'l-v-city', value: city || '', maxLength: 100 }),
      region: input({ id: 'l-v-state', value: (st || '').slice(0, 2).toUpperCase(), maxLength: 2 }),
      postal_code: input({ id: 'l-v-zip', value: zipGuess, maxLength: 10, inputMode: 'numeric' }),
      airport: input({ id: 'l-v-air', value: '', maxLength: 4 }),
    };
    const airMsg = el('span', { class: 'muted', role: 'status' });
    const lookup = el('button', { class: 'btn-edit', type: 'button', onclick: async () => {
      airMsg.textContent = 'Looking up…';
      try {
        const a = await api(`/api/admin/lasso/airport?zip=${encodeURIComponent(nv.postal_code.value.trim())}`);
        nv.airport.value = a.code;
        airMsg.textContent = a.name;
      } catch (e) { airMsg.textContent = e.message; }
    } }, 'Look up');
    const venueNew = el('div', { class: 'lasso-new' },
      field('Venue name', nv.name), field('Street', nv.street1),
      el('div', { class: 'row3' }, field('City', nv.locality), field('State', nv.region), field('ZIP', nv.postal_code)),
      el('div', { class: 'field' }, el('label', { htmlFor: 'l-v-air' }, 'Nearest airport code'),
        el('div', { class: 'inline' }, nv.airport, lookup, airMsg)));

    const sync = () => { clientNew.hidden = client.value !== 'new'; venueNew.hidden = venue.value !== 'new'; };
    let venueTouched = false;
    venue.addEventListener('change', () => { venueTouched = true; });
    client.addEventListener('change', () => {
      const u = !exactVenue && !venueTouched && usual(Number(client.value));
      if (u) venue.value = String(u.id);
      sync();
    });
    venue.addEventListener('change', sync);
    sync();
    if (venue.value === 'new' && zipGuess) lookup.click();

    // Crew lines → Lasso positions.
    const posFor = (p) => opts.positions.find((x) => same(x.name, p))
      || (() => { const near = opts.positions.filter((x) => loose(x.name).includes(loose(p)) || loose(p).includes(loose(x.name))); return near.length === 1 ? near[0] : null; })();
    const lineRows = r.crew.map((c, n) => {
      const match = posFor(c.position);
      const pos = el('select', { 'aria-label': `Line ${n + 1} Lasso position` },
        el('option', { value: '' }, `Choose (asked for: ${c.position})`),
        opts.positions.map((p) => el('option', { value: p.id, selected: match && p.id === match.id }, p.name)));
      const qty = input({ type: 'number', min: 1, max: 500, value: c.qty, 'aria-label': `Line ${n + 1} how many` });
      const date = input({ type: 'date', value: c.work_date, 'aria-label': `Line ${n + 1} date` });
      const st = input({ type: 'time', value: c.call_time, 'aria-label': `Line ${n + 1} start` });
      const en = input({ type: 'time', value: addMinutes(c.call_time, c.hours), 'aria-label': `Line ${n + 1} end` });
      const note = input({ value: c.details, maxLength: 2048, placeholder: 'Note crew will see', 'aria-label': `Line ${n + 1} note` });
      const rm = el('button', { class: 'x', type: 'button', 'aria-label': `Leave out line ${n + 1}` }, '×');
      const tr = el('tr', {}, el('td', {}, pos, match ? null : el('span', { class: 'tag' }, 'Check')), el('td', {}, qty), el('td', {}, date), el('td', {}, st), el('td', {}, en), el('td', {}, note), el('td', {}, rm));
      rm.addEventListener('click', () => tr.remove());
      tr.get = () => ({ position: Number(pos.value), quantity: Number(qty.value), date: date.value, start: st.value, end: en.value, note: note.value });
      return tr;
    });
    const tbody = el('tbody', {}, lineRows);

    // Project / account managers (2026-12-15): ticked by default from .env, saved to Lasso as event roles.
    const mg = opts.managers || { people: [], pm: [], am: [] };
    const ticks = (key, label) => {
      const boxes = mg.people.map((p) => {
        const cb = input({ type: 'checkbox', value: p.id, checked: mg[key].includes(p.id) });
        return el('label', { class: 'mgr-pick' }, cb, ` ${p.name}`);
      });
      const wrap = el('fieldset', { class: 'field mgr' }, el('legend', {}, label),
        mg.people.length ? boxes : el('p', { class: 'muted' }, 'Could not load people from Lasso; set this in Lasso.'));
      wrap.get = () => boxes.map((b) => b.firstChild).filter((c) => c.checked).map((c) => Number(c.value));
      return wrap;
    };
    const pmPick = ticks('pm', 'Project manager');
    const amPick = ticks('am', 'Account manager');

    const err = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const go = el('button', { class: 'btn btn-go', type: 'submit' }, 'Create event in Lasso');
    const cancel = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => open(r.id) }, 'Cancel');

    form.append(
      el('h3', {}, 'Create in Lasso'),
      el('p', { class: 'muted' }, 'The event is made unpublished and its positions pending, so no crew is invited until you do it in Lasso.'),
      field('Event name', name),
      el('div', { class: 'row' }, field('First day', begin), field('Last day', end)),
      field('Client', client), clientNew,
      field('Venue', venue), venueNew,
      el('div', { class: 'row' }, pmPick, amPick),
      el('h3', {}, 'Positions'),
      el('div', { class: 'table-scroll' }, el('table', { class: 'pick lasso-lines' },
        el('thead', {}, el('tr', {}, ['Lasso position', 'Qty', 'Date', 'Start', 'End', 'Note', ''].map((h) => el('th', {}, h)))), tbody)),
      err,
      el('div', { class: 'edit-actions' }, go, cancel));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      const body = {
        name: name.value, date_begin: begin.value, date_end: end.value,
        client: client.value, client_name: clientName.value,
        venue: venue.value, new_venue: Object.fromEntries(Object.entries(nv).map(([k, v]) => [k, v.value])),
        lines: [...tbody.children].map((tr) => tr.get()),
        project_managers: pmPick.get(), account_managers: amPick.get(),
      };
      go.disabled = true;
      go.textContent = 'Creating in Lasso…';
      try {
        const out = await api(`/api/admin/requests/${r.id}/lasso`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        await open(r.id);
        if (out.warnings && out.warnings.length) alert(`Created ${out.code}, but:\n\n${out.warnings.join('\n')}\n\nFinish those in Lasso.`);
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
        go.disabled = false;
        go.textContent = 'Create event in Lasso';
      }
    });
    return form;
  }

  // Client changes to booked requests (2026-12-12) ----------------------------------
  function changesSection(r) {
    if (!r.changes || !r.changes.length) return null;
    const pending = r.changes.filter((c) => c.status === 'pending');
    const box = el('div', { class: 'changes' }, el('h3', {}, pending.length ? `Client changes to review (${pending.length})` : 'Client changes'));
    const item = (c) => el('div', { class: `change-item ${c.status}` },
      el('p', { class: 'change-head' }, `${when(c.created_at)} · ${c.by_email}`,
        c.status === 'pending' ? el('span', { class: 'tag tag-change' }, 'To review')
          : el('span', { class: 'tag' }, `${c.status === 'applied' ? 'Put into Lasso' : 'Handled'}${c.done_by ? ` by ${c.done_by}` : ''}${c.done_at ? `, ${when(c.done_at)}` : ''}`)),
      el('ul', {}, c.summary.map((l) => el('li', {}, l))));
    box.append(...pending.map(item));
    if (pending.length) {
      const ids = pending.map((c) => c.id);
      const msg = el('span', { class: 'muted', role: 'status' });
      const handled = el('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
        if (!confirm('Mark these changes handled without changing Lasso?')) return;
        try {
          await api(`/api/admin/requests/${r.id}/changes/handled`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes: ids }) });
          await load(); await open(r.id);
        } catch (e) { msg.textContent = e.message; }
      } }, 'Mark handled');
      const row = el('div', { class: 'save-row' });
      if (r.lasso_event_id) {
        const go = el('button', { class: 'btn btn-go', type: 'button' }, 'Apply to Lasso');
        go.addEventListener('click', async () => {
          go.disabled = true; go.textContent = 'Loading Lasso…';
          try {
            const now = await api(`/api/admin/requests/${r.id}/lasso/now`);
            box.replaceChildren(applyForm(r, now, ids));
          } catch (e) { go.disabled = false; go.textContent = 'Apply to Lasso'; msg.textContent = e.message; }
        });
        row.append(go);
      } else {
        box.append(el('p', { class: 'muted' }, 'Not in Lasso yet, so there is nothing to update there. "Create in Lasso" below uses the changed details.'));
      }
      row.append(handled, msg);
      box.append(row);
    }
    const old = r.changes.filter((c) => c.status !== 'pending');
    if (old.length) box.append(el('details', {}, el('summary', {}, `Earlier changes (${old.length})`), old.map(item)));
    return box;
  }

  function applyForm(r, now, changeIds) {
    const ev = now.event;
    const form = el('form', { class: 'lasso-form', noValidate: true });
    const name = input({ id: 'a-name', value: r.event_name, maxLength: 200 });
    const begin = input({ id: 'a-begin', type: 'date', value: r.start_date });
    const end = input({ id: 'a-end', type: 'date', value: r.end_date });
    const was = (ctrl, lassoVal, shown) => {
      if (String(ctrl.value) !== String(lassoVal ?? '')) {
        ctrl.classList.add('chg');
        ctrl.title = `In Lasso now: ${shown ?? lassoVal ?? '(blank)'}`;
      }
      ctrl.addEventListener('input', () => ctrl.classList.toggle('chg', String(ctrl.value) !== String(lassoVal ?? '')));
      return ctrl;
    };
    was(name, ev.name); was(begin, ev.date_begin); was(end, ev.date_end);

    // Pair each request crew line with a Lasso position: same position name and day,
    // then anything left on the same day. The rest are new lines or removals.
    const free = ev.positions.slice();
    const take = (f) => { const i = free.findIndex(f); return i < 0 ? null : free.splice(i, 1)[0]; };
    const lines = r.crew.map((c) => ({ c, p: take((p) => same(p.position_name, c.position) && p.date === c.work_date) }));
    for (const l of lines) if (!l.p) l.p = take((p) => p.date === l.c.work_date);

    const keepRows = [];
    const addRows = [];
    const removeRows = [];
    const posSelect = (label, sel, asked) => el('select', { 'aria-label': label },
      el('option', { value: '' }, asked ? `Choose (asked for: ${asked})` : 'Choose…'),
      now.positions.map((p) => el('option', { value: p.id, selected: p.id === sel }, p.name)));

    const usedFor = {};
    for (const { c, p } of lines) if (p) usedFor[norm(c.position)] = p.position;
    for (const { c, p } of lines) {
      const st = c.call_time || (p ? p.start : '');
      const en = c.call_time && c.hours ? addMinutes(c.call_time, c.hours) : (p ? p.end : '');
      if (p) {
        const qty = was(input({ type: 'number', min: 1, max: 500, value: c.qty, 'aria-label': `${p.position_name} how many` }), p.quantity);
        const date = was(input({ type: 'date', value: c.work_date, 'aria-label': `${p.position_name} date` }), p.date);
        const s1 = was(input({ type: 'time', value: st, 'aria-label': `${p.position_name} start` }), p.start);
        const e1 = was(input({ type: 'time', value: en, 'aria-label': `${p.position_name} end` }), p.end);
        const note = was(input({ value: c.details, maxLength: 2048, 'aria-label': `${p.position_name} note` }), p.note);
        const tr = el('tr', {}, el('td', {}, p.position_name, !same(p.position_name, c.position) ? el('span', { class: 'hint' }, ` (asked: ${c.position})`) : null),
          el('td', {}, p.crew ? `${p.crew} on it` : '—'), el('td', {}, qty), el('td', {}, date), el('td', {}, s1), el('td', {}, e1), el('td', {}, note));
        if (p.crew > Number(c.qty)) tr.append(el('td', {}, el('span', { class: 'tag tag-change' }, 'More crew than spots')));
        tr.get = () => ({ id: p.id, quantity: Number(qty.value), date: date.value, start: s1.value, end: e1.value, note: note.value });
        keepRows.push(tr);
      } else {
        const match = usedFor[norm(c.position)] || (now.positions.find((x) => same(x.name, c.position)) || {}).id;
        const pos = posSelect(`New ${c.position} Lasso position`, match, c.position);
        const qty = input({ type: 'number', min: 1, max: 500, value: c.qty, 'aria-label': `New ${c.position} how many` });
        const date = input({ type: 'date', value: c.work_date, 'aria-label': `New ${c.position} date` });
        const s1 = input({ type: 'time', value: st, 'aria-label': `New ${c.position} start` });
        const e1 = input({ type: 'time', value: en, 'aria-label': `New ${c.position} end` });
        const note = input({ value: c.details, maxLength: 2048, 'aria-label': `New ${c.position} note` });
        const rm = el('button', { class: 'x', type: 'button', 'aria-label': `Don't add ${c.position}` }, '×');
        const tr = el('tr', { class: 'row-add' }, el('td', {}, pos, el('span', { class: 'tag' }, 'New')), el('td', {}, '—'), el('td', {}, qty), el('td', {}, date), el('td', {}, s1), el('td', {}, e1), el('td', {}, note), el('td', {}, rm));
        rm.addEventListener('click', () => { tr.remove(); addRows.splice(addRows.indexOf(tr), 1); });
        tr.get = () => ({ position: Number(pos.value), quantity: Number(qty.value), date: date.value, start: s1.value, end: e1.value, note: note.value });
        addRows.push(tr);
      }
    }
    for (const p of free) {
      const box = el('input', { type: 'checkbox', checked: true, 'aria-label': `Remove ${p.position_name} on ${p.date}` });
      const tr = el('tr', { class: 'row-remove' }, el('td', {}, el('label', { class: 'rm-label' }, box, ' Remove'), el('div', {}, p.position_name)),
        el('td', {}, p.crew ? el('strong', {}, `${p.crew} on it`) : '—'),
        el('td', {}, String(p.quantity)), el('td', {}, p.date ? day(p.date) : ''), el('td', {}, time(p.start)), el('td', {}, time(p.end)), el('td', {}, p.note));
      tr.get = () => (box.checked ? p.id : null);
      tr.crew = () => (box.checked ? p.crew : 0);
      removeRows.push(tr);
    }

    const err = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const go = el('button', { class: 'btn btn-go', type: 'submit' }, 'Update Lasso');
    const cancel = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => open(r.id) }, 'Cancel');
    form.append(...[
      el('h3', {}, `Apply to Lasso (${ev.code || `event ${ev.id}`})`),
      el('p', { class: 'muted' }, 'Filled in from the changed request. Highlighted boxes differ from Lasso now (hover to see the Lasso value). Nothing changes in Lasso until you click Update Lasso.'),
      ev.archived ? el('p', { class: 'err' }, 'This event is archived in Lasso.') : null,
      field('Event name', name),
      el('div', { class: 'row' }, field('First day', begin), field('Last day', end)),
      el('div', { class: 'table-scroll' }, el('table', { class: 'pick lasso-lines apply-lines' },
        el('thead', {}, el('tr', {}, ['Lasso position', 'Crew', 'Qty', 'Date', 'Start', 'End', 'Note', ''].map((h) => el('th', {}, h)))),
        el('tbody', {}, keepRows, addRows, removeRows))),
      removeRows.length ? el('p', { class: 'hint' }, 'Red lines are no longer in the request and will be removed from Lasso. Untick Remove to keep one.') : null,
      err,
      el('div', { class: 'edit-actions' }, go, cancel)].filter((k) => k != null));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      const crewOff = removeRows.reduce((n, tr) => n + tr.crew(), 0);
      if (crewOff && !confirm(`${crewOff} scheduled crew ${crewOff === 1 ? 'is' : 'are'} on positions you are removing. Remove them anyway?`)) return;
      const body = {
        name: name.value, date_begin: begin.value, date_end: end.value,
        keep: keepRows.map((tr) => tr.get()), add: addRows.map((tr) => tr.get()),
        remove: removeRows.map((tr) => tr.get()).filter(Boolean), changes: changeIds,
      };
      go.disabled = true; go.textContent = 'Updating Lasso…';
      try {
        const out = await api(`/api/admin/requests/${r.id}/lasso/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        await load(); await open(r.id);
        if (out.warnings && out.warnings.length) alert(`Lasso was updated, but:\n\n${out.warnings.join('\n')}`);
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false;
        go.disabled = false; go.textContent = 'Update Lasso';
      }
    });
    return form;
  }

  $('filter').addEventListener('change', renderList);
  $('logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.href = '/login.html';
  });
  load().catch((e) => { $('state').textContent = e.message; });
})();
