// Sends one test email through the client-mail path:  node scripts/test-client-mail.js <to>
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mail = require('../server/mail');
const to = process.argv[2];
if (!to) { console.error('Usage: node scripts/test-client-mail.js <to>'); process.exit(1); }
if (!mail.clientMailReady()) { console.error('Client email is not set up (.env CLIENT_MAIL_* or CLIENT_SMTP_*).'); process.exit(1); }
mail.sendToClient({ to, subject: 'O Double G client portal: test email', text: 'This is a test from client.odoubleg.com. Client emails are working.' })
  .then(() => console.log(`Sent to ${to} from ${process.env.CLIENT_MAIL_FROM || process.env.CLIENT_SMTP_USER}`))
  .catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
