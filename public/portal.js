(() => {
  let me = null;
  const loaded = {};

  // Tabs ------------------------------------------------------------------------
  const TABS = ['events', 'requests', 'documents', 'account'];
  function show(tab, focus) {
    if (!TABS.includes(tab)) tab = 'events';
    for (const t of TABS) {
      $(`tab-${t}`).setAttribute('aria-selected', String(t === tab));
      $(`tab-${t}`).tabIndex = t === tab ? 0 : -1;
      $(`p-${t}`).hidden = t !== tab;
    }
    if (focus) $(`tab-${tab}`).focus();
    if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
    if (!loaded[tab]) { loaded[tab] = true; ({ events: loadEvents, requests: loadRequests, documents: loadDocs })[tab]?.(); }
  }
  document.querySelectorAll('.tab').forEach((b) => {
    b.addEventListener('click', () => show(b.dataset.tab));
    b.addEventListener('keydown', (e) => {
      const i = TABS.indexOf(b.dataset.tab);
      if (e.key === 'ArrowRight') show(TABS[(i + 1) % TABS.length], true);
      if (e.key === 'ArrowLeft') show(TABS[(i + TABS.length - 1) % TABS.length], true);
    });
  });

  // Events ------------------------------------------------------------------------
  function crewTable(crew) {
    const byDay = new Map();
    for (const l of crew) { if (!byDay.has(l.date)) byDay.set(l.date, []); byDay.get(l.date).push(l); }
    return el('div', { class: 'crew-days' }, [...byDay].map(([day, lines]) => [
      el('h4', { text: `${fmtDate(day, true)} · ${lines.reduce((n, l) => n + l.qty, 0)} crew` }),
      el('ul', { class: 'crew-list' }, lines.map((l) => {
        const open = l.names ? Math.max(0, l.qty - l.names.length) : 0;
        return el('li', { class: 'crew-pos' },
          el('div', { class: 'crew-head' },
            el('span', { class: 'n', text: `${l.qty} ×` }),
            el('span', { class: 'p', text: l.position }),
            el('span', { class: 't', text: l.start ? `${fmtTime(l.start)}${l.end ? ` – ${fmtTime(l.end)}` : ''}` : '' })),
          l.names ? el('ul', { class: 'crew-people' },
            l.names.map((name) => el('li', { text: name })),
            Array.from({ length: open }, () => el('li', { class: 'open', text: l.names.length ? 'Open spot' : 'Crew being scheduled' }))) : null);
      })),
    ]));
  }
  // "Change this request" (or the call-us note in the last week) for a booked request.
  function changeControl(r, fromEvents) {
    if (!r || !r.editable) return null;
    if (r.change_locked) {
      return el('div', { class: 'card-actions' },
        el('p', { class: 'locked-note' }, 'Changes can not be made here within a week of the event. Please call ',
          el('a', { href: `tel:+1${String(r.change_phone).replace(/\D/g, '')}`, text: r.change_phone }), '.'));
    }
    return el('div', { class: 'card-actions' },
      el('button', { class: 'btn btn-quiet', type: 'button', text: fromEvents ? 'Change request' : 'Change this request', onclick: () => {
        if (fromEvents) show('requests');
        startForm(r); reqView('form'); $('event_name').focus();
      } }),
      el('p', { class: 'hint', text: 'Changes can be made here until one week before the event.' }));
  }
  let requestForEvent = new Map();
  function changesSent(r) {
    if (!r || !(r.changes || []).length) return null;
    return el('details', { class: 'changes-sent' },
      el('summary', { text: `Your changes (${r.changes.length}${r.changes.some((c) => c.status === 'pending') ? ', being reviewed' : ''})` }),
      el('ul', {}, r.changes.map((c) => el('li', {},
        el('p', { class: 'meta', text: `${fmtWhen(c.created_at)} · ${c.status === 'pending' ? 'Being reviewed by O Double G' : 'Done'}` }),
        el('ul', {}, c.summary.map((l) => el('li', { text: l })))))));
  }
  // A booked request that is in Lasso lives on the Booked events tab instead (2026-12-12).
  const onEventsTab = (r) => r.status === 'Booked' && !!r.lasso_event_id;

  function eventCard(e) {
    const v = e.venue;
    const where = v ? [v.name, [v.city, v.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : '';
    const total = new Map();
    for (const l of e.crew) total.set(l.date, (total.get(l.date) || 0) + l.qty);
    const peak = Math.max(0, ...total.values());
    return el('li', { class: `card${e.status === 'Completed' ? '' : ' upcoming'}` },
      el('div', { class: 'card-top' },
        el('div', {}, el('h3', { text: e.name }), el('p', { class: 'meta', text: [fmtRange(e.date_begin, e.date_end), where].filter(Boolean).join(' · ') })),
        el('span', { class: `badge ${e.status}`, text: e.status })),
      e.crew.length
        ? el('details', { open: e.status !== 'Completed' && e.crew.length <= 12 },
          el('summary', { text: `Crew schedule (up to ${peak} on a day)` }), crewTable(e.crew))
        : el('p', { class: 'meta', text: 'Crew schedule coming soon.' }),
      el('p', { class: 'meta', text: `Event ${e.code}` }),
      changesSent(requestForEvent.get(e.id)),
      e.status === 'Completed' ? null : changeControl(requestForEvent.get(e.id), true));
  }
  async function loadEvents() {
    const box = $('events');
    try {
      // Booked requests linked to these Lasso events get a change button on the event.
      const [out, reqs] = await Promise.all([api('GET', '/api/events'), api('GET', '/api/requests').catch(() => null)]);
      requestForEvent = new Map(((reqs && reqs.requests) || []).filter((r) => r.lasso_event_id).map((r) => [r.lasso_event_id, r]));
      if (reqs) last = reqs.last;
      if (!out.linked || !out.events.length) {
        box.replaceChildren(el('div', { class: 'empty' },
          el('p', { text: out.linked ? 'No booked events yet.' : 'Your booked events will show here once O Double G links your account.' }),
          el('p', { text: 'Need crew for an event? Send a labor request and we\'ll get back to you.' })));
        return;
      }
      const up = out.events.filter((e) => e.status !== 'Completed');
      const past = out.events.filter((e) => e.status === 'Completed');
      box.replaceChildren(
        el('h3', { class: 'section-label', text: `Upcoming (${up.length})` }),
        up.length ? el('ul', { class: 'cards' }, up.map(eventCard)) : el('div', { class: 'empty' }, el('p', { text: 'No upcoming events booked right now.' })),
        past.length ? el('h3', { class: 'section-label', text: `Past (${past.length})` }) : null,
        past.length ? el('ul', { class: 'cards' }, past.map(eventCard)) : null,
      );
    } catch (err) {
      box.replaceChildren(el('p', { class: 'form-error', text: err.message }));
      loaded.events = false;
    }
  }

  // Requests ----------------------------------------------------------------------
  const STATUS_TEXT = {
    New: 'Received. We\'re checking availability.',
    Quoted: 'We\'ve sent you a quote.',
    Booked: 'Booked. Your crew is confirmed.',
    Declined: 'We couldn\'t staff this one.',
    Closed: 'Closed.',
  };
  let last = null;
  function requestCard(r) {
    const people = r.people;
    return el('li', { class: `card${['New', 'Quoted', 'Booked'].includes(r.status) ? ' upcoming' : ''}` },
      el('div', { class: 'card-top' },
        el('div', {}, el('h3', { text: r.event_name }),
          el('p', { class: 'meta', text: [fmtRange(r.start_date, r.end_date), r.venue, r.city_state].filter(Boolean).join(' · ') })),
        el('span', { class: `badge ${r.status}`, text: r.status })),
      el('p', { class: 'meta', text: `${STATUS_TEXT[r.status] || ''} ${r.ref} · sent ${fmtWhen(r.created_at)} by ${r.name} · ${people} ${people === 1 ? 'person' : 'people'}` }),
      el('details', {}, el('summary', { text: 'Crew requested' }),
        crewTable(r.crew.map((c) => ({ date: c.work_date, qty: c.qty, position: c.position + (c.details ? ` (${c.details})` : ''), start: c.call_time, end: '' })))),
      changesSent(r),
      changeControl(r, false));
  }
  async function loadRequests() {
    const box = $('requests');
    try {
      const out = await api('GET', '/api/requests');
      last = out.last;
      const shown = out.requests.filter((r) => !onEventsTab(r));
      const moved = out.requests.length - shown.length;
      const movedNote = moved ? el('p', { class: 'meta moved-note' }, `${moved} booked ${moved === 1 ? 'request is' : 'requests are'} on the `,
        el('a', { href: '#events', text: 'Booked events', onclick: (ev) => { ev.preventDefault(); show('events'); } }), ' tab, where you can see your crew and make changes.') : null;
      box.replaceChildren(...[shown.length
        ? el('ul', { class: 'cards' }, shown.map(requestCard))
        : el('div', { class: 'empty' }, el('p', { text: moved ? 'No open requests. Use "Request labor" to tell us about your next event.' : 'No requests yet. Use "Request labor" to tell us about your next event.' })), movedNote].filter(Boolean));
    } catch (err) {
      box.replaceChildren(el('p', { class: 'form-error', text: err.message }));
      loaded.requests = false;
    }
  }

  function reqView(which) {
    $('req-list-view').hidden = which !== 'list';
    $('req-form-view').hidden = which !== 'form';
    $('req-done-view').hidden = which !== 'done';
    window.scrollTo(0, 0);
  }
  $('new-req').addEventListener('click', () => { startForm(); reqView('form'); $('event_name').focus(); });
  let editing = null; // the booked request being changed, or null for a new one
  $('back-list').addEventListener('click', () => reqView('list'));
  let backToEvents = false;
  $('done-back').addEventListener('click', () => {
    reqView('list');
    if (backToEvents) { loaded.events = false; show('events'); } else loadRequests();
  });

  // The form works like requests.odoubleg.com's, with the contact filled in.
  const FIELDS = ['event_name', 'venue', 'address', 'city_state', 'start_date', 'end_date', 'onsite_contact', 'notes', 'name', 'company', 'phone'];
  const crewList = $('crew');
  let seq = 0;
  let positionsLoaded = false;
  function startForm(r) {
    editing = r || null;
    $('form').reset();
    crewList.replaceChildren();
    $('email').value = me.email;
    if (r) {
      FIELDS.forEach((f) => { $(f).value = r[f] == null ? '' : r[f]; });
      for (const c of r.crew) {
        const li = addLine();
        li.querySelector('.pos').value = c.position;
        li.querySelector('.qty').value = c.qty;
        li.querySelector('.date').value = c.work_date;
        li.querySelector('.time').value = c.call_time || '';
        li.querySelector('.hrs').value = c.hours == null ? '' : c.hours;
        li.querySelector('.det').value = c.details || '';
      }
      if (!r.crew.length) addLine();
      refresh();
    } else {
      addLine();
      $('name').value = (last && last.name) || me.name;
      $('company').value = (last && last.company) || me.client;
      $('phone').value = (last && last.phone) || me.phone || '';
      $('onsite_contact').value = (last && last.onsite_contact) || '';
    }
    $('form-title').textContent = r ? `Change booked request ${r.ref}` : 'Request labor';
    $('form-intro').textContent = r
      ? 'Change anything below and send. We\'ll get an email with exactly what changed, review it and update your crew schedule. You\'ll get an email confirming we received it.'
      : 'Tell us about your event and the crew you need. We\'ll confirm availability and send a quote. Nothing is booked until we confirm.';
    $('send').textContent = r ? 'Send changes' : 'Send request';
    $('form-foot').textContent = r ? 'Changes to crew numbers or times may change your quote.' : 'This is a request, not a booking. We\'ll confirm availability and price.';
    showErrors({});
    $('form-error').hidden = true;
    if (!positionsLoaded) {
      positionsLoaded = true;
      api('GET', '/api/positions').then((groups) => {
        const all = Object.values(groups || {}).flat();
        $('positions').replaceChildren(...all.map((p) => el('option', { value: p })));
      }).catch(() => { positionsLoaded = false; });
    }
  }
  function addLine(from) {
    const n = ++seq;
    const li = el('li', { class: 'crew-line' });
    li.innerHTML = `
      <div class="crew-grid">
        <div class="field c-pos"><label for="pos-${n}">Position</label><input id="pos-${n}" class="pos" list="positions" maxlength="120" autocomplete="off" placeholder="e.g. Stage Hand"></div>
        <div class="field c-qty"><label for="qty-${n}">How many</label><input id="qty-${n}" class="qty" type="number" min="1" max="500" value="1" inputmode="numeric"></div>
        <div class="field c-date"><label for="date-${n}">Date</label><input id="date-${n}" class="date" type="date"></div>
        <div class="field c-time"><label for="time-${n}">Call time</label><input id="time-${n}" class="time" type="time"></div>
        <div class="field c-hrs"><label for="hrs-${n}">Est. hours</label><input id="hrs-${n}" class="hrs" type="number" min="0.5" max="24" step="0.5" inputmode="decimal"></div>
        <div class="field c-det"><label for="det-${n}">Details</label><input id="det-${n}" class="det" maxlength="500" placeholder="Optional: load-in, show call, certifications"></div>
      </div>
      <button class="x line-x" type="button" aria-label="Remove this line">×</button>`;
    li.querySelector('.date').value = (from && from.querySelector('.date').value) || $('start_date').value || '';
    if (from) li.querySelector('.time').value = from.querySelector('.time').value;
    li.querySelector('.line-x').addEventListener('click', () => { li.remove(); if (!crewList.children.length) addLine(); refresh(); });
    li.addEventListener('input', refresh);
    crewList.append(li);
    refresh();
    return li;
  }
  function refresh() {
    const lines = [...crewList.children];
    lines.forEach((li) => { li.querySelector('.line-x').hidden = lines.length === 1; });
    const people = lines.reduce((s, li) => s + (Number(li.querySelector('.qty').value) || 0), 0);
    $('crew-total').textContent = people ? `${people} ${people === 1 ? 'person' : 'people'} requested` : '';
  }
  $('add-line').addEventListener('click', () => addLine(crewList.lastElementChild).querySelector('.pos').focus());
  $('start_date').addEventListener('change', () => {
    if (!$('end_date').value || $('end_date').value < $('start_date').value) $('end_date').value = $('start_date').value;
    crewList.querySelectorAll('.date').forEach((d) => { if (!d.value) d.value = $('start_date').value; });
  });
  function showErrors(fields) {
    FIELDS.forEach((f) => {
      const input = $(f);
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      const old = $(`err-${f}`);
      if (old) old.remove();
      if (fields[f]) {
        input.setAttribute('aria-invalid', 'true');
        const p = el('p', { id: `err-${f}`, class: 'err', text: fields[f] });
        input.setAttribute('aria-describedby', p.id);
        input.after(p);
      }
    });
    $('err-crew').hidden = !fields.crew;
    $('err-crew').textContent = fields.crew || '';
    const first = FIELDS.find((f) => fields[f]);
    if (first) $(first).focus();
    else if (fields.crew) $('err-crew').focus();
  }
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('form-error').hidden = true;
    const body = Object.fromEntries(FIELDS.map((f) => [f, $(f).value]));
    body.crew = [...crewList.children].map((li) => ({
      position: li.querySelector('.pos').value,
      qty: Number(li.querySelector('.qty').value),
      work_date: li.querySelector('.date').value,
      call_time: li.querySelector('.time').value,
      hours: li.querySelector('.hrs').value,
      details: li.querySelector('.det').value,
    })).filter((c) => c.position.trim() || c.details.trim() || c.call_time || c.hours);
    $('send').disabled = true;
    $('send').textContent = 'Sending…';
    const was = editing;
    try {
      const out = was ? await api('PUT', `/api/requests/${encodeURIComponent(was.ref)}`, body) : await api('POST', '/api/requests', body);
      showErrors({});
      $('done-ref').textContent = out.ref;
      $('done-title').textContent = was ? 'Changes sent' : 'Request sent';
      $('done-text').textContent = was
        ? 'O Double G has your changes and will update your crew schedule. We emailed you a copy of what changed.'
        : 'We have your request and will be in touch about availability and price. You can follow it on the Labor requests tab.';
      $('done-changes').replaceChildren(...(was ? (out.changes || []).map((c) => el('li', { text: c })) : []));
      $('done-changes').hidden = !was;
      backToEvents = !!(was && onEventsTab(was));
      $('done-back').textContent = backToEvents ? 'Back to booked events' : 'See my requests';
      loaded.events = false;
      editing = null;
      reqView('done');
      document.querySelector('#req-done-view h2').focus();
      loaded.requests = false;
    } catch (err) {
      showErrors((err.data && err.data.fields) || {});
      showError($('form-error'), err.message);
    } finally {
      $('send').disabled = false;
      $('send').textContent = editing ? 'Send changes' : 'Send request';
    }
  });

  // Documents ---------------------------------------------------------------------
  async function loadDocs() {
    const box = $('documents');
    try {
      const docs = await api('GET', '/api/documents');
      if (!docs.length) { box.replaceChildren(el('div', { class: 'empty' }, el('p', { text: 'No documents yet. Files O Double G shares with you will show here.' }))); return; }
      box.replaceChildren(el('ul', { class: 'docs' }, docs.map((d) => el('li', { class: 'doc' },
        el('div', {}, el('span', { class: 'doc-name', text: d.title }),
          el('span', { class: 'doc-meta', text: [d.category, d.filename.split('.').pop().toUpperCase(), fmtSize(d.size), `added ${fmtWhen(d.created_at)}`].filter(Boolean).join(' · ') })),
        el('a', { class: 'btn btn-quiet', href: `/api/documents/${d.id}/download`, 'aria-label': `Download ${d.title}`, text: 'Download' })))));
    } catch (err) {
      box.replaceChildren(el('p', { class: 'form-error', text: err.message }));
      loaded.documents = false;
    }
  }

  // Account -----------------------------------------------------------------------
  $('pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError($('pw-err'), '');
    $('pw-ok').hidden = true;
    if ($('pw-new').value !== $('pw-new2').value) return showError($('pw-err'), 'The two new passwords don\'t match.');
    $('pw-go').disabled = true;
    try {
      await api('POST', '/api/password', { current: $('pw-current').value, password: $('pw-new').value });
      $('pw').reset();
      $('pw-ok').hidden = false;
    } catch (err) { showError($('pw-err'), err.message); } finally { $('pw-go').disabled = false; }
  });
  $('logout').addEventListener('click', async () => { await api('POST', '/api/logout').catch(() => {}); location.href = '/login'; });

  // Start ------------------------------------------------------------------------
  api('GET', '/api/me').then((m) => {
    me = m;
    $('who-name').textContent = m.name;
    $('who-client').textContent = m.client;
    $('acct-name').textContent = m.name;
    $('acct-email').textContent = m.email;
    $('pw-user').value = m.email;
    $('acct-client').textContent = m.client;
    show(location.hash.slice(1) || 'events');
  }).catch(() => {});
})();
