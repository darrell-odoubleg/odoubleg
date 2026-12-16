// Website editor for odoubleg.com (O Double G staff). Pages are lists of blocks; each block
// type has the fields below (the server keeps the same list and drops anything else).
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  async function api(method, url, body) {
    const opt = { method, headers: {} };
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(url, opt);
    if (r.status === 401 && url.startsWith('/api/admin')) {
      await r.text().catch(() => '');
      showLogin(state ? 'You were signed out after 30 minutes without activity. Sign in again; unsaved changes on this page are still here.' : '');
      throw new Error('Not signed in');
    }
    const ct = r.headers.get('content-type') || '';
    const j = ct.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw new Error((j && j.error) || `Error ${r.status}`);
    return j;
  }
  let toastTimer;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = `toast${bad ? ' bad' : ''}`; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), bad ? 7000 : 3000);
  }
  const when = (t) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

  // ---------- block types ----------
  const T = (label, extra) => ({ k: 'str', label, ...extra });
  const A = (label, extra) => ({ k: 'area', label, ...extra });
  const R = (label) => ({ k: 'rich', label });
  const I = (label) => ({ k: 'img', label });
  const S = (label, options) => ({ k: 'select', label, options });
  const B = (label) => ({ k: 'bool', label });
  const L = (label, fields, one, title) => ({ k: 'list', label, fields, one, title });
  const ICON = () => ({ k: 'icon', label: 'Icon' });
  const LINK = (label) => T(label || 'Link (e.g. /services/#audio, /contact/ or https://…)');
  const TYPES = {
    hero: { name: 'Home page top (stage, logo, title)', fields: { heading: T('Big title'), subheading: T('Line under the title'), tagline: T('Tagline (separate parts with ·)'), text: T('Short sentence'), button1_label: T('First button text'), button1_link: LINK('First button link'), button2_label: T('Second button text'), button2_link: LINK('Second button link') } },
    page_head: { name: 'Page top (stage + title)', fields: { kicker: T('Small line above the title (optional)'), heading: T('Page title'), subheading: T('Line under the title'), image: I('Background photo (optional, shown dimmed)') } },
    heading: { name: 'Heading', fields: { kicker: T('Small line above (optional)'), text: T('Heading text'), align: S('Alignment', [['', 'Centered'], ['left', 'Left']]) } },
    text: { name: 'Text', fields: { html: R('Text'), align: S('Alignment', [['left', 'Left'], ['center', 'Centered']]), big: B('Larger text (an introduction)') } },
    cards: { name: 'Service cards with icons', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), intro: A('Line under the heading'), items: L('Cards', { icon: ICON(), title: T('Title'), text: A('Text'), link: LINK() }, 'card', 'title') } },
    split: { name: 'Photo beside text', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), html: R('Text'), image: I('Photo'), image_alt: T('Photo description (for screen readers and Google)'), flip: B('Photo on the right'), button_label: T('Button text (optional)'), button_link: LINK('Button link') } },
    points: { name: 'Points with icons', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), intro: A('Line under the heading'), items: L('Points', { icon: ICON(), title: T('Title'), text: A('Text') }, 'point', 'title') } },
    stats: { name: 'Big numbers (count up)', fields: { items: L('Numbers', { number: T('Number (e.g. 300)'), suffix: T('After the number (e.g. +)'), label: T('Label') }, 'number', 'label') } },
    bars: { name: 'Percentage bars', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), items: L('Bars', { label: T('Label'), percent: { k: 'str', label: 'Percent (0-100)' } }, 'bar', 'label') } },
    list: { name: 'List with check marks', note: 'One item per line. Write "Title – text" (with a dash) to make the title bold.', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), intro: A('Line under the heading'), columns: B('Two columns'), items: { k: 'lines', label: 'Items (one per line)' } } },
    service: { name: 'Service category (Services page)', note: 'Each group is a box; its lines are the equipment and services. Write "Name – description" to make the name bold. The address part is used in links like /services/#audio.', fields: { anchor: T('Address part (e.g. audio)'), icon: ICON(), kicker: T('Small line above (optional)'), heading: T('Heading'), text: A('Introduction'), image: I('Photo'), image_alt: T('Photo description'), groups: L('Groups', { title: T('Group title'), items: { k: 'lines', label: 'Lines (one per line)' } }, 'group', 'title') } },
    gallery: { name: 'Photo grid', fields: { kicker: T('Small line above (optional)'), heading: T('Heading (optional)'), images: L('Photos', { src: I('Photo'), alt: T('Photo description'), caption: T('Caption (optional)') }, 'photo', 'alt') } },
    cta: { name: 'Call-to-action band (Call + Email)', note: 'The phone number comes from the Business info tab. Leave the button empty for "Email us" (goes to the contact page).', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), text: A('Text'), button_label: T('Second button text (optional)'), button_link: LINK('Second button link') } },
    links: { name: 'Link boxes (client portal, labor requests…)', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), items: L('Links', { icon: ICON(), title: T('Title'), text: T('Text'), link: LINK() }, 'link', 'title') } },
    crew_app: { name: 'Crew app steps (Lasso)', note: 'App store, register and help links are on the Business info tab.', fields: { kicker: T('Small line above (optional)'), heading: T('Heading'), image: I('Banner picture'), image_alt: T('Banner description'), text: R('Text') } },
    contact: { name: 'Contact details + form', note: 'Messages are emailed to requests@odoubleg.com and kept on the Messages tab.', fields: { kicker: T('Small line above (optional)'), heading: T('Title'), text: R('Text'), topics: { k: 'lines', label: '"What can we help with?" choices (one per line; empty = standard list)' } } },
    apply: { name: 'Crew application form', note: 'Applications are emailed to requests@odoubleg.com and kept on the Messages tab. The form never asks for SSN or birth date.', fields: { kicker: T('Small line above (optional)'), heading: T('Title'), text: R('Text'), positions: { k: 'lines', label: 'Work choices (one per line; empty = standard list)' } } },
  };
  const EMPTY = { list: [], lines: [], bool: false, select: null };

  let state = null;
  let current = null; // { slug, page, dirty }

  // ---------- sign-in ----------
  function showLogin(msg) {
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('#login-err').textContent = msg || '';
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-err').textContent = '';
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('#email').value, password: $('#password').value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { $('#login-err').textContent = j.error || 'Could not sign in'; return; }
    $('#password').value = '';
    boot();
  });
  $('#logout').addEventListener('click', async () => {
    if (current && current.dirty && !confirm('You have unsaved changes. Sign out anyway?')) return;
    await fetch('/api/logout', { method: 'POST' });
    current = null; state = null;
    showLogin('');
  });

  async function boot() {
    try { state = await api('GET', '/api/admin/state'); } catch { return; }
    $('#login').hidden = true;
    $('#app').hidden = false;
    $('#who').textContent = state.me.name;
    if (current) { const ed = $('.editor-wrap'); if (ed) return drawEditorAgain(); }
    show(location.hash.slice(1) || 'pages');
  }
  function drawEditorAgain() { const ed = $('.editor-wrap'); if (ed && current) { ed.innerHTML = ''; openPage(current.slug, ed); } }

  // ---------- tabs ----------
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => {
    if (current && current.dirty && b.dataset.tab !== 'pages' && !confirm('You have unsaved changes on this page. Leave without saving?')) return;
    if (b.dataset.tab !== 'pages') current = null;
    if (location.hash === `#${b.dataset.tab}`) show(b.dataset.tab); else location.hash = b.dataset.tab;
  }));
  addEventListener('beforeunload', (e) => { if (current && current.dirty) { e.preventDefault(); e.returnValue = ''; } });
  function show(tab) {
    const [name, arg] = tab.split('/');
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    const v = $('#view');
    v.innerHTML = '';
    if (name !== 'pages' || !arg) scrollTo(0, 0);
    ({ pages: pagesTab, business: businessTab, photos: photosTab, messages: messagesTab, activity: activityTab }[name] || pagesTab)(v, arg);
  }

  // ---------- Pages ----------
  function pagesTab(v, arg) {
    const pages = [...state.pages];
    const slug = arg === undefined ? (current ? current.slug : '') : arg === 'home' ? '' : arg;
    const list = h('div', { class: 'page-list' }, pages.map((p) => h('button', {
      class: p.slug === slug ? 'on' : '', text: p.name,
      onclick: () => {
        if (current && current.dirty && current.slug !== p.slug && !confirm('You have unsaved changes on this page. Leave without saving?')) return;
        current = null;
        location.hash = `pages/${p.slug || 'home'}`;
      },
    })));
    const ed = h('div', { class: 'editor-wrap' }, h('p', { class: 'muted', text: 'Loading…' }));
    v.append(h('div', { class: 'pages-layout' }, list, ed));
    openPage(slug, ed);
  }
  addEventListener('hashchange', () => { if (!$('#app').hidden) show(location.hash.slice(1) || 'pages'); });

  async function openPage(slug, ed) {
    if (!current || current.slug !== slug) {
      const page = await api('GET', `/api/admin/pages/${slug || 'home'}`);
      current = { slug, page, dirty: false, base: page.updated_at };
    }
    drawEditor(ed);
  }

  let previewTimer = null;
  function drawEditor(ed) {
    const { page } = current;
    ed.innerHTML = '';
    const form = h('div', { class: 'editor' });
    const stateLabel = h('span', { class: 'state' });
    const setState = () => {
      stateLabel.textContent = current.dirty ? 'Unsaved changes' : `Saved ${when(page.updated_at)}${page.updated_by ? ` by ${page.updated_by}` : ''}`;
      stateLabel.classList.toggle('dirty', current.dirty);
      saveBtn.disabled = !current.dirty;
    };
    const dirty = () => { current.dirty = true; setState(); schedulePreview(); };
    const saveBtn = h('button', { class: 'btn', text: 'Save & publish', onclick: save });
    const versions = h('select', { style: 'width:auto', title: 'Earlier versions', onchange: async (e) => {
      const id = e.target.value; e.target.value = '';
      if (!id) return;
      if (current.dirty && !confirm('Replace your unsaved changes with this earlier version?')) return;
      const ver = await api('GET', `/api/admin/pages/${current.slug || 'home'}/versions/${id}`);
      Object.assign(page, { name: ver.name || page.name, title: ver.title, description: ver.description, blocks: ver.blocks });
      current.dirty = true;
      drawEditor(ed);
      toast(`Loaded the version from ${when(ver.saved_at)}. Press Save & publish to put it back.`);
    } }, h('option', { value: '', text: page.versions && page.versions.length ? `Earlier versions (${page.versions.length})…` : 'No earlier versions' }),
    (page.versions || []).map((x) => h('option', { value: x.id, text: `${when(x.saved_at)}${x.saved_by ? ` · ${x.saved_by}` : ''}` })));
    const previewOn = localStorage.getItem('odg_preview') !== 'off';
    const pvBtn = h('button', { class: 'btn btn-light', text: previewOn ? 'Hide preview' : 'Show preview', onclick: () => { localStorage.setItem('odg_preview', previewOn ? 'off' : 'on'); drawEditor(ed); } });
    const view = h('a', { class: 'btn btn-light', href: `/${current.slug ? current.slug + '/' : ''}`, target: '_blank', rel: 'noopener', text: 'Open page' });

    form.append(h('div', { class: 'savebar' }, stateLabel, versions, pvBtn, view, saveBtn));

    // page details
    const det = h('div', { class: 'box' },
      h('h2', { text: page.name }),
      h('div', { class: 'row' },
        h('label', {}, 'Name in the menu', h('input', { value: page.name, maxLength: 40, oninput: (e) => { page.name = e.target.value; dirty(); } })),
        h('label', {}, 'Google title (shown in search results and the browser tab)', h('input', { value: page.title || '', maxLength: 120, oninput: (e) => { page.title = e.target.value; dirty(); } }))),
      h('label', {}, 'Google description (about 150 characters)', h('textarea', { value: page.description || '', maxLength: 320, rows: 2, oninput: (e) => { page.description = e.target.value; dirty(); } })));
    form.append(det);

    page.blocks.forEach((b, i) => form.append(blockEditor(b, i, dirty, () => drawEditor(ed))));
    const addSel = h('select', {}, h('option', { value: '', text: 'Add a section…' }), Object.entries(TYPES).map(([k, t]) => h('option', { value: k, text: t.name })));
    form.append(h('div', { class: 'box add-block' }, addSel, h('button', { class: 'btn', text: 'Add at the bottom', onclick: () => {
      const type = addSel.value;
      if (!type) return toast('Pick a kind of section first', true);
      const nb = { type };
      for (const [k, f] of Object.entries(TYPES[type].fields)) nb[k] = f.k === 'list' || f.k === 'lines' ? [] : f.k === 'bool' ? false : f.k === 'select' ? f.options[0][0] : '';
      page.blocks.push(nb);
      current.dirty = true;
      drawEditor(ed);
      ed.querySelector('.block:last-of-type') && ed.querySelectorAll('.block')[page.blocks.length - 1].scrollIntoView({ behavior: 'smooth' });
    } })));

    ed.append(form);
    ed.classList.toggle('no-preview', !previewOn);
    let frame = null;
    if (previewOn) {
      frame = h('iframe', { title: 'Preview' });
      ed.append(h('div', { class: 'preview' }, h('div', { class: 'preview-bar' }, 'Preview (not saved until you press Save & publish)'), frame));
    }
    function schedulePreview() {
      if (!frame) return;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(async () => {
        try {
          const html = await api('POST', `/api/admin/preview/${current.slug || 'home'}`, page);
          const y = frame.contentWindow ? frame.contentWindow.scrollY : 0;
          frame.srcdoc = html.replace('<head>', '<head><base target="_blank">');
          frame.onload = () => { try { frame.contentWindow.scrollTo(0, y);  } catch {} };
        } catch (e) { /* the preview is best-effort */ }
      }, 600);
    }
    setState();
    schedulePreview();

    async function save() {
      saveBtn.disabled = true;
      try {
        const r = await api('PUT', `/api/admin/pages/${current.slug || 'home'}`, { ...page, base: current.base });
        current = null;
        state = await api('GET', '/api/admin/state');
        await openPage(page.slug, ed);
        toast(`Saved. The ${page.name} page is live.`);
        return r;
      } catch (e) { toast(e.message, true); saveBtn.disabled = false; }
    }
  }

  function blockEditor(b, i, dirty, redraw) {
    const t = TYPES[b.type] || { name: b.type, fields: {} };
    const blocks = current.page.blocks;
    const summary = b.heading || b.text && typeof b.text === 'string' && !b.text.includes('<') && b.text || '';
    const box = h('section', { class: 'box block collapsed' });
    const move = (d) => { const j = i + d; if (j < 0 || j >= blocks.length) return; [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; current.dirty = true; redraw(); };
    box.append(h('div', { class: 'block-head' },
      h('span', { class: 'kind' }, t.name, summary ? h('small', { text: ` · ${String(summary).slice(0, 60)}` }) : null),
      h('button', { class: 'btn btn-light btn-small', text: 'Edit', onclick: (e) => { box.classList.toggle('collapsed'); e.target.textContent = box.classList.contains('collapsed') ? 'Edit' : 'Close'; } }),
      h('button', { class: 'btn btn-light btn-small', text: '↑', title: 'Move up', onclick: () => move(-1) }),
      h('button', { class: 'btn btn-light btn-small', text: '↓', title: 'Move down', onclick: () => move(1) }),
      h('button', { class: 'btn btn-danger btn-small', text: 'Remove', onclick: () => { if (!confirm(`Remove this ${t.name.toLowerCase()} section?`)) return; blocks.splice(i, 1); current.dirty = true; redraw(); } })));
    const body = h('div', { class: 'block-body' });
    if (t.note) body.append(h('p', { class: 'note', text: t.note }));
        for (const [k, f] of Object.entries(t.fields)) body.append(field(b, k, f, dirty));
    box.append(body);
    return box;
  }

  function field(obj, key, f, dirty) {
    const set = (v) => { obj[key] = v; dirty(); };
    if (f.k === 'str') return h('label', {}, f.label, h('input', { value: obj[key] ?? '', oninput: (e) => set(e.target.value) }));
    if (f.k === 'area') return h('label', {}, f.label, h('textarea', { value: obj[key] ?? '', rows: 3, oninput: (e) => set(e.target.value) }));
    if (f.k === 'bool') return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => set(e.target.checked) }), f.label);
    if (f.k === 'select') {
      const sel = h('select', { onchange: (e) => set(typeof f.options[0][0] === 'number' ? Number(e.target.value) : e.target.value) }, f.options.map(([v, l]) => h('option', { value: v, text: l })));
      sel.value = obj[key] ?? f.options[0][0];
      return h('label', {}, f.label, sel);
    }
    if (f.k === 'icon') {
      const sel = h('select', { onchange: (e) => set(e.target.value) }, state.icons.map((n) => h('option', { value: n, text: n })));
      sel.value = obj[key] || 'spark';
      return h('label', {}, f.label, sel);
    }
    if (f.k === 'lines') {
      return h('label', {}, f.label, h('textarea', { value: (obj[key] || []).join('\n'), rows: Math.max(3, (obj[key] || []).length + 1), oninput: (e) => set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }));
    }
    if (f.k === 'rich') return h('label', {}, f.label, rte(obj[key] || '', set));
    if (f.k === 'img') return imgField(f.label, obj[key], set);
    if (f.k === 'list') {
      const arr = obj[key] || (obj[key] = []);
      const wrap = h('div');
      const draw = () => {
        wrap.innerHTML = '';
        const items = h('div', { class: 'items' });
        arr.forEach((it, j) => {
          const mv = (d) => { const k2 = j + d; if (k2 < 0 || k2 >= arr.length) return; [arr[j], arr[k2]] = [arr[k2], arr[j]]; dirty(); draw(); };
          items.append(h('div', { class: 'item' },
            h('div', { class: 'item-head' }, h('b', { text: `${j + 1}. ${String(it[f.title] || '').replace(/<[^>]+>/g, '').slice(0, 50)}` }),
              h('button', { class: 'btn btn-light btn-small', text: '↑', onclick: () => mv(-1) }),
              h('button', { class: 'btn btn-light btn-small', text: '↓', onclick: () => mv(1) }),
              h('button', { class: 'btn btn-danger btn-small', text: 'Remove', onclick: () => { if (confirm(`Remove this ${f.one}?`)) { arr.splice(j, 1); dirty(); draw(); } } })),
            Object.entries(f.fields).map(([k, ff]) => field(it, k, ff, dirty))));
        });
        wrap.append(h('div', { style: 'font-weight:600;font-size:13px;color:#555' }, f.label), items,
          h('button', { class: 'btn btn-light btn-small', text: `+ Add a ${f.one}`, onclick: () => { const n = {}; for (const [k, ff] of Object.entries(f.fields)) n[k] = ff.k === 'icon' ? 'spark' : ff.k === 'lines' ? [] : ''; arr.push(n); dirty(); draw(); } }));
      };
      draw();
      return wrap;
    }
    return h('span');
  }

  function imgField(label, value, set) {
    const img = h('img', { src: value || '', alt: '' });
    const p = h('span', { class: 'path', text: value || 'No photo' });
    return h('div', {}, h('div', { style: 'font-weight:600;font-size:13px;color:#555' }, label),
      h('div', { class: 'img-field' }, img, p,
        h('button', { class: 'btn btn-light btn-small', type: 'button', text: 'Choose…', onclick: () => pick((path) => { img.src = path; p.textContent = path; set(path); }) }),
        h('button', { class: 'btn btn-light btn-small', type: 'button', text: 'Clear', onclick: () => { img.removeAttribute('src'); p.textContent = 'No photo'; set(''); } })));
  }

  // A small rich-text box: bold, italic, link, bullets, headings. The server cleans it again.
  function rte(html, set) {
    const area = h('div', { class: 'rte-area', contentEditable: 'true', html });
    const cmd = (c, v) => { area.focus(); document.execCommand(c, false, v); set(area.innerHTML); };
    const bar = h('div', { class: 'rte-bar' },
      h('button', { type: 'button', html: '<b>B</b>', title: 'Bold', onclick: () => cmd('bold') }),
      h('button', { type: 'button', html: '<i>I</i>', title: 'Italic', onclick: () => cmd('italic') }),
      h('button', { type: 'button', text: 'Link', onclick: () => { const u = prompt('Link to (e.g. /services/, https://…, tel:4065904753, mailto:…)'); if (u) cmd('createLink', u); } }),
      h('button', { type: 'button', text: 'Unlink', onclick: () => cmd('unlink') }),
      h('button', { type: 'button', text: '• List', onclick: () => cmd('insertUnorderedList') }),
      h('button', { type: 'button', text: 'Paragraph', onclick: () => cmd('formatBlock', 'p') }),
      h('button', { type: 'button', text: 'Heading', onclick: () => cmd('formatBlock', 'h2') }),
      h('button', { type: 'button', text: 'Clear formatting', onclick: () => cmd('removeFormat') }));
    area.addEventListener('input', () => set(area.innerHTML));
    // Paste as plain text so Word/web formatting doesn't come along.
    area.addEventListener('paste', (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
    return h('div', { class: 'rte' }, bar, area);
  }

  // ---------- photo picker ----------
  let media = null;
  let onPick = null;
  async function loadMedia() { media = (await api('GET', '/api/admin/media')).media; }
  async function pick(cb) {
    onPick = cb;
    await loadMedia();
    $('#picker-search').value = '';
    drawPicker();
    $('#picker').showModal();
  }
  function drawPicker() {
    const q = $('#picker-search').value.toLowerCase();
    const g = $('#picker-grid');
    g.innerHTML = '';
    media.filter((m) => !q || m.path.toLowerCase().includes(q)).slice(0, 400).forEach((m) => g.append(h('div', { class: 'tile', onclick: () => { $('#picker').close(); onPick && onPick(m.path); } },
      h('img', { src: m.path, alt: '', loading: 'lazy' }), h('div', { class: 'meta', text: `${m.from}: ${m.path.split('/').pop()}` }))));
  }
  $('#picker-search').addEventListener('input', drawPicker);
  $('#picker-close').addEventListener('click', () => $('#picker').close());
  $('#picker-upload').addEventListener('change', async (e) => {
    const files = await uploadFiles(e.target.files);
    e.target.value = '';
    await loadMedia();
    drawPicker();
    if (files.length === 1) { $('#picker').close(); onPick && onPick(files[0]); }
  });
  async function uploadFiles(fileList) {
    if (!fileList || !fileList.length) return [];
    const fd = new FormData();
    [...fileList].forEach((f) => fd.append('files', f));
    toast('Uploading…');
    try {
      const r = await api('POST', '/api/admin/media', fd);
      const bad = r.files.filter((f) => f.error);
      if (bad.length) toast(bad.map((b) => b.error).join(' '), true); else toast(`Uploaded ${r.files.length} photo${r.files.length === 1 ? '' : 's'}`);
      return r.files.filter((f) => f.path).map((f) => f.path);
    } catch (err) { toast(err.message, true); return []; }
  }

  // ---------- Business info ----------
  function businessTab(v) {
    const s = { ...state.settings };
    const F = (key, label, hint) => h('label', {}, label, hint ? h('span', { class: 'muted', style: 'font-weight:400', text: ` ${hint}` }) : null,
      h('input', { value: s[key] || '', oninput: (e) => { s[key] = e.target.value; } }));
    const save = async () => {
      try {
        const r = await api('PUT', '/api/admin/settings', s);
        state = await api('GET', '/api/admin/state');
        toast(r.changed.length ? 'Saved. The website shows the new details now.' : 'Nothing changed');
      } catch (e) { toast(e.message, true); }
    };
    v.append(
      h('div', { class: 'savebar' }, h('span', { class: 'state', text: 'These show in the header, footer, contact page, crew app page and Google’s business details.' }), h('button', { class: 'btn', text: 'Save', onclick: save })),
      h('div', { class: 'box' }, h('h2', { text: 'Contact' }),
        h('div', { class: 'row' }, F('phone_display', 'Phone as shown'), F('phone_tel', 'Phone digits (for tap-to-call)')),
        h('div', { class: 'row' }, F('email', 'Public email address'), F('city', 'City')),
        h('div', { class: 'row' }, F('state', 'State (short, e.g. MT)'), F('state_name', 'State (full name)'))),
      h('div', { class: 'box' }, h('h2', { text: 'Links' }),
        h('div', { class: 'row' }, F('request_crew_url', 'Request crew (labor requests)'), F('client_login_url', 'Client login (client portal)')),
        h('div', { class: 'row' }, F('facebook_url', 'Facebook page'), F('instagram_url', 'Instagram'))),
      h('div', { class: 'box' }, h('h2', { text: 'Crew app (Lasso)' }),
        F('lasso_register_url', 'Crew sign-up link'),
        h('div', { class: 'row' }, F('lasso_play_url', 'Google Play link'), F('lasso_apple_url', 'App Store link')),
        F('lasso_help_url', 'Login help link')),
      h('div', { class: 'box' }, h('h2', { text: 'Name' }),
        h('div', { class: 'row' }, F('business_name', 'Business name'), F('legal_name', 'Legal name (footer ©)')),
        F('tagline', 'Tagline'), F('footer_text', 'Footer sentence'), F('copyright_year', 'Footer © year', '(the current year is used once it is later)')));
  }

  // ---------- Photos ----------
  async function photosTab(v) {
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async (e) => { await uploadFiles(e.target.files); photosTab(clear(v)); } });
    v.append(h('div', { class: 'savebar' }, h('span', { class: 'state', text: 'Upload photos here, then pick them in a page’s photo fields. Big photos are made smaller automatically.' }),
      h('label', { class: 'btn', style: 'margin:0;color:#fff' }, 'Upload photos…', input)));
    await loadMedia();
    const g = h('div', { class: 'grid' });
    media.forEach((m) => g.append(h('div', { class: 'tile' }, h('a', { href: m.path, target: '_blank', rel: 'noopener' }, h('img', { src: m.path, alt: '', loading: 'lazy' })),
      h('div', { class: 'meta' }, `${m.from}: ${m.path.split('/').pop()}`, m.from === 'Uploaded' ? h('div', {}, h('button', { class: 'btn btn-danger btn-small', style: 'margin-top:4px', text: 'Delete', onclick: async () => {
        if (!confirm('Delete this photo?')) return;
        try { await api('DELETE', `/api/admin/media?path=${encodeURIComponent(m.path)}`); toast('Deleted'); photosTab(clear(v)); } catch (e) { toast(e.message, true); }
      } })) : null))));
    v.append(g);
  }
  const clear = (v) => { v.innerHTML = ''; return v; };

  // ---------- Messages ----------
  async function messagesTab(v) {
    const { messages } = await api('GET', '/api/admin/messages');
    v.append(h('div', { class: 'savebar' }, h('span', { class: 'state', text: state.mail_ready ? 'Contact form messages and crew applications. Each one is also emailed to requests@odoubleg.com; reply from that email.' : 'Contact form messages and crew applications. Email is NOT set up, so check here.' })));
    if (!messages.length) return v.append(h('p', { class: 'muted', text: 'No messages yet.' }));
    const det = (m) => {
      const d = m.details || {};
      const bits = m.kind === 'application'
        ? [d.city && `City: ${d.city}`, d.positions && d.positions.length && `Interested in: ${d.positions.join(', ')}`, d.availability && `Availability: ${d.availability}`]
        : [d.company && `Company / venue: ${d.company}`, d.event_date && `Event date: ${d.event_date}`];
      return bits.filter(Boolean).map((t) => h('div', { class: 'muted', text: t }));
    };
    v.append(h('table', {}, h('thead', {}, h('tr', {}, ['When', 'From', 'Message', 'Emailed', ''].map((t) => h('th', { text: t })))),
      h('tbody', {}, messages.map((m) => h('tr', {},
        h('td', {}, when(m.at), h('br'), h('span', { class: 'kind-tag', text: m.kind === 'application' ? 'Crew application' : 'Contact form' })),
        h('td', {}, h('b', { text: m.name }), h('br'), h('a', { href: `mailto:${m.email}`, text: m.email }), m.phone ? [h('br'), h('a', { href: `tel:${m.phone}`, text: m.phone })] : null),
        h('td', {}, m.subject ? h('b', { text: m.subject }) : null, det(m), h('div', { class: 'msg-body', text: m.message || '' })),
        h('td', {}, m.emailed ? h('span', { class: 'tag ok', text: 'Sent' }) : h('span', { class: 'tag bad', text: 'Not sent', title: m.error || '' })),
        h('td', {}, h('button', { class: 'btn btn-danger btn-small', text: 'Delete', onclick: async () => { if (confirm('Delete this message?')) { await api('DELETE', `/api/admin/messages/${m.id}`); messagesTab(clear(v)); } } })))))));
  }

  // ---------- Activity ----------
  async function activityTab(v) {
    const { activity } = await api('GET', '/api/admin/activity');
    v.append(h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Who', 'What'].map((t) => h('th', { text: t })))),
      h('tbody', {}, activity.map((a) => h('tr', {}, h('td', { text: when(a.at) }), h('td', { text: a.who || '' }), h('td', { text: a.what }))))));
  }

  boot();
})();
