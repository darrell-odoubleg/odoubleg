// Email. Two separate paths:
//
// 1. Staff alerts (a client asked for a new password link) go straight to O Double G's
//    Microsoft 365 mail server over IPv6, like requests.odoubleg.com does. Needs
//    NOTIFY_TO + NOTIFY_FROM + SMTP_HOST, and an SPF TXT on client.odoubleg.com.
//
// 2. Emails to clients (welcome / set-password links) need a real mailbox, because
//    this server's IPv6 address has no reverse DNS and Gmail etc. refuse direct mail.
//    Sent from requests@odoubleg.com (a shared mailbox, so no password) through
//    Microsoft Graph with an app registration in the O Double G tenant that has the
//    Mail.Send application permission: CLIENT_MAIL_TENANT_ID / CLIENT_MAIL_CLIENT_ID /
//    CLIENT_MAIL_CLIENT_SECRET / CLIENT_MAIL_FROM. (CLIENT_SMTP_* also works for a
//    mailbox with SMTP AUTH.) Until one is set, staff copy the link from /staff.
const nodemailer = require('nodemailer');

const graphReady = () => {
  const e = process.env;
  return !!(e.CLIENT_MAIL_TENANT_ID && e.CLIENT_MAIL_CLIENT_ID && e.CLIENT_MAIL_CLIENT_SECRET && e.CLIENT_MAIL_FROM);
};
const smtpReady = () => {
  const { CLIENT_SMTP_HOST, CLIENT_SMTP_USER, CLIENT_SMTP_PASS } = process.env;
  return !!(CLIENT_SMTP_HOST && CLIENT_SMTP_USER && CLIENT_SMTP_PASS);
};
function clientMailReady() {
  return graphReady() || smtpReady();
}

let graphToken = null;
async function graphAccessToken() {
  if (graphToken && graphToken.expires > Date.now() + 60000) return graphToken.value;
  const e = process.env;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(e.CLIENT_MAIL_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: e.CLIENT_MAIL_CLIENT_ID,
      client_secret: e.CLIENT_MAIL_CLIENT_SECRET,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
    signal: AbortSignal.timeout(20000),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error(`Microsoft sign-in failed: ${out.error_description || out.error || res.status}`);
  graphToken = { value: out.access_token, expires: Date.now() + (out.expires_in || 3600) * 1000 };
  return graphToken.value;
}

async function sendViaGraph({ to, subject, text }) {
  const from = process.env.CLIENT_MAIL_FROM;
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await graphAccessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: 'Text', content: text },
        from: { emailAddress: { name: 'O Double G Live Productions', address: from } },
        toRecipients: [{ emailAddress: { address: to } }],
      },
      saveToSentItems: true,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status !== 202) {
    const out = await res.json().catch(() => ({}));
    throw new Error(`Graph sendMail ${res.status}: ${(out.error && out.error.message) || ''}`);
  }
  return true;
}

async function sendToClient({ to, subject, text }) {
  if (graphReady()) return sendViaGraph({ to, subject, text });
  if (!smtpReady()) return false;
  const e = process.env;
  const transport = nodemailer.createTransport({
    host: e.CLIENT_SMTP_HOST,
    port: Number(e.CLIENT_SMTP_PORT) || 587,
    secure: Number(e.CLIENT_SMTP_PORT) === 465,
    requireTLS: Number(e.CLIENT_SMTP_PORT) !== 465,
    auth: { user: e.CLIENT_SMTP_USER, pass: e.CLIENT_SMTP_PASS },
    connectionTimeout: 20000,
  });
  await transport.sendMail({
    from: { name: 'O Double G Live Productions', address: e.CLIENT_SMTP_FROM || e.CLIENT_SMTP_USER },
    to,
    subject,
    text,
  });
  return true;
}

async function alertStaff({ subject, text, replyTo }) {
  const { NOTIFY_TO, NOTIFY_FROM, SMTP_HOST, SMTP_PORT } = process.env;
  if (!NOTIFY_TO || !NOTIFY_FROM || !SMTP_HOST) return false;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 25,
    secure: false,
    name: 'client.odoubleg.com',
    connectionTimeout: 20000,
  });
  await transport.sendMail({
    from: { name: 'O Double G Client Portal', address: NOTIFY_FROM },
    to: NOTIFY_TO,
    replyTo,
    subject,
    text,
  });
  return true;
}

function welcomeText(name, clientName, link) {
  return [
    `Hi ${name},`,
    '',
    `O Double G Live Productions has set up a client portal login for you${clientName ? ` (${clientName})` : ''}.`,
    'In the portal you can request event labor, follow your requests, see your booked events and download your documents.',
    '',
    `Choose your password here (the link works for ${link.days} days):`,
    link.url,
    '',
    'After that, sign in any time at https://client.odoubleg.com',
    '',
    'Questions? Reply to this email or call us.',
    'O Double G Live Productions',
  ].join('\n');
}

function resetText(name, link) {
  return [
    `Hi ${name},`,
    '',
    'Here is a link to choose a new password for the O Double G client portal.',
    `It works for ${link.days === 1 ? '24 hours' : `${link.days} days`} and only once:`,
    link.url,
    '',
    "If you didn't ask for this, you can ignore this email.",
    'O Double G Live Productions',
  ].join('\n');
}

// Sent to the client after they change a booked request (2026-12-12).
function changeText(name, ref, eventName, changes) {
  return [
    `Hi ${name},`,
    '',
    `We received your changes to booked labor request ${ref} (${eventName}):`,
    '',
    ...changes.map((c) => `  - ${c}`),
    '',
    'Our team will review them and update your crew schedule. If a change affects your quote or we can\'t staff it, we\'ll be in touch.',
    'You can see the request any time at https://client.odoubleg.com',
    '',
    'Questions? Reply to this email or call us.',
    'O Double G Live Productions',
  ].join('\n');
}

module.exports = { clientMailReady, graphReady, sendToClient, alertStaff, welcomeText, resetText, changeText };
