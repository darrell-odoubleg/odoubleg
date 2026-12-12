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

module.exports = { sendAlert, alertText, sendChangeAlert };
