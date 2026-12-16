// Draws the public pages of odoubleg.com: the shared layout (header, footer) and one function
// per block type. The look follows Darrell's business card: a dark stage with white
// spotlight beams, a royal-blue lit floor, the chrome-and-blue OGG logo and wide capitals.
const { sanitize, inline, esc } = require('./sanitize');
const { icon } = require('./icons');

const SITE = 'https://odoubleg.com';
const ASSET_V = String(Date.now()).slice(-6); // cache-buster for css/js, new on every restart

// Main menu. Labels follow each page's name in the editor.
const NAV = ['', 'services', 'about', 'careers', 'crew', 'contact'];
const url = (slug) => (slug ? `/${slug}/` : '/');
const telHref = (s) => `tel:+1${String(s.phone_tel || '').replace(/[^\d]/g, '')}`;
const img = (src, alt, extra = '') => (src ? `<img src="${esc(src)}" alt="${esc(alt || '')}" loading="lazy" decoding="async"${extra}>` : '');
const eager = (src, alt) => img(src, alt, ' fetchpriority="high"').replace(' loading="lazy"', '');
const lines = (t) => esc(t).split(/\n/).join('<br>');
const slugify = (t) => String(t || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const isExternal = (h) => /^https?:/i.test(h || '') && !/^https?:\/\/(www\.)?odoubleg\.com/i.test(h);
const link = (href, label, cls = 'btn') => (href && label ? `<a class="${cls}" href="${esc(href)}"${isExternal(href) ? ' target="_blank" rel="noopener"' : ''}>${esc(label)}</a>` : '');
// "Title – description" lines: the part before the dash is bold.
const dashItem = (t) => { const m = String(t).match(/^(.{2,80}?)\s+[–-]\s+(.+)$/); return m ? `<strong>${inline(m[1])}</strong> <span>${inline(m[2])}</span>` : inline(t); };

// The stage: light beams from above, haze and the blue floor. Drawn in CSS, so it stays sharp
// at any size; the beams sway slowly unless the visitor asks for less motion.
const stage = (n = 5) => `<div class="stage" aria-hidden="true">
  <div class="beams">${Array.from({ length: n }, (_, i) => `<i class="beam b${i + 1}"></i>`).join('')}</div>
  <div class="haze"></div><div class="floor"></div>
</div>`;

const kicker = (t) => (t ? `<p class="kicker">${esc(t)}</p>` : '');
const head = (b) => (b.heading || b.kicker ? `<header class="sec-head">${kicker(b.kicker)}${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}${b.intro ? `<p class="sec-intro">${esc(b.intro)}</p>` : ''}</header>` : '');

const BLOCKS = {
  // Home page top: the business card come to life.
  hero: (b, s) => `<section class="block hero">
    ${stage(6)}
    <div class="hero-in">
      <img class="hero-logo" src="${esc(s.logo_mark)}" alt="" width="240" height="281" fetchpriority="high">
      <h1><span class="chrome">${esc(b.heading || 'O Double G')}</span><small>${esc(b.subheading || 'Live Productions')}</small></h1>
      ${b.tagline ? `<p class="tagline">${esc(b.tagline).split(/\s*[·|]\s*/).join('<span class="dot">·</span>')}</p>` : ''}
      ${b.text ? `<p class="hero-text">${esc(b.text)}</p>` : ''}
      <div class="btn-row">${link(b.button1_link, b.button1_label, 'btn btn-big')}${link(b.button2_link, b.button2_label, 'btn btn-big btn-ghost')}</div>
    </div>
    <a class="scroll-cue" href="#after-hero" aria-label="Scroll down">${icon('chevron')}</a>
  </section><span id="after-hero"></span>`,

  // Inner page top: a smaller stage with the page title.
  page_head: (b) => `<section class="block page-head${b.image ? ' has-img' : ''}">
    ${b.image ? `<div class="ph-img">${eager(b.image, '')}</div>` : ''}
    ${stage(4)}
    <div class="ph-in">${kicker(b.kicker)}<h1>${esc(b.heading)}</h1>${b.subheading ? `<p>${esc(b.subheading)}</p>` : ''}</div>
  </section>`,

  heading: (b) => `<header class="block sec-head${b.align === 'left' ? ' left' : ''}">${kicker(b.kicker)}<h2>${esc(b.text)}</h2></header>`,

  text: (b) => `<div class="block rich text${b.align === 'center' ? ' center' : ''}${b.big ? ' big' : ''}">${sanitize(b.html)}</div>`,

  // Service cards with icons; each can link (e.g. to its part of the Services page).
  cards: (b) => `<section class="block cards">
    ${head(b)}
    <div class="card-grid n${(b.items || []).length}">${(b.items || []).map((it) => {
      const inner = `<span class="card-icon">${icon(it.icon)}</span><h3>${esc(it.title)}</h3>${it.text ? `<p>${esc(it.text)}</p>` : ''}${it.link ? `<span class="more">Learn more ${icon('arrow')}</span>` : ''}`;
      return it.link ? `<a class="card" href="${esc(it.link)}">${inner}</a>` : `<div class="card">${inner}</div>`;
    }).join('')}</div>
  </section>`,

  // Photo beside text.
  split: (b) => `<section class="block split${b.flip ? ' flip' : ''}">
    <div class="split-img">${img(b.image, b.image_alt)}</div>
    <div class="split-text">${kicker(b.kicker)}${b.heading ? `<h2>${esc(b.heading)}</h2>` : ''}<div class="rich">${sanitize(b.html)}</div>
      ${b.button_label && b.button_link ? `<p>${link(b.button_link, b.button_label)}</p>` : ''}</div>
  </section>`,

  // Short points with icons (Why choose us, culture, values).
  points: (b) => `<section class="block points">
    ${head(b)}
    <div class="point-grid n${(b.items || []).length}">${(b.items || []).map((it) => `<div class="point">
      <span class="point-icon">${icon(it.icon)}</span><div><h3>${esc(it.title)}</h3>${it.text ? `<p>${esc(it.text)}</p>` : ''}</div>
    </div>`).join('')}</div>
  </section>`,

  // Big numbers that count up when they scroll into view.
  stats: (b) => `<section class="block stats"><div class="stat-row">${(b.items || []).map((it) => `<div class="stat">
    <span class="stat-num" data-count="${Number(String(it.number).replace(/[^\d.]/g, '')) || 0}">${esc(it.number)}</span><span class="stat-suf">${esc(it.suffix || '')}</span>
    <span class="stat-label">${esc(it.label)}</span></div>`).join('')}</div></section>`,

  // Percentage bars (Our Expertise).
  bars: (b) => `<section class="block bars">${head(b)}<div class="bar-list">${(b.items || []).map((it) => {
    const p = Math.max(0, Math.min(100, Number(it.percent) || 0));
    return `<div class="bar"><div class="bar-top"><span>${esc(it.label)}</span><span>${p}%</span></div><div class="bar-track"><span class="bar-fill" style="--p:${p}%"></span></div></div>`;
  }).join('')}</div></section>`,

  // A list; "Title – text" items get a bold title.
  list: (b) => `<section class="block list-block${b.columns ? ' two-col' : ''}">
    ${head(b)}
    <ul class="ticks">${(b.items || []).map((t) => `<li>${icon('check')}<div>${dashItem(t)}</div></li>`).join('')}</ul>
  </section>`,

  // One service category: heading, photo and fold-out groups of equipment and services.
  service: (b) => `<section class="block service" id="${esc(b.anchor || slugify(b.heading))}">
    <div class="service-top">
      <div class="service-title"><span class="card-icon">${icon(b.icon)}</span>${kicker(b.kicker)}<h2>${esc(b.heading)}</h2>${b.text ? `<p>${esc(b.text)}</p>` : ''}</div>
      ${b.image ? `<div class="service-img">${img(b.image, b.image_alt)}</div>` : ''}
    </div>
    <div class="groups">${(b.groups || []).map((g) => `<details class="group" open>
      <summary><span>${esc(g.title)}</span>${icon('chevron')}</summary>
      <ul>${(g.items || []).map((t) => `<li>${dashItem(t)}</li>`).join('')}</ul>
    </details>`).join('')}</div>
  </section>`,

  gallery: (b) => `<section class="block gallery">${head(b)}<div class="gal-grid n${(b.images || []).length}">${(b.images || []).map((it) => `<figure>${img(it.src, it.alt)}${it.caption ? `<figcaption>${esc(it.caption)}</figcaption>` : ''}</figure>`).join('')}</div></section>`,

  // Big call to action band (phone, email and a button).
  cta: (b, s) => `<section class="block cta">
    ${stage(3)}
    <div class="cta-in">${kicker(b.kicker)}<h2>${esc(b.heading)}</h2>${b.text ? `<p>${esc(b.text)}</p>` : ''}
      <div class="btn-row">
        <a class="btn btn-big" href="${telHref(s)}">${icon('phone')} Call ${esc(s.phone_display)}</a>
        ${b.button_label && b.button_link ? link(b.button_link, b.button_label, 'btn btn-big btn-ghost') : `<a class="btn btn-big btn-ghost" href="/contact/">${icon('mail')} Email us</a>`}
      </div></div>
  </section>`,

  // Buttons to other O Double G sites (labor requests, client portal…).
  links: (b) => `<section class="block links">${head(b)}<div class="link-grid">${(b.items || []).map((it) => `<a class="link-card" href="${esc(it.link)}"${isExternal(it.link) ? ' target="_blank" rel="noopener"' : ''}>
    <span class="card-icon">${icon(it.icon || 'arrow')}</span><span><strong>${esc(it.title)}</strong>${it.text ? `<small>${esc(it.text)}</small>` : ''}</span>${icon(isExternal(it.link) ? 'external' : 'arrow', 'ic go')}</a>`).join('')}</div></section>`,

  // Crew app (Lasso): store buttons, sign-up and the guide.
  crew_app: (b, s) => `<section class="block crew-app">
    ${b.image ? `<div class="crew-banner">${img(b.image, b.image_alt || 'Lasso crew app')}</div>` : ''}
    ${head(b)}
    ${b.text ? `<div class="rich center">${sanitize(b.text)}</div>` : ''}
    <div class="steps">
      <div class="step"><span class="step-n">1</span><h3>Get the app</h3><p>Install Lasso on your phone.</p>
        <div class="stores">${s.lasso_play_url ? `<a class="store" href="${esc(s.lasso_play_url)}" target="_blank" rel="noopener">${icon('google_play')}<span><small>Get it on</small>Google Play</span></a>` : ''}${s.lasso_apple_url ? `<a class="store" href="${esc(s.lasso_apple_url)}" target="_blank" rel="noopener">${icon('apple')}<span><small>Download on the</small>App Store</span></a>` : ''}</div></div>
      <div class="step"><span class="step-n">2</span><h3>Register</h3><p>Create your O Double G crew account.</p>${link(s.lasso_register_url, 'Register with O Double G')}</div>
      <div class="step"><span class="step-n">3</span><h3>Learn the app</h3><p>Accept shows, check in and see your schedule.</p>
        ${s.crew_guide_pdf ? `<a class="btn btn-ghost" href="${esc(s.crew_guide_pdf)}" target="_blank" rel="noopener">${icon('download')} Crew app guide (PDF)</a>` : ''}
        ${s.lasso_help_url ? `<p class="small"><a href="${esc(s.lasso_help_url)}" target="_blank" rel="noopener">Login help</a></p>` : ''}</div>
    </div>
  </section>`,

  contact: (b, s) => `<section class="block contact" id="contact">
    <div class="contact-info">
      ${kicker(b.kicker)}<h2>${esc(b.heading || 'Get in touch')}</h2>
      ${b.text ? `<div class="rich">${sanitize(b.text)}</div>` : ''}
      <ul class="contact-list">
        <li><a href="${telHref(s)}">${icon('phone')}<span><small>Call</small>${esc(s.phone_display)}</span></a></li>
        <li><a href="mailto:${esc(s.email)}">${icon('mail')}<span><small>Email</small>${esc(s.email)}</span></a></li>
        <li><span class="nolink">${icon('pin')}<span><small>Based in</small>${esc(s.city)}, ${esc(s.state_name || s.state)}</span></span></li>
      </ul>
      ${s.request_crew_url ? `<p class="aside">Need stagehands or crew for a date? Use our <a href="${esc(s.request_crew_url)}" target="_blank" rel="noopener">labor request form</a>.</p>` : ''}
    </div>
    <form class="form" method="post" action="/contact/send" data-ajax novalidate>
      <div class="row"><label>First name *<input name="first" autocomplete="given-name" required maxlength="80"></label><label>Last name<input name="last" autocomplete="family-name" maxlength="80"></label></div>
      <div class="row"><label>Email *<input name="email" type="email" autocomplete="email" required maxlength="160"></label><label>Phone<input name="phone" type="tel" autocomplete="tel" maxlength="40"></label></div>
      <div class="row"><label>Company / venue<input name="company" autocomplete="organization" maxlength="120"></label><label>Event date<input name="event_date" maxlength="60" placeholder="If you have one"></label></div>
      <label>What can we help with?<select name="subject">${(b.topics && b.topics.length ? b.topics : ['Event production quote', 'Audio, lighting or video', 'Labor / crew', 'Something else']).map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
      <label>Message *<textarea name="message" rows="6" required maxlength="5000"></textarea></label>
      <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <input type="hidden" name="t" value="">
      <p class="form-msg" role="status" aria-live="polite"></p>
      <button class="btn btn-big" type="submit">Send message ${icon('arrow')}</button>
    </form>
  </section>`,

  // Crew application (no SSN, birth date or other sensitive data: those are collected at hire).
  apply: (b) => `<section class="block apply" id="apply">
    ${head(b)}
    ${b.text ? `<div class="rich center">${sanitize(b.text)}</div>` : ''}
    <form class="form" method="post" action="/careers/apply" data-ajax novalidate>
      <div class="row"><label>First name *<input name="first" autocomplete="given-name" required maxlength="80"></label><label>Last name *<input name="last" autocomplete="family-name" required maxlength="80"></label></div>
      <div class="row"><label>Email *<input name="email" type="email" autocomplete="email" required maxlength="160"></label><label>Mobile phone *<input name="phone" type="tel" autocomplete="tel" required maxlength="40"></label></div>
      <label>City / town *<input name="city" autocomplete="address-level2" required maxlength="80"></label>
      <fieldset><legend>Work you're interested in</legend><div class="chips">${(b.positions && b.positions.length ? b.positions : ['Stagehand', 'Audio', 'Lighting', 'Video', 'Rigging', 'Carpentry / staging', 'Forklift / loader', 'Runner']).map((p) => `<label class="chip"><input type="checkbox" name="positions" value="${esc(p)}"><span>${esc(p)}</span></label>`).join('')}</div></fieldset>
      <label>Experience<textarea name="experience" rows="4" maxlength="3000" placeholder="Shows, venues, gear you know, certifications…"></textarea></label>
      <label>Availability<input name="availability" maxlength="200" placeholder="e.g. weekends, summers, fair season"></label>
      <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <input type="hidden" name="t" value="">
      <p class="form-msg" role="status" aria-live="polite"></p>
      <button class="btn btn-big" type="submit">Send application ${icon('arrow')}</button>
    </form>
  </section>`,
};

function renderBlocks(page, s, ctx) {
  return (page.blocks || []).map((b) => {
    const f = BLOCKS[b.type];
    if (!f) return '';
    try { return f(b, s, ctx); } catch (e) { console.error('block', b.type, e); return ''; }
  }).join('\n');
}

function structuredData(s, page) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `${SITE}/#business`,
    name: s.business_name,
    legalName: s.legal_name,
    description: s.tagline,
    url: `${SITE}/`,
    logo: `${SITE}${s.logo_mark}`,
    image: `${SITE}/img/og-card.jpg`,
    telephone: `+1-${String(s.phone_tel).replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}`,
    email: s.email,
    address: { '@type': 'PostalAddress', addressLocality: s.city, addressRegion: s.state, addressCountry: 'US' },
    areaServed: 'Montana',
    sameAs: [s.facebook_url, s.instagram_url].filter(Boolean),
  };
  const out = [data];
  if (page.slug) out.push({ '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, url: `${SITE}${url(page.slug)}`, isPartOf: { '@id': `${SITE}/#business` } });
  return out.map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`).join('');
}

function nav(pages, current) {
  const name = (slug) => (pages.find((p) => p.slug === slug) || {}).name || slug;
  return NAV.filter((slug) => pages.some((p) => p.slug === slug)).map((slug) => `<li><a href="${url(slug)}"${slug === current ? ' aria-current="page"' : ''}>${esc(name(slug))}</a></li>`).join('');
}

function layout({ page, pages, s, body, noindex }) {
  const canonical = `${SITE}${url(page.slug)}`;
  const title = page.title || `${page.name} | ${s.business_name}`;
  const ogImage = page.og_image || '/img/og-card.jpg';
  const year = Math.max(Number(s.copyright_year) || 0, new Date().getFullYear());
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(page.description || '')}">
${noindex ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<meta name="theme-color" content="#05060a">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_US">
<meta property="og:site_name" content="${esc(s.business_name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(page.description || '')}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(/^https?:/.test(ogImage) ? ogImage : SITE + ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/img/icon-32.png" sizes="32x32">
<link rel="icon" href="/img/icon-192.png" sizes="192x192">
<link rel="apple-touch-icon" href="/img/icon-180.png">
<link rel="preload" href="/assets/fonts/Montserrat.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/Inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/site.css?v=${ASSET_V}">
${structuredData(s, page)}
</head>
<body class="page-${esc(page.slug || 'home')} ${page.slug ? 'inner' : 'home'}">
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap">
  <a class="brand" href="/" aria-label="${esc(s.business_name)}, home"><img src="${esc(s.logo_mark_small)}" alt="" width="38" height="44"><span><b>O Double G</b><small>Live Productions</small></span></a>
  <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="menu">${icon('menu')}<span class="sr">Menu</span></button>
  <nav aria-label="Main" id="menu"><ul class="menu">${nav(pages, page.slug)}</ul>
    <div class="nav-btns">${s.client_login_url ? `<a class="nav-link" href="${esc(s.client_login_url)}" target="_blank" rel="noopener">${icon('login')} Client login</a>` : ''}${s.request_crew_url ? `<a class="btn btn-small" href="${esc(s.request_crew_url)}" target="_blank" rel="noopener">Request crew</a>` : ''}</div>
  </nav>
</div></header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <div class="wrap foot-grid">
    <div class="foot-brand">
      <img src="${esc(s.logo_full)}" alt="${esc(s.business_name)}" loading="lazy" width="140" height="182">
      <p>${esc(s.footer_text || '')}</p>
      <p class="social">${s.facebook_url ? `<a href="${esc(s.facebook_url)}" target="_blank" rel="noopener" aria-label="Facebook">${icon('facebook')}</a>` : ''}${s.instagram_url ? `<a href="${esc(s.instagram_url)}" target="_blank" rel="noopener" aria-label="Instagram">${icon('instagram')}</a>` : ''}</p>
    </div>
    <div class="foot-col"><h2>Services</h2><ul><li><a href="/services/#audio">Audio</a></li><li><a href="/services/#lighting">Lighting</a></li><li><a href="/services/#video">Video</a></li><li><a href="/services/#stage">Stage &amp; production</a></li><li><a href="/services/#power">Power &amp; infrastructure</a></li></ul></div>
    <div class="foot-col"><h2>Company</h2><ul><li><a href="/about/">About</a></li><li><a href="/careers/">Careers</a></li><li><a href="/crew/">Crew app</a></li><li><a href="/contact/">Contact</a></li><li><a href="/privacy/">Privacy</a></li></ul></div>
    <div class="foot-col"><h2>Clients</h2><ul>${s.request_crew_url ? `<li><a href="${esc(s.request_crew_url)}" target="_blank" rel="noopener">Request crew</a></li>` : ''}${s.client_login_url ? `<li><a href="${esc(s.client_login_url)}" target="_blank" rel="noopener">Client portal</a></li>` : ''}<li><a href="${telHref(s)}">${esc(s.phone_display)}</a></li><li><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li><li>${esc(s.city)}, ${esc(s.state)}</li></ul></div>
  </div>
  <p class="copyright">© ${year} ${esc(s.legal_name)} · ${esc(s.tagline)}</p>
</footer>
<script src="/assets/site.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

function renderPage(page, pages, s, ctx = {}) {
  return layout({ page, pages, s, body: renderBlocks(page, s, ctx), noindex: ctx.noindex });
}

function render404(pages, s) {
  const page = { slug: '__404', name: 'Page not found', title: `Page not found | ${s.business_name}`, description: '' };
  const body = `${BLOCKS.page_head({ heading: 'Page not found', subheading: 'That page went dark when we rebuilt our website.' })}
  <section class="block text center rich"><p><a class="btn" href="/">Go to the home page</a> <a class="btn btn-ghost" href="/contact/">Contact us</a></p></section>`;
  return layout({ page, pages, s, body, noindex: true });
}

module.exports = { renderPage, render404, NAV, url, SITE, BLOCK_TYPES: Object.keys(BLOCKS) };
