(() => {
  const $ = (id) => document.getElementById(id);
  const form = $('form');
  const crewList = $('crew');
  const FIELDS = ['event_name', 'venue', 'address', 'city_state', 'start_date', 'end_date', 'onsite_contact', 'notes', 'name', 'company', 'email', 'phone'];

  fetch('/api/positions').then((r) => r.json()).then((groups) => {
    const all = Object.values(groups).flat();
    $('positions').replaceChildren(...all.map((p) => Object.assign(document.createElement('option'), { value: p })));
  }).catch(() => {});

  let seq = 0;
  function addLine(from) {
    const n = ++seq;
    const li = document.createElement('li');
    li.className = 'crew-line';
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
    li.querySelector('.line-x').addEventListener('click', () => {
      li.remove();
      if (!crewList.children.length) addLine();
      refresh();
    });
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

  $('add-line').addEventListener('click', () => {
    const li = addLine(crewList.lastElementChild);
    li.querySelector('.pos').focus();
  });

  // Fill blank crew dates when the event dates are set.
  $('start_date').addEventListener('change', () => {
    if (!$('end_date').value || $('end_date').value < $('start_date').value) $('end_date').value = $('start_date').value;
    crewList.querySelectorAll('.date').forEach((d) => { if (!d.value) d.value = $('start_date').value; });
  });

  addLine();

  function showErrors(fields) {
    FIELDS.forEach((f) => {
      const input = $(f);
      input.removeAttribute('aria-invalid');
      const old = $(`err-${f}`);
      if (old) old.remove();
      if (fields[f]) {
        input.setAttribute('aria-invalid', 'true');
        const p = Object.assign(document.createElement('p'), { id: `err-${f}`, className: 'err', textContent: fields[f] });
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

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('form-error').hidden = true;
    const body = Object.fromEntries(FIELDS.map((f) => [f, $(f).value]));
    body.website = form.website.value;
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
    try {
      const res = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (res.ok) {
        $('done-ref').textContent = out.ref;
        $('view-form').hidden = true;
        $('view-done').hidden = false;
        window.scrollTo(0, 0);
        document.querySelector('#view-done h1').focus();
        return;
      }
      showErrors(out.fields || {});
      $('form-error').textContent = out.error || 'Something went wrong. Please try again.';
      $('form-error').hidden = false;
    } catch {
      $('form-error').textContent = 'We couldn\'t reach the server. Check your connection and try again.';
      $('form-error').hidden = false;
    } finally {
      $('send').disabled = false;
      $('send').textContent = 'Send request';
    }
  });
})();
