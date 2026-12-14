import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { one, q } from './db.js';
import { config } from './config.js';

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (prefix = '') => prefix + crypto.randomBytes(32).toString('base64url');

export const hashPassword = (p) => bcrypt.hash(p, 11);
export const checkPassword = (p, h) => bcrypt.compare(p, h);

export async function issueToken(userId, kind, { name = null, clientId = null, ttlSeconds = null } = {}) {
  const prefix = { api: 'talos_', oauth_access: 'tla_', oauth_refresh: 'tlr_', session: '' }[kind] ?? '';
  const token = randomToken(prefix);
  const expires = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null;
  await q(
    `INSERT INTO tokens (user_id, kind, token_hash, name, client_id, expires_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId, kind, sha256(token), name, clientId, expires]
  );
  return token;
}

// Talos MCP and API tokens are invitation only: admins and invited users have access.
export const isAdmin = (u) => !!u && config.adminUsernames.includes(u.username);
const withAccess = (u) => { const admin = isAdmin(u); return { ...u, is_admin: admin, mcp_access: admin || !!u.mcp_access }; };

export async function userForToken(token, kinds) {
  if (!token) return null;
  const row = await one(
    `UPDATE tokens SET last_used_at = now()
       WHERE token_hash = $1 AND kind = ANY($2) AND (expires_at IS NULL OR expires_at > now())
     RETURNING user_id`,
    [sha256(token), kinds]
  );
  if (!row) return null;
  const u = await one(`SELECT id, username, email, display_name, bio, avatar_url, mcp_access FROM users WHERE id = $1`, [row.user_id]);
  return u && withAccess(u);
}

export const SESSION_COOKIE = 'talos_session';

export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: config.scheme === 'https',
    maxAge: 30 * 24 * 3600 * 1000, path: '/',
    // host-only cookie: never shared with user apps on subdomains
  });
}

// Web UI: session cookie. API/MCP clients: Bearer token (api or oauth).
// A bearer token only works while its owner has MCP access (pass allowNoAccess to see who it was).
export async function resolveUser(req, { allowNoAccess = false } = {}) {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    const u = await userForToken(auth.slice(7).trim(), ['api', 'oauth_access']);
    return u && (u.mcp_access || allowNoAccess) ? u : null;
  }
  const cookie = req.cookies?.[SESSION_COOKIE];
  if (cookie) return userForToken(cookie, ['session']);
  return null;
}

export function attachUser() {
  return async (req, _res, next) => {
    try { req.user = await resolveUser(req); next(); } catch (e) { next(e); }
  };
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  next();
}

export const NO_ACCESS_MSG = `Connecting an AI to Talos is invitation only. If you have an invite code, enter it at ${config.platformUrl}/connect-ai.`;
export function requireMcpAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  if (!req.user.mcp_access) return res.status(403).json({ error: NO_ACCESS_MSG });
  next();
}
export function requireAdmin(req, res, next) {
  if (!req.user?.is_admin) return res.status(403).json({ error: 'Admins only' });
  next();
}

// Redeem an invite code for this user. Returns null on success, or an error message.
export async function redeemInvite(user, code) {
  code = String(code || '').trim().toUpperCase();
  if (!code) return 'Enter an invite code.';
  if (user.mcp_access) return null;
  const inv = await one(`UPDATE invites SET uses = uses + 1
      WHERE code = $1 AND revoked_at IS NULL AND uses < max_uses AND (expires_at IS NULL OR expires_at > now())
    RETURNING id`, [code]);
  if (!inv) return 'That invite code is invalid, used up or expired.';
  await q('INSERT INTO invite_redemptions (invite_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [inv.id, user.id]);
  await q('UPDATE users SET mcp_access = true WHERE id = $1', [user.id]);
  return null;
}

// Mutating cookie-authenticated requests must come from the platform origin
// (hosted apps live on sibling subdomains, which count as "same-site").
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  const origin = req.headers.origin;
  if (!origin) return next(); // non-browser client
  const allowed = [config.platformUrl, `http://localhost:${config.port}`, `http://127.0.0.1:${config.port}`];
  if (!allowed.includes(origin)) return res.status(403).json({ error: 'Cross-origin request rejected' });
  next();
}
