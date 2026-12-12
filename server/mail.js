// Email. Two separate paths:
//
// 1. Staff alerts (a client asked for a new password link) go straight to O Double G's
//    Microsoft 365 mail server over IPv6, like requests.odoubleg.com does. Needs
//    NOTIFY_TO + NOTIFY_FROM + SMTP_HOST, and an SPF TXT on client.odoubleg.com.
//
// 2. Emails to clients (welcome / set-password links) need a real mailbox, because
//    this server's IPv6 address has no reverse DNS and Gmail etc. refuse direct mail.
//    Off until CLIENT_SMTP_HOST/USER/PASS are set (e.g. smtp.office365.com:587 with
//    an O Double G mailbox). Until then staff copy the link from /staff and send it.
const nodemailer = require('nodemailer');

function clientMailReady() {
  const { CLIENT_SMTP_HOST, CLIENT_SMTP_USER, CLIENT_SMTP_PASS } = process.env;
  return !!(CLIENT_SMTP_HOST && CLIENT_SMTP_USER && CLIENT_SMTP_PASS);
}

async function sendToClient({ to, subject, text }) {
  if (!clientMailReady()) return false;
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

module.exports = { clientMailReady, sendToClient, alertStaff, welcomeText, resetText };
