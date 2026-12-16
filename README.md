# odoubleg.com website

New public website for O Double G Live Productions, replacing the WordPress site (built 2026-12-16).
Design follows the business card: dark stage, white light beams, royal-blue floor, chrome OGG logo.

- Express + better-sqlite3, pm2 `odoubleg-site`, 127.0.0.1:5900, nginx + certbot.
- Preview at https://new.odoubleg.com (noindex); odoubleg.com still points at WordPress until switched.
- Pages are blocks in `db/site.db` (not in git). `server/seed/pages.js` only fills an empty database: never reseed a live site.
- Editor at `/admin`: "Sign in with Microsoft" (O Double G tenant, auto-creates the login) or password
  (`node scripts/user.js <email> "<name>"`). Idle sign-out 30 minutes. Page versions kept (last 50).
- Contact form and crew applications email `CONTACT_TO` (requests@odoubleg.com) via Microsoft Graph as requests@,
  and are kept under Messages. The crew application never asks for SSN or birth date.
- `server/msauth.js` and `public/admin/msauth-button.js` are copies of the shared O Double G files; keep them identical.
- When switching to odoubleg.com: point DNS at this server, add odoubleg.com + www to nginx/certbot,
  set PUBLIC_BASE_URL=https://odoubleg.com and add https://odoubleg.com/auth/microsoft/callback to the app registration.
