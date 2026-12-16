// odoubleg.com: menu, header on scroll, reveal-on-scroll, counters and the forms.
(() => {
  document.documentElement.classList.add('js');
  const header = document.querySelector('.site-header');
  const toggle = document.querySelector('.menu-toggle');
  if (toggle) toggle.addEventListener('click', () => {
    const open = header.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && header.classList.contains('open')) { header.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); } });
  const onScroll = () => header && header.classList.toggle('scrolled', scrollY > 30);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Sections fade in as they scroll into view; numbers count up; bars fill.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const count = (el) => {
    const to = Number(el.dataset.count) || 0;
    if (still || !to) return;
    const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 1600); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    el.textContent = '0';
    requestAnimationFrame(step);
  };
  const targets = document.querySelectorAll('main > .block:not(.hero):not(.page-head), .card, .point, .group, .step');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      en.target.classList.add('seen');
      en.target.querySelectorAll && en.target.querySelectorAll('[data-count]').forEach(count);
      io.unobserve(en.target);
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    targets.forEach((el, i) => {
      if (!el.matches('main > .block')) { el.classList.add('reveal'); el.style.transitionDelay = `${(i % 5) * 70}ms`; }
      io.observe(el);
    });
  } else targets.forEach((el) => el.classList.add('seen'));

  // On phones the Services page starts with only the first group of each category open.
  if (matchMedia('(max-width: 860px)').matches) document.querySelectorAll('.service').forEach((sec) => sec.querySelectorAll('details.group').forEach((d, i) => { if (i) d.open = false; }));

  // Forms send in the background and show the answer in place.
  document.querySelectorAll('form[data-ajax]').forEach((form) => {
    const t = form.querySelector('input[name="t"]');
    if (t) t.value = String(Date.now());
    const msg = form.querySelector('.form-msg');
    const show = (text, ok) => { msg.textContent = text; msg.className = `form-msg ${ok ? 'ok' : 'bad'}`; };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const missing = [...form.querySelectorAll('[required]')].find((el) => !el.value.trim());
      if (missing) { show('Please fill in the required fields (marked *).', false); missing.focus(); return; }
      const email = form.querySelector('input[type="email"]');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) { show('Please check your email address.', false); email.focus(); return; }
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      show('Sending…', true);
      const body = new URLSearchParams();
      new FormData(form).forEach((v, k) => body.append(k, v));
      try {
        const r = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again or call us.');
        show(j.message, true);
        form.classList.add('sent');
        form.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
      } catch (err) { show(err.message, false); btn.disabled = false; }
    });
    // Without JavaScript the form posts normally and comes back with ?sent=1 or ?error=1.
    const q = new URLSearchParams(location.search);
    if (q.has('sent') && location.hash === `#${form.closest('section').id}`) { show('Thanks! It was sent.', true); form.classList.add('sent'); }
    if (q.has('error') && location.hash === `#${form.closest('section').id}`) show('Please fill in the required fields and try again.', false);
  });
})();
