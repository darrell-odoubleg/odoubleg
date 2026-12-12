// "Sign in with Microsoft" for O Double G staff (Microsoft 365 / Entra ID, O Double G
// tenant only). Shared by the O Double G apps (2026-12-12); keep the copies the same.
//
//   require('./msauth').mount(app, {
//     signIn(req, profile) -> user row or null (profile = { email, name, oid })
//     setSession(req, user)  // put the user in req.session
//     after: '/admin',       // where to go once signed in
//     loginPage: '/login.html',
//   });
//
// Needs MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and PUBLIC_BASE_URL in .env; until
// they are set the button is hidden and the routes say it isn't set up.
// Authorization-code flow with PKCE, state and nonce. The ID token comes straight from
// Microsoft's token endpoint over TLS, so its claims are checked but its signature is
// not (OpenID Connect Core 3.1.3.7).
const crypto = require('crypto');

const b64url = (buf) => buf.toString('base64url');
const ready = () => !!(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET && process.env.PUBLIC_BASE_URL);
const redirectUri = () => `${process.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/auth/microsoft/callback`;

function mount(app, opts) {
  const fail = (res, msg) => res.redirect(`${opts.loginPage}?ms_error=${encodeURIComponent(msg)}`);

  app.get('/auth/microsoft/status', (req, res) => res.json({ enabled: ready() }));

  app.get('/auth/microsoft', (req, res) => {
    if (!ready()) return fail(res, 'Microsoft sign-in is not set up yet. Use your password.');
    const verifier = b64url(crypto.randomBytes(32));
    const state = b64url(crypto.randomBytes(16));
    const nonce = b64url(crypto.randomBytes(16));
    req.session.msauth = { state, nonce, verifier, at: Date.now() };
    req.session.save(() => {
      const q = new URLSearchParams({
        client_id: process.env.MS_CLIENT_ID,
        response_type: 'code',
        redirect_uri: redirectUri(),
        response_mode: 'query',
        scope: 'openid profile email',
        state,
        nonce,
        code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      res.redirect(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MS_TENANT_ID)}/oauth2/v2.0/authorize?${q}`);
    });
  });

  app.get('/auth/microsoft/callback', async (req, res) => {
    const pending = req.session && req.session.msauth;
    if (req.session) delete req.session.msauth;
    if (req.query.error) {
      console.warn('Microsoft sign-in error:', req.query.error, String(req.query.error_description || '').slice(0, 200));
      return fail(res, req.query.error === 'access_denied' ? 'Microsoft sign-in was cancelled.' : 'Microsoft sign-in did not work. Please try again.');
    }
    if (!pending || !req.query.state || req.query.state !== pending.state || Date.now() - pending.at > 10 * 60 * 1000) {
      return fail(res, 'That sign-in took too long or was started in another window. Please try again.');
    }
    try {
      const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
        method: 'POST',
        body: new URLSearchParams({
          client_id: process.env.MS_CLIENT_ID,
          client_secret: process.env.MS_CLIENT_SECRET,
          grant_type: 'authorization_code',
          code: String(req.query.code || ''),
          redirect_uri: redirectUri(),
          code_verifier: pending.verifier,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const tok = await r.json().catch(() => ({}));
      if (!r.ok || !tok.id_token) throw new Error(`token ${r.status} ${tok.error || ''} ${String(tok.error_description || '').slice(0, 160)}`);
      const claims = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString('utf8'));
      const now = Math.floor(Date.now() / 1000);
      if (claims.aud !== process.env.MS_CLIENT_ID) throw new Error('wrong audience');
      if (claims.tid !== process.env.MS_TENANT_ID) throw new Error('wrong tenant');
      if (claims.nonce !== pending.nonce) throw new Error('wrong nonce');
      if (!claims.exp || claims.exp < now - 60) throw new Error('expired token');
      const email = String(claims.email || claims.preferred_username || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('no email in token');
      const profile = { email, name: String(claims.name || email.split('@')[0]).slice(0, 120), oid: claims.oid };
      const user = await opts.signIn(req, profile);
      if (!user) return fail(res, `${email} can't sign in here. Ask Darrell to add you.`);
      req.session.regenerate((err) => {
        if (err) return fail(res, 'Could not sign in. Please try again.');
        opts.setSession(req, user);
        req.session.save(() => res.redirect(opts.after));
      });
    } catch (e) {
      console.error('Microsoft sign-in failed:', e.message);
      fail(res, 'Microsoft sign-in did not work. Please try again.');
    }
  });
}

module.exports = { mount, ready };
