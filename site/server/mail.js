// Contact form and crew application emails go out through O Double G's Microsoft 365 with
// Microsoft Graph: the same app registration and requests@ mailbox the labor request site
// uses for its booking emails (Mail.Send, sending as MAIL_FROM). Reply-To is the visitor.
const ready = () => !!(process.env.MAIL_TENANT_ID && process.env.MAIL_CLIENT_ID && process.env.MAIL_CLIENT_SECRET && process.env.MAIL_FROM && process.env.CONTACT_TO);

let token = null;
async function graphToken() {
  if (token && token.exp > Date.now() + 60000) return token.value;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MAIL_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.MAIL_CLIENT_ID, client_secret: process.env.MAIL_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Microsoft sign-in failed: ${j.error_description ? j.error_description.split('\n')[0] : r.status}`);
  token = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return token.value;
}

async function send({ to, replyTo, subject, html }) {
  if (!ready()) throw new Error('Email is not set up (MAIL_* / CONTACT_TO in .env)');
  const message = {
    subject,
    body: { contentType: 'HTML', content: html },
    toRecipients: String(to).split(',').map((a) => a.trim()).filter(Boolean).map((address) => ({ emailAddress: { address } })),
  };
  if (replyTo) message.replyTo = [{ emailAddress: replyTo }];
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(process.env.MAIL_FROM)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await graphToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, saveToSentItems: true }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`Microsoft 365 refused the email: ${(j.error && j.error.message) || r.status}`); }
}

module.exports = { ready, send };
