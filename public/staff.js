(() => {
  let me = null;
  let lassoClients = null;
  let current = null;

  async function lassoList() {
    if (!lassoClients) lassoClients = await api('GET', '/api/staff/lasso-clients').catch(() => []);
    return lassoClients;
  }
  const lassoName = (id) => (lassoClients || []).find((c) => c.id === id)?.name;

  async function loadClients(selectId) {
    const list = await api('GET', '/api/staff/clients');
    $('no-clients').hidden = list.length > 0;
    $('clients').replaceChildren(...list.map((c) => el('li', {},
      el('button', { type: 'button', 'aria-current': String(c.id === current), onclick: () => openClient(c.id) },
        el('span', { class: 'req-title' }, el('span', { text: c.name }),
          el('span', { class: 'badge', text: `${c.logins} login${c.logins === 1 ? '' : 's'}` })),
        el('span', { class: 'req-sub', text: [c.lasso_client_id ? 'Linked to Lasso' : 'Not linked to Lasso', c.documents ? `${c.documents} document${c.documents === 1 ? '' : 's'}` : null, c.last_login ? `last sign-in ${fmtWhen(c.last_login)}` : null].filter(Boolean).join(' · ') })))));
    if (selectId) openClient(selectId);
  }

  function lassoSelect(id, value) {
    const sel = el('select', { id }, el('option', { value: '', text: '— Not linked (no booked events shown) —' }));
    lassoList().then((list) => {
      sel.append(...list.map((c) => el('option', { value: c.id, text: c.name, selected: c.id === value })));
      if (value && !list.some((c) => c.id === value)) sel.append(el('option', { value, text: `Lasso client ${value}`, selected: true }));
    });
    return sel;
  }

  // Add / edit a client.
  function clientForm(c) {
    const err = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const f = el('form', { class: 'detail', novalidate: true },
      el('h2', { text: c ? 'Edit client' : 'Add client' }),
      el('div', { class: 'field' }, el('label', { for: 'c-name', text: 'Client name' }), el('input', { id: 'c-name', maxlength: 160, value: c ? c.name : '' })),
      el('div', { class: 'field' }, el('label', { for: 'c-lasso', text: 'Lasso client' }),
        el('p', { class: 'hint', text: 'Their Lasso events show on the Booked events tab.' }), lassoSelect('c-lasso', c && c.lasso_client_id)),
      el('div', { class: 'field' }, el('label', { for: 'c-notes', text: 'Staff notes' }), el('p', { class: 'hint', text: 'Only staff see these.' }),
        el('textarea', { id: 'c-notes', rows: 3, maxlength: 2000 }, c ? c.notes : '')),
      err,
      el('div', { class: 'save-row' }, el('button', { class: 'btn btn-go', type: 'submit', text: c ? 'Save' : 'Add client' }),
        el('button', { class: 'btn btn-quiet', type: 'button', text: 'Cancel', onclick: () => (c ? openClient(c.id) : $('detail').replaceChildren(el('div', { class: 'empty' }, el('p', { text: 'Pick a client, or add one.' })))) })));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { name: $('c-name').value, lasso_client_id: $('c-lasso').value, notes: $('c-notes').value };
      try {
        if (c) { await api('PUT', `/api/staff/clients/${c.id}`, body); loadClients(c.id); } else {
          const out = await api('POST', '/api/staff/clients', body);
          current = out.id;
          loadClients(out.id);
        }
      } catch (ex) { showError(err, ex.message); }
    });
    $('detail').replaceChildren(f);
    $('c-name').focus();
  }
  $('add-client').addEventListener('click', () => { current = null; loadClients(); lassoList(); clientForm(null); });

  function linkBox(out, who) {
    const input = el('input', { value: out.url, readonly: true, 'aria-label': 'Set-password link' });
    const copy = el('button', { type: 'button', class: 'small-btn', text: 'Copy link' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(out.url); } catch { input.select(); document.execCommand('copy'); }
      copy.textContent = 'Copied';
    });
    return el('div', { class: 'link-out', role: 'status' },
      el('p', { class: 'link-text', text: out.emailed
        ? `Emailed ${who} a link to choose their password. You can also copy it here. It works for ${out.days} day${out.days === 1 ? '' : 's'}, once.`
        : `${out.email_error ? `${out.email_error} ` : ''}Send this link to ${who}. They use it to choose their password. It works for ${out.days} day${out.days === 1 ? '' : 's'}, once.` }),
      input, copy);
  }

  async function openClient(id) {
    current = id;
    document.querySelectorAll('#clients button').forEach((b) => b.setAttribute('aria-current', 'false'));
    let c;
    try { c = await api('GET', `/api/staff/clients/${id}`); } catch (e) { $('detail').replaceChildren(el('p', { class: 'form-error', text: e.message })); return; }
    await lassoList();
    loadClients();
    const linkSlot = el('div');

    // Logins
    const usersTable = c.users.length ? el('table', { class: 'users' },
      el('thead', {}, el('tr', {}, el('th', { text: 'Name' }), el('th', { text: 'Email' }), el('th', { text: 'Status' }), el('th', { text: '' }))),
      el('tbody', {}, c.users.map((u) => el('tr', {},
        el('td', { class: u.active ? '' : 'off', text: `${u.name}${u.phone ? ` · ${u.phone}` : ''}` }),
        el('td', { class: u.active ? '' : 'off', text: u.email }),
        el('td', { text: !u.active ? 'Turned off' : u.has_password ? (u.last_login_at ? `Last in ${fmtWhen(u.last_login_at)}` : 'Password set') : 'Hasn\'t set a password' }),
        el('td', {},
          u.active ? el('button', { type: 'button', class: 'small-btn', text: u.has_password ? 'Reset link' : 'New link', onclick: async () => {
            // OK emails the link; Cancel only shows it here to copy.
            const send = me.client_mail && confirm(`Email ${u.name} (${u.email}) a link to ${u.has_password ? 'choose a new' : 'choose their'} password?\n\nOK = email it to them now\nCancel = just make the link so you can copy it`);
            try { linkSlot.replaceChildren(linkBox(await api('POST', `/api/staff/users/${u.id}/link`, { send_email: send }), u.name)); } catch (e) { alert(e.message); }
          } }) : null,
          el('button', { type: 'button', class: 'small-btn', text: u.active ? 'Turn off' : 'Turn on', onclick: async () => {
            if (u.active && !confirm(`Turn off ${u.email}? They're signed out and can't sign in until you turn it back on.`)) return;
            await api('PUT', `/api/staff/users/${u.id}`, { active: !u.active }).catch((e) => alert(e.message));
            openClient(id);
          } }),
          el('button', { type: 'button', class: 'small-btn danger', text: 'Delete', onclick: async () => {
            if (!confirm(`Delete the login for ${u.email}? Their past labor requests stay.`)) return;
            await api('DELETE', `/api/staff/users/${u.id}`).catch((e) => alert(e.message));
            openClient(id);
          } })))))) : el('p', { class: 'muted', text: 'No logins yet.' });

    const uErr = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const addUser = el('form', { class: 'box', novalidate: true },
      el('h3', { text: 'Add a login' }),
      el('div', { class: 'row' },
        el('div', { class: 'field' }, el('label', { for: 'u-name', text: 'Name' }), el('input', { id: 'u-name', maxlength: 120 })),
        el('div', { class: 'field' }, el('label', { for: 'u-email', text: 'Email' }), el('input', { id: 'u-email', type: 'email', maxlength: 200 }))),
      el('div', { class: 'field' }, el('label', { for: 'u-phone', text: 'Phone (optional)' }), el('input', { id: 'u-phone', type: 'tel', maxlength: 40 })),
      me.client_mail ? el('label', { class: 'check' }, el('input', { id: 'u-send', type: 'checkbox', checked: true }), 'Email them a welcome with a link to choose their password') : null,
      uErr,
      el('button', { class: 'btn btn-go', type: 'submit', text: 'Add login' }));
    addUser.addEventListener('submit', async (e) => {
      e.preventDefault();
      showError(uErr, '');
      try {
        const name = $('u-name').value;
        const out = await api('POST', `/api/staff/clients/${id}/users`, { name, email: $('u-email').value, phone: $('u-phone').value, send_email: $('u-send') ? $('u-send').checked : false });
        await openClient(id);
        $('link-slot').replaceChildren(linkBox(out, name));
        $('link-slot').scrollIntoView({ block: 'nearest' });
      } catch (ex) { showError(uErr, ex.message); }
    });

    // Documents
    const dErr = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const upload = el('form', { class: 'box', novalidate: true },
      el('h3', { text: 'Add a document' }),
      el('div', { class: 'field' }, el('label', { for: 'd-file', text: 'File' }), el('p', { class: 'hint', text: 'PDF, Word, Excel, CSV, text, JPG, PNG or ZIP, up to 50 MB.' }),
        el('input', { id: 'd-file', type: 'file', accept: '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.zip' })),
      el('div', { class: 'row' },
        el('div', { class: 'field' }, el('label', { for: 'd-title', text: 'Title (optional)' }), el('input', { id: 'd-title', maxlength: 200, placeholder: 'Uses the file name if blank' })),
        el('div', { class: 'field' }, el('label', { for: 'd-cat', text: 'Type' }),
          el('select', { id: 'd-cat', class: 'full' }, ['Quote', 'Contract', 'Invoice', 'Schedule', 'Insurance', 'Other'].map((t) => el('option', { text: t }))))),
      dErr,
      el('button', { id: 'd-go', class: 'btn btn-go', type: 'submit', text: 'Upload' }));
    upload.addEventListener('submit', async (e) => {
      e.preventDefault();
      showError(dErr, '');
      const file = $('d-file').files[0];
      if (!file) return showError(dErr, 'Choose a file.');
      const fd = new FormData();
      fd.append('title', $('d-title').value);
      fd.append('category', $('d-cat').value);
      fd.append('file', file);
      $('d-go').disabled = true;
      $('d-go').textContent = 'Uploading…';
      try { await api('POST', `/api/staff/clients/${id}/documents`, fd); openClient(id); } catch (ex) { showError(dErr, ex.message); $('d-go').disabled = false; $('d-go').textContent = 'Upload'; }
    });
    const docs = c.documents.length ? el('ul', { class: 'docs' }, c.documents.map((d) => el('li', { class: 'doc' },
      el('div', {}, el('span', { class: 'doc-name', text: d.title }),
        el('span', { class: 'doc-meta', text: [d.category, d.filename, fmtSize(d.size), `added ${fmtWhen(d.created_at)} by ${d.uploaded_by}`].filter(Boolean).join(' · ') })),
      el('div', { class: 'doc-actions' },
        el('a', { class: 'small-btn', href: `/api/staff/documents/${d.id}/download`, text: 'Open' }),
        el('button', { type: 'button', class: 'small-btn danger', text: 'Delete', onclick: async () => {
          if (!confirm(`Delete "${d.title}"? The client can no longer download it.`)) return;
          await api('DELETE', `/api/staff/documents/${d.id}`).catch((ex) => alert(ex.message));
          openClient(id);
        } }))))) : el('p', { class: 'muted', text: 'No documents yet.' });

    linkSlot.id = 'link-slot';
    $('detail').replaceChildren(el('div', { class: 'detail' },
      el('div', { class: 'head-row' },
        el('div', {}, el('h2', { text: c.name }),
          el('p', { class: 'muted', text: c.lasso_client_id ? `Lasso: ${lassoName(c.lasso_client_id) || `client ${c.lasso_client_id}`} (booked events shown)` : 'Not linked to Lasso, so no booked events are shown.' })),
        el('button', { type: 'button', class: 'small-btn', text: 'Edit', onclick: () => clientForm(c) })),
      c.notes ? el('p', { class: 'pre muted', text: c.notes }) : null,
      el('h3', { text: 'Logins' }), usersTable, linkSlot, addUser,
      el('h3', { text: 'Documents' }), docs, upload,
      el('h3', { text: 'Labor requests' }),
      el('p', { class: 'muted' }, 'Requests from this client are in the ', el('a', { href: 'https://requests.odoubleg.com/admin', target: '_blank', rel: 'noopener', text: 'labor request inbox' }), ', tagged "Client portal".'),
      el('h3', { text: 'Activity' }),
      c.activity.length ? el('ul', { class: 'log' }, c.activity.map((a) => el('li', {}, el('time', { text: fmtWhen(a.at) }), `${a.who}: ${a.action}`))) : el('p', { class: 'muted', text: 'Nothing yet.' }),
      el('button', { type: 'button', class: 'btn-del', text: 'Delete this client', onclick: async () => {
        if (!confirm(`Delete ${c.name}, its ${c.users.length} login(s) and ${c.documents.length} document(s)? This can't be undone. Their labor requests stay in the inbox.`)) return;
        await api('DELETE', `/api/staff/clients/${id}`).catch((ex) => alert(ex.message));
        current = null;
        $('detail').replaceChildren(el('div', { class: 'empty' }, el('p', { text: 'Client deleted.' })));
        loadClients();
      } })));
  }

  $('logout').addEventListener('click', async () => { await api('POST', '/api/staff/logout').catch(() => {}); location.href = '/staff/login'; });

  api('GET', '/api/staff/me').then((m) => {
    me = m;
    $('me').textContent = m.name;
    $('mail-note').hidden = m.client_mail;
    loadClients();
  }).catch(() => {});
})();
