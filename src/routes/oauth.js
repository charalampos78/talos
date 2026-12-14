// Minimal OAuth 2.1 authorization server (DCR + PKCE) so MCP clients like
// Claude.ai custom connectors and ChatGPT connectors can sign users in.
import express from 'express';
import crypto from 'node:crypto';
import { q, one } from '../db.js';
import { config } from '../config.js';
import { sha256, randomToken, issueToken, redeemInvite, isAdmin } from '../auth.js';
import { page, esc } from '../views.js';

const r = express.Router();
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const base = () => config.platformUrl;

const resourceMeta = (_req, res) => res.json({
  resource: `${base()}/mcp`,
  authorization_servers: [base()],
  bearer_methods_supported: ['header'],
  resource_name: 'Talos',
});
r.get('/.well-known/oauth-protected-resource', resourceMeta);
r.get('/.well-known/oauth-protected-resource/mcp', resourceMeta);

const asMeta = (_req, res) => res.json({
  issuer: base(),
  authorization_endpoint: `${base()}/oauth/authorize`,
  token_endpoint: `${base()}/oauth/token`,
  registration_endpoint: `${base()}/oauth/register`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: ['talos'],
});
r.get('/.well-known/oauth-authorization-server', asMeta);
r.get('/.well-known/openid-configuration', asMeta);

r.post('/oauth/register', express.json(), h(async (req, res) => {
  const uris = req.body?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || !uris.every((u) => /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/)/.test(u) || /^[a-z][a-z0-9+.-]*:\/\//.test(u))) {
    return res.status(400).json({ error: 'invalid_redirect_uri' });
  }
  const clientId = 'tc_' + crypto.randomBytes(16).toString('hex');
  const name = String(req.body?.client_name || 'MCP client').slice(0, 100);
  await q('INSERT INTO oauth_clients (client_id, client_name, redirect_uris) VALUES ($1,$2,$3)', [clientId, name, uris]);
  res.status(201).json({ client_id: clientId, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
}));

async function validateAuthRequest(p) {
  const client = await one('SELECT * FROM oauth_clients WHERE client_id=$1', [p.client_id]);
  if (!client) return 'Unknown client. Remove and re-add the connector.';
  if (!client.redirect_uris.includes(p.redirect_uri)) return 'redirect_uri does not match the registered client.';
  if (p.response_type !== 'code') return 'Only response_type=code is supported.';
  if (!p.code_challenge || (p.code_challenge_method || 'S256') !== 'S256') return 'PKCE (S256) is required.';
  return { client };
}

r.get('/oauth/authorize', h(async (req, res) => {
  const v = await validateAuthRequest(req.query);
  if (typeof v === 'string') return res.status(400).send(page('Authorization error', `<p>${esc(v)}</p>`));
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.mcp_access) return res.send(invitePage(req.user, v.client, req.originalUrl));
  const hidden = ['client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'response_type', 'scope']
    .map((k) => req.query[k] != null ? `<input type="hidden" name="${k}" value="${esc(req.query[k])}">` : '').join('');
  res.send(page('Connect to Talos', `
    <div class="consent">
      <div class="mark">◆</div>
      <h1>Connect <em>${esc(v.client.client_name)}</em> to Talos?</h1>
      <p>Signed in as <b>@${esc(req.user.username)}</b>. This AI will be able to create, deploy and manage your apps, read and write their databases, and post to your feed.</p>
      <form method="post" action="/oauth/authorize">${hidden}
        <button class="btn primary" name="decision" value="allow">Allow access</button>
        <button class="btn" name="decision" value="deny">Cancel</button>
      </form>
    </div>`));
}));

// Connecting an AI is invitation only: users without access enter an invite code before the consent screen.
const invitePage = (user, client, back, error = '') => page('Invitation only', `
    <div class="consent">
      <div class="mark">◆</div>
      <h1>Talos is invitation only</h1>
      <p>Signed in as <b>@${esc(user.username)}</b>. To connect <em>${esc(client.client_name)}</em> you need an invite code.</p>
      <form method="post" action="/oauth/invite">
        <input type="hidden" name="back" value="${esc(back)}">
        <input name="code" placeholder="Invite code" required autocomplete="off" autofocus>
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="btn primary">Continue</button>
      </form>
      <p class="small muted">No code? You can still use Talos on the web. Ask the Talos team for an invite.</p>
    </div>`);

r.post('/oauth/invite', express.urlencoded({ extended: false }), h(async (req, res) => {
  const back = String(req.body.back || '');
  if (!back.startsWith('/oauth/authorize?')) return res.status(400).send(page('Error', '<p>Bad request.</p>'));
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(back)}`);
  const err = await redeemInvite(req.user, req.body.code);
  if (!err) return res.redirect(back);
  const client = await one('SELECT * FROM oauth_clients WHERE client_id=$1', [new URL(back, base()).searchParams.get('client_id')]);
  res.status(400).send(invitePage(req.user, client || { client_name: 'your AI' }, back, err));
}));

r.post('/oauth/authorize', express.urlencoded({ extended: false }), h(async (req, res) => {
  const p = req.body;
  const v = await validateAuthRequest(p);
  if (typeof v === 'string') return res.status(400).send(page('Authorization error', `<p>${esc(v)}</p>`));
  if (!req.user) return res.status(401).send(page('Sign in required', '<p>Please sign in and try again.</p>'));
  if (!req.user.mcp_access) return res.status(403).send(invitePage(req.user, v.client, `/oauth/authorize?${new URLSearchParams(Object.fromEntries(['client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'response_type', 'scope'].filter((k) => p[k] != null).map((k) => [k, p[k]])))}`));
  const url = new URL(p.redirect_uri);
  if (p.state) url.searchParams.set('state', p.state);
  if (p.decision !== 'allow') {
    url.searchParams.set('error', 'access_denied');
    return res.redirect(url.toString());
  }
  const code = randomToken();
  await q(`INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, expires_at) VALUES ($1,$2,$3,$4,$5, now() + interval '5 minutes')`,
    [sha256(code), p.client_id, req.user.id, p.redirect_uri, p.code_challenge]);
  url.searchParams.set('code', code);
  res.redirect(url.toString());
}));

const hasAccess = async (userId) => {
  const u = await one('SELECT username, mcp_access FROM users WHERE id=$1', [userId]);
  return !!u && (u.mcp_access || isAdmin(u));
};

const tokenResponse = async (userId, clientId) => ({
  access_token: await issueToken(userId, 'oauth_access', { clientId, name: 'OAuth', ttlSeconds: 3600 * 24 }),
  token_type: 'Bearer',
  expires_in: 3600 * 24,
  refresh_token: await issueToken(userId, 'oauth_refresh', { clientId, ttlSeconds: 90 * 86400 }),
  scope: 'talos',
});

r.post('/oauth/token', express.urlencoded({ extended: false }), express.json(), h(async (req, res) => {
  const p = req.body || {};
  const fail = (error, desc) => res.status(400).json({ error, error_description: desc });
  if (p.grant_type === 'authorization_code') {
    const row = await one(`DELETE FROM oauth_codes WHERE code_hash=$1 RETURNING *`, [sha256(p.code || '')]);
    if (!row || new Date(row.expires_at) < new Date()) return fail('invalid_grant', 'Code is invalid or expired');
    if (p.client_id && p.client_id !== row.client_id) return fail('invalid_grant', 'client_id mismatch');
    if (p.redirect_uri && p.redirect_uri !== row.redirect_uri) return fail('invalid_grant', 'redirect_uri mismatch');
    const challenge = crypto.createHash('sha256').update(p.code_verifier || '').digest('base64url');
    if (challenge !== row.code_challenge) return fail('invalid_grant', 'PKCE verification failed');
    if (!(await hasAccess(row.user_id))) return fail('invalid_grant', 'Talos is invitation only');
    return res.json(await tokenResponse(row.user_id, row.client_id));
  }
  if (p.grant_type === 'refresh_token') {
    const row = await one(`DELETE FROM tokens WHERE token_hash=$1 AND kind='oauth_refresh' AND expires_at > now() RETURNING user_id, client_id`, [sha256(p.refresh_token || '')]);
    if (!row) return fail('invalid_grant', 'Refresh token is invalid or expired');
    if (!(await hasAccess(row.user_id))) return fail('invalid_grant', 'Talos is invitation only');
    return res.json(await tokenResponse(row.user_id, row.client_id));
  }
  fail('unsupported_grant_type', 'Use authorization_code or refresh_token');
}));

export default r;
