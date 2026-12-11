// node scripts/test-alert.js  — sends a sample alert to NOTIFY_TO, to check email works.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { sendAlert } = require('../server/notify');
const today = new Date().toISOString().slice(0, 10);
sendAlert('L-TEST00', {
  event_name: 'TEST - email check, ignore', start_date: today, end_date: today, venue: '', address: '',
  city_state: 'Great Falls, MT', onsite_contact: '', name: 'O Double G test', company: '',
  email: 'requests@odoubleg.com', phone: '', notes: 'Sent by scripts/test-alert.js to check alerts reach the mailbox.',
}, [{ position: 'Stage Hand', qty: 2, work_date: today, call_time: '08:00', hours: 4, details: '' }])
  .then((sent) => console.log(sent ? `Sent to ${process.env.NOTIFY_TO}` : 'Alerts are off (NOTIFY_TO or SMTP_HOST not set)'))
  .catch((e) => { console.error('Failed:', e.message); process.exit(1); });
