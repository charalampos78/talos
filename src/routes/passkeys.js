// Passkeys: sign in with Face ID / Touch ID / a security key instead of a password.
// Works on talos.buzee.net in any modern browser, and inside the Talos iPhone app (its web view
// may use passkeys because the app declares webcredentials:talos.buzee.net; see
// /.well-known/apple-app-site-association in server.js).
import express from 'express';
import crypto from 'node:crypto';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { q, one, many } from '../db.js';
import { config } from '../config.js';
import { issueToken, setSessionCookie, requireUser } from '../auth.js';
import { publicUser } from '../services/social.js';

const r = express.Router();
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const rpID = config.platformHost;
const origin = config.platformUrl;
const CHALLENGE_COOKIE = 'talos_wa';

// One pending ceremony per browser, kept server-side and pointed to by a short-lived cookie.
async function saveChallenge(res, challenge, userId = null) {
  const id = crypto.randomBytes(18).toString('base64url');
  await q(`DELETE FROM webauthn_challenges WHERE expires_at < now()`);
  await q(`INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ($1,$2,$3, now() + interval '5 minutes')`, [id, challenge, userId]);
  res.cookie(CHALLENGE_COOKIE, id, { httpOnly: true, sameSite: 'strict', secure: config.scheme === 'https', maxAge: 5 * 60 * 1000, path: '/api/auth/passkey' });
}
async function takeChallenge(req, res) {
  const id = req.cookies?.[CHALLENGE_COOKIE];
  res.clearCookie(CHALLENGE_COOKIE, { path: '/api/auth/passkey' });
  if (!id) return null;
  return one(`DELETE FROM webauthn_challenges WHERE id=$1 AND expires_at > now() RETURNING challenge, user_id`, [id]);
}
const fail = (res, msg) => res.status(400).json({ error: msg });

// A readable label for the device a passkey was made on.
function deviceName(ua = '') {
  if (/TalosApp/.test(ua) || /iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Passkey';
}

// ---------- add a passkey (signed in) ----------
r.post('/passkey/register/options', requireUser, h(async (req, res) => {
  const existing = await many('SELECT id, transports FROM passkeys WHERE user_id=$1', [req.user.id]);
  const options = await generateRegistrationOptions({
    rpName: 'Talos', rpID,
    userName: req.user.username, userDisplayName: req.user.display_name || req.user.username,
    userID: new TextEncoder().encode(String(req.user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports || undefined })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  await saveChallenge(res, options.challenge, req.user.id);
  res.json(options);
}));

r.post('/passkey/register/verify', requireUser, h(async (req, res) => {
  const ch = await takeChallenge(req, res);
  if (!ch || String(ch.user_id) !== String(req.user.id)) return fail(res, 'That took too long. Try again.');
  let v;
  try {
    v = await verifyRegistrationResponse({ response: req.body?.response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false });
  } catch (e) { return fail(res, `Passkey not accepted: ${e.message}`); }
  if (!v.verified || !v.registrationInfo) return fail(res, 'Passkey not accepted.');
  const { credential } = v.registrationInfo;
  await q(`INSERT INTO passkeys (id, user_id, public_key, counter, transports, name) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (id) DO NOTHING`,
    [credential.id, req.user.id, Buffer.from(credential.publicKey), credential.counter, credential.transports || null, deviceName(req.headers['user-agent'])]);
  res.json({ ok: true });
}));

// ---------- sign in with a passkey ----------
r.post('/passkey/login/options', h(async (_req, res) => {
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred', allowCredentials: [] });
  await saveChallenge(res, options.challenge);
  res.json(options);
}));

r.post('/passkey/login/verify', h(async (req, res) => {
  const response = req.body?.response;
  const ch = await takeChallenge(req, res);
  if (!ch) return fail(res, 'That took too long. Try again.');
  const pk = response?.id && await one('SELECT * FROM passkeys WHERE id=$1', [response.id]);
  if (!pk) return res.status(401).json({ error: 'This passkey isn\'t registered with Talos. Sign in with your password, then turn on Face ID in Settings.' });
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false,
      credential: { id: pk.id, publicKey: new Uint8Array(pk.public_key), counter: Number(pk.counter), transports: pk.transports || undefined },
    });
  } catch (e) { return res.status(401).json({ error: `Passkey not accepted: ${e.message}` }); }
  if (!v.verified) return res.status(401).json({ error: 'Passkey not accepted.' });
  await q('UPDATE passkeys SET counter=$2, last_used_at=now() WHERE id=$1', [pk.id, v.authenticationInfo.newCounter]);
  const u = await one('SELECT * FROM users WHERE id=$1', [pk.user_id]);
  setSessionCookie(res, await issueToken(u.id, 'session', { ttlSeconds: 30 * 86400 }));
  res.json({ user: publicUser(u) });
}));

// ---------- manage ----------
r.get('/passkeys', requireUser, h(async (req, res) => {
  res.json({ passkeys: await many('SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id=$1 ORDER BY created_at', [req.user.id]) });
}));
r.delete('/passkeys/:id', requireUser, h(async (req, res) => {
  await q('DELETE FROM passkeys WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

export default r;
