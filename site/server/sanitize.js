// Rich text from the admin page is kept to a small set of tags so a pasted page or a mistake
// can't break the site's layout or add scripts. Everything else is dropped (its text kept).
const ALLOWED = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'h4']);
const RENAME = { b: 'strong', i: 'em' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function safeHref(href) {
  const h = String(href || '').trim();
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(h) && !/^\/\//.test(h)) return h;
  return null;
}

// Very small HTML tokenizer: tags we allow are rebuilt with only safe attributes; text is
// escaped again; comments, scripts and styles (with their contents) are removed.
function sanitize(html) {
  let s = String(html || '');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|iframe|object|embed|template)[\s\S]*?<\/\1\s*>/gi, '');
  const out = [];
  const open = [];
  const re = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)|(<)/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[3] !== undefined) { out.push(esc(decode(m[3]))); continue; }
    if (m[4]) { out.push('&lt;'); continue; }
    let tag = m[1].toLowerCase();
    const closing = m[0][1] === '/';
    if (!ALLOWED.has(tag)) { if (tag === 'div' && closing) out.push(''); continue; }
    tag = RENAME[tag] || tag;
    if (tag === 'br') { out.push('<br>'); continue; }
    if (closing) {
      const i = open.lastIndexOf(tag);
      if (i === -1) continue;
      while (open.length > i) out.push(`</${open.pop()}>`);
      continue;
    }
    let attrs = '';
    if (tag === 'a') {
      const hm = m[2].match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || [];
      const href = safeHref(decode(hm[1] ?? hm[2] ?? hm[3] ?? ''));
      if (!href) continue;
      attrs = ` href="${esc(href)}"`;
      if (/^https?:/i.test(href) && !/odoubleg\.com/i.test(href)) attrs += ' target="_blank" rel="noopener"';
    }
    out.push(`<${tag}${attrs}>`);
    open.push(tag);
  }
  while (open.length) out.push(`</${open.pop()}>`);
  return out.join('').replace(/<p>\s*<\/p>/g, '').trim();
}

function decode(s) {
  return String(s).replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|#39);/gi, (e, c) => {
    const k = c.toLowerCase();
    if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>';
    if (k === 'quot') return '"'; if (k === 'apos' || k === '#39') return "'"; if (k === 'nbsp') return ' ';
    if (k[1] === 'x') return String.fromCodePoint(parseInt(k.slice(2), 16));
    return String.fromCodePoint(parseInt(k.slice(1), 10));
  });
}

// One-line rich text (list items, prices): the same tags minus blocks and lists.
function inline(html) {
  return sanitize(html).replace(/<\/?(p|ul|ol|li|h2|h3|h4)>/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

module.exports = { sanitize, inline, esc, safeHref };
