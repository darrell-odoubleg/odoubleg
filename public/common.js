// Small helpers shared by every page.
window.$ = (id) => document.getElementById(id);
window.el = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k);
  return n;
};
window.api = async (method, url, body) => {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch { throw new Error('We couldn\'t reach the server. Check your connection and try again.'); }
  const out = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.includes('login') && !url.includes('/api/password')) {
    location.href = url.startsWith('/api/staff') ? '/staff/login' : '/login';
    throw new Error('Signed out');
  }
  if (!res.ok) { const e = new Error(out.error || 'Something went wrong. Please try again.'); e.data = out; e.status = res.status; throw e; }
  return out;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
window.fmtDate = (s, withDay) => {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${withDay ? `${DAYS[dt.getUTCDay()]} ` : ''}${MONTHS[m - 1]} ${d}, ${y}`;
};
window.fmtRange = (a, b) => {
  if (!a) return 'Dates to be set';
  if (!b || a === b) return fmtDate(a, true);
  const [y1, m1] = a.split('-'); const [y2, m2] = b.split('-');
  if (y1 === y2 && m1 === m2) return `${MONTHS[m1 - 1]} ${Number(a.slice(8))}–${Number(b.slice(8))}, ${y1}`;
  if (y1 === y2) return `${MONTHS[m1 - 1]} ${Number(a.slice(8))} – ${MONTHS[m2 - 1]} ${Number(b.slice(8))}, ${y1}`;
  return `${fmtDate(a)} – ${fmtDate(b)}`;
};
window.fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
// SQLite datetime('now') is UTC.
window.fmtWhen = (s) => {
  if (!s) return '';
  const d = new Date(`${s.replace(' ', 'T')}Z`);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};
window.fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
window.showError = (node, msg) => { node.textContent = msg; node.hidden = !msg; };
