// Emails a new-request alert straight to the recipient's mail server (no mailbox
// login), the same way rentals.odoubleg.com does. Outbound port 25 only works over
// IPv6 from this server and Microsoft requires SPF there, so requests.odoubleg.com
// needs an SPF TXT record listing the server's IPv6 address. Off unless NOTIFY_TO
// and SMTP_HOST are set. A failed alert never fails the request: it's in the inbox.
const nodemailer = require('nodemailer');

const fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function alertText(ref, v, crew, portal) {
  const people = crew.reduce((s, c) => s + c.qty, 0);
  const lines = [
    `New labor request ${ref}${portal ? ' (from the client portal)' : ''}`,
    portal ? `Portal login: ${portal.email}${portal.client_name ? ` (${portal.client_name})` : ''}` : null,
    '',
    `Event:   ${v.event_name}`,
    `Dates:   ${v.start_date === v.end_date ? v.start_date : `${v.start_date} to ${v.end_date}`}`,
    v.venue ? `Venue:   ${v.venue}` : null,
    v.address ? `Address: ${v.address}` : null,
    `City:    ${v.city_state}`,
    v.onsite_contact ? `On site: ${v.onsite_contact}` : null,
    '',
    `Contact: ${v.name}${v.company ? `, ${v.company}` : ''}`,
    `Email:   ${v.email}`,
    `Phone:   ${v.phone}`,
    '',
    `Crew requested (${people} ${people === 1 ? 'person' : 'people'}):`,
    ...crew.map((c) => `  ${c.work_date}  ${c.qty} x ${c.position}${c.call_time ? `, call ${fmtTime(c.call_time)}` : ''}${c.hours ? `, ${c.hours} hrs` : ''}${c.details ? ` (${c.details})` : ''}`),
    v.notes ? `\nNotes:\n${v.notes}` : null,
    '',
    'Open the inbox: https://requests.odoubleg.com/admin',
  ];
  return lines.filter((l) => l !== null).join('\n');
}

async function sendAlert(ref, value, crew, portal) {
  const { NOTIFY_TO, NOTIFY_FROM, SMTP_HOST, SMTP_PORT } = process.env;
  if (!NOTIFY_TO || !SMTP_HOST) return false;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 25,
    secure: false,
    name: 'requests.odoubleg.com',
    connectionTimeout: 20000,
  });
  await transport.sendMail({
    from: { name: 'O Double G Labor Requests', address: NOTIFY_FROM },
    to: NOTIFY_TO,
    replyTo: { name: value.name, address: value.email },
    subject: `Labor request ${ref}: ${value.event_name}${portal ? ' (client portal)' : ''}`,
    text: alertText(ref, value, crew, portal),
  });
  return true;
}

// A client changed a booked request from the client portal.
async function sendChangeAlert(r, lines, portal) {
  const { NOTIFY_TO, NOTIFY_FROM, SMTP_HOST, SMTP_PORT } = process.env;
  if (!NOTIFY_TO || !SMTP_HOST) return false;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(SMTP_PORT) || 25, secure: false, name: 'requests.odoubleg.com', connectionTimeout: 20000,
  });
  const text = [
    `${portal.client_name || r.company || r.name} changed booked request ${r.ref} in the client portal.`,
    `Changed by: ${portal.email}`,
    '',
    `Event: ${r.event_name}`,
    '',
    'What changed:',
    ...lines.map((l) => `  - ${l}`),
    '',
    r.lasso_event_id
      ? `This request is in Lasso as ${r.lasso_code || `event ${r.lasso_event_id}`}. Nothing has changed in Lasso yet: open the request and use "Apply to Lasso".`
      : 'This request is not in Lasso yet. "Create in Lasso" will use the changed details.',
    '',
    'Open the inbox: https://requests.odoubleg.com/admin',
  ].join('\n');
  await transport.sendMail({
    from: { name: 'O Double G Labor Requests', address: NOTIFY_FROM },
    to: NOTIFY_TO,
    replyTo: { name: r.name, address: r.email },
    subject: `Change to booked request ${r.ref}: ${r.event_name}`,
    text,
  });
  return true;
}

// Booking confirmation to the client (2026-12-12), sent as requests@odoubleg.com
// through Microsoft Graph so it lands like the portal's other client emails.
const DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = (s) => { const [y, m, d] = s.split('-').map(Number); return `${DAYN[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${MON[m - 1]} ${d}, ${y}`; };
const bookedMailReady = () => !!(process.env.BOOKED_MAIL_TENANT_ID && process.env.BOOKED_MAIL_CLIENT_ID && process.env.BOOKED_MAIL_CLIENT_SECRET && process.env.BOOKED_MAIL_FROM);

function bookedText(r) {
  const first = (r.name || '').trim().split(/\s+/)[0] || 'there';
  const people = r.crew.reduce((n, c) => n + c.qty, 0);
  return [
    `Hi ${first},`,
    '',
    `Good news: your labor request ${r.ref} is booked.`,
    '',
    `Event: ${r.event_name}`,
    `Dates: ${r.start_date === r.end_date ? fmtDay(r.start_date) : `${fmtDay(r.start_date)} to ${fmtDay(r.end_date)}`}`,
    r.venue ? `Venue: ${r.venue}${r.city_state ? `, ${r.city_state}` : ''}` : (r.city_state ? `Where: ${r.city_state}` : null),
    r.onsite_contact ? `On-site contact: ${r.onsite_contact}` : null,
    '',
    `Crew (${people} ${people === 1 ? 'person' : 'people'}):`,
    ...r.crew.map((c) => `  - ${fmtDay(c.work_date)}: ${c.qty} × ${c.position}${c.call_time ? `, call ${fmtTime(c.call_time)}` : ''}${c.hours ? `, about ${c.hours} hrs` : ''}${c.details ? ` (${c.details})` : ''}`),
    '',
    'We\'re scheduling your crew now. Crew names appear on the Booked events tab of the client portal once they\'re confirmed.',
    r.source === 'portal'
      ? 'Need to change something? Until one week before the event, sign in at https://client.odoubleg.com, open Labor requests and use "Change this request". Within the last week, please call 406.403.4354.'
      : 'Need to change something? Just reply to this email.',
    '',
    'Thank you for working with us.',
    'O Double G Live Productions',
  ].filter((l) => l !== null).join('\n');
}

async function sendBooked(r) {
  const e = process.env;
  if (!bookedMailReady()) throw new Error('Booking emails are not set up (BOOKED_MAIL_* in .env).');
  const tok = await fetch(`https://login.microsoftonline.com/${e.BOOKED_MAIL_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: e.BOOKED_MAIL_CLIENT_ID, client_secret: e.BOOKED_MAIL_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(20000),
  }).then((x) => x.json());
  if (!tok.access_token) throw new Error(`Microsoft sign-in for email failed: ${tok.error_description || tok.error || 'no token'}`);
  const to = r.portal_email || r.email;
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(e.BOOKED_MAIL_FROM)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: `Booked: ${r.event_name} (${r.ref})`,
        body: { contentType: 'Text', content: bookedText(r) },
        toRecipients: [{ emailAddress: { address: to } }],
      },
      saveToSentItems: true,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const out = await res.json().catch(() => ({}));
    throw new Error(`Email failed (${res.status}): ${(out.error && out.error.message) || ''}`);
  }
  return to;
}

module.exports = { sendAlert, alertText, sendChangeAlert, sendBooked, bookedText, bookedMailReady };
