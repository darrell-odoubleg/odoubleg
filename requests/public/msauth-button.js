// "Sign in with Microsoft" button for staff sign-in pages (shared by the O Double G
// apps). Put <div id="ms-signin" data-form="ID-of-the-password-form"></div> above the
// password form and load this script. When Microsoft sign-in is set up on the server,
// the button shows and the password form folds away behind "Use a password instead".
(async () => {
  const slot = document.getElementById('ms-signin');
  if (!slot) return;
  const form = document.getElementById(slot.dataset.form);
  const err = new URLSearchParams(location.search).get('ms_error');
  const css = (el, s) => { Object.assign(el.style, s); return el; };

  if (err) {
    const p = css(document.createElement('p'), {
      background: '#fbe9e9', borderLeft: '5px solid #a4161a', color: '#a4161a', fontWeight: '600', padding: '10px 14px', margin: '0 0 16px',
    });
    p.setAttribute('role', 'alert');
    p.textContent = err;
    slot.append(p);
    history.replaceState(null, '', location.pathname);
  }

  let enabled = false;
  try { enabled = (await (await fetch('/auth/microsoft/status')).json()).enabled; } catch { /* keep the password form */ }
  if (!enabled) return;

  const a = css(document.createElement('a'), {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', boxSizing: 'border-box', width: '100%',
    padding: '12px 16px', margin: '8px 0 0', background: '#fff', color: '#1b1c1e', border: '1px solid #8c8c8c', borderRadius: '3px',
    fontWeight: '600', fontSize: '17px', textDecoration: 'none',
  });
  a.href = '/auth/microsoft';
  a.innerHTML = '<svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg><span>Sign in with Microsoft</span>';
  const note = css(document.createElement('p'), { margin: '8px 0 0', fontSize: '14px', color: '#55575c', textAlign: 'center' });
  note.textContent = 'Use your O Double G Microsoft 365 account.';
  slot.append(a, note);

  if (form) {
    form.hidden = true;
    const t = css(document.createElement('button'), {
      display: 'block', margin: '18px auto 0', background: 'none', border: '0', color: '#55575c', textDecoration: 'underline', cursor: 'pointer', font: 'inherit', fontSize: '14px',
    });
    t.type = 'button';
    t.textContent = 'Use a password instead';
    t.addEventListener('click', () => {
      form.hidden = !form.hidden;
      t.textContent = form.hidden ? 'Use a password instead' : 'Hide password sign-in';
      if (!form.hidden) { const first = form.querySelector('input'); if (first) first.focus(); }
    });
    slot.append(t);
  }
})();
