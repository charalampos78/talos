import express from 'express';
import { q, one, many } from '../db.js';
import { config } from '../config.js';
import { hashPassword, checkPassword, issueToken, setSessionCookie, SESSION_COOKIE, sha256, requireUser, requireMcpAccess, requireAdmin, redeemInvite } from '../auth.js';
import crypto from 'node:crypto';
import * as apps from '../services/apps.js';
import * as social from '../services/social.js';
import { ownedApp, deployAndWait, deploymentStatus, ship, createUploadUrl } from '../services/ship.js';
import { archiveToFiles, downloadArchive } from '../services/archive.js';
import { claimOwned } from './files.js';
import fs from 'node:fs';
const PRESETS = new Set(JSON.parse(fs.readFileSync(new URL('../../public/avatars/index.json', import.meta.url))).map((b) => b.id));
export const presetUrl = (id) => `${config.platformUrl}/avatars/${id}.svg`;
const randomPreset = () => { const a = [...PRESETS]; return a[Math.floor(Math.random() * a.length)]; };
import { remove as removeUpload, fileUrl } from '../services/storage.js';
import passkeys from './passkeys.js';

const r = express.Router();
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- auth ----------
r.post('/auth/signup', h(async (req, res) => {
  const { email, password, username, display_name } = req.body || {};
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '')) return res.status(400).json({ error: 'Valid email required' });
  if (!/^[a-z0-9_]{3,24}$/.test(username || '')) return res.status(400).json({ error: 'Username: 3-24 lowercase letters, numbers, underscores' });
  if ((password || '').length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (await one('SELECT 1 FROM users WHERE username=$1 OR email=$2', [username, email.toLowerCase()])) return res.status(409).json({ error: 'Username or email already registered' });
  const user = await one(`INSERT INTO users (username, email, password_hash, display_name, avatar_url) VALUES ($1,$2,$3,$4,$5) RETURNING id, username, email, display_name, bio, avatar_url`,
    [username, email.toLowerCase(), await hashPassword(password), display_name || username, presetUrl(randomPreset())]);
  setSessionCookie(res, await issueToken(user.id, 'session', { ttlSeconds: 30 * 86400 }));
  res.json({ user });
}));

r.post('/auth/login', h(async (req, res) => {
  const { login, password } = req.body || {};
  const u = await one('SELECT * FROM users WHERE email=$1 OR username=$1', [String(login || '').toLowerCase()]);
  if (!u || !(await checkPassword(password || '', u.password_hash))) return res.status(401).json({ error: 'Wrong email/username or password' });
  setSessionCookie(res, await issueToken(u.id, 'session', { ttlSeconds: 30 * 86400 }));
  res.json({ user: social.publicUser(u) });
}));

r.use('/auth', passkeys);

r.post('/auth/logout', h(async (req, res) => {
  const c = req.cookies?.[SESSION_COOKIE];
  if (c) await q('DELETE FROM tokens WHERE token_hash=$1', [sha256(c)]);
  res.clearCookie(SESSION_COOKIE);
  res.json({ ok: true });
}));

r.get('/me', h(async (req, res) => res.json({ user: req.user || null, platform: { apps_domain: config.appsDomain, mcp_url: `${config.platformUrl}/mcp` } })));

r.patch('/me', requireUser, h(async (req, res) => {
  const { display_name, bio, avatar_upload_id, avatar_preset } = req.body || {};
  if (avatar_preset !== undefined) {
    if (!PRESETS.has(avatar_preset)) return res.status(400).json({ error: 'Unknown avatar' });
    const before = await one('SELECT avatar_upload_id FROM users WHERE id=$1', [req.user.id]);
    await q('UPDATE users SET avatar_url=$1, avatar_upload_id=NULL WHERE id=$2', [presetUrl(avatar_preset), req.user.id]);
    if (before?.avatar_upload_id) { const old = await one('SELECT * FROM uploads WHERE id=$1', [before.avatar_upload_id]); if (old) await removeUpload(old); }
  }
  // Avatars must be images uploaded to Talos (stored in S3 under this user), not arbitrary URLs.
  const avatar = await claimOwned(req.user.id, avatar_upload_id, 'avatar');
  const before = avatar ? await one('SELECT avatar_upload_id FROM users WHERE id=$1', [req.user.id]) : null;
  const u = await one(`UPDATE users SET display_name=COALESCE($1,display_name), bio=COALESCE($2,bio),
                         avatar_upload_id=COALESCE($3,avatar_upload_id), avatar_url=COALESCE($4,avatar_url) WHERE id=$5
                       RETURNING id, username, email, display_name, bio, avatar_url`,
    [display_name?.slice(0, 60), bio?.slice(0, 500), avatar?.id ?? null, avatar ? fileUrl(avatar.id) : null, req.user.id]);
  if (before?.avatar_upload_id && before.avatar_upload_id !== avatar.id) {
    const old = await one('SELECT * FROM uploads WHERE id=$1', [before.avatar_upload_id]);
    if (old) await removeUpload(old);
  }
  res.json({ user: u });
}));

// ---------- invites (MCP access is invitation only) ----------
r.post('/invites/redeem', requireUser, h(async (req, res) => {
  const err = await redeemInvite(req.user, req.body?.code);
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
}));

r.get('/admin/invites', requireAdmin, h(async (_req, res) => {
  res.json({ invites: await many(`SELECT i.id, i.code, i.note, i.max_uses, i.uses, i.expires_at, i.revoked_at, i.created_at,
      COALESCE(array_agg(u.username ORDER BY r.created_at) FILTER (WHERE u.id IS NOT NULL), '{}') AS redeemed_by
    FROM invites i LEFT JOIN invite_redemptions r ON r.invite_id = i.id LEFT JOIN users u ON u.id = r.user_id
    GROUP BY i.id ORDER BY i.id DESC LIMIT 200`) });
}));
r.post('/admin/invites', requireAdmin, h(async (req, res) => {
  const { note = '', max_uses = 1, expires_days } = req.body || {};
  const uses = Math.min(Math.max(parseInt(max_uses, 10) || 1, 1), 1000);
  const days = parseInt(expires_days, 10);
  const code = crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').toUpperCase();
  const invite = await one(`INSERT INTO invites (code, note, max_uses, created_by, expires_at)
    VALUES ($1,$2,$3,$4, CASE WHEN $5::int > 0 THEN now() + make_interval(days => $5::int) END) RETURNING *`,
    [code, String(note).slice(0, 200), uses, req.user.id, days > 0 ? days : null]);
  res.json({ invite });
}));
r.delete('/admin/invites/:id', requireAdmin, h(async (req, res) => {
  await q('UPDATE invites SET revoked_at = now() WHERE id=$1 AND revoked_at IS NULL', [req.params.id]);
  res.json({ ok: true });
}));
r.get('/admin/users', requireAdmin, h(async (_req, res) => {
  const users = await many(`SELECT id, username, display_name, avatar_url, mcp_access, created_at FROM users ORDER BY id DESC LIMIT 500`);
  res.json({ users: users.map((u) => ({ ...u, is_admin: config.adminUsernames.includes(u.username) })) });
}));
r.post('/admin/users/:username/access', requireAdmin, h(async (req, res) => {
  const on = !!req.body?.on;
  const u = await one('UPDATE users SET mcp_access=$1 WHERE username=$2 RETURNING id', [on, req.params.username]);
  if (!u) return res.status(404).json({ error: 'No such user' });
  // Revoking signs their AI clients out right away (tokens stop working anyway; this tidies up).
  if (!on) await q(`DELETE FROM tokens WHERE user_id=$1 AND kind IN ('api','oauth_access','oauth_refresh')`, [u.id]);
  res.json({ ok: true });
}));

// ---------- API tokens (for MCP clients that use a header, CLIs, CI) ----------
r.get('/tokens', requireUser, h(async (req, res) => {
  res.json({ tokens: await many(`SELECT id, kind, name, client_id, created_at, last_used_at FROM tokens WHERE user_id=$1 AND kind IN ('api','oauth_access') AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC`, [req.user.id]) });
}));
r.post('/tokens', requireMcpAccess, h(async (req, res) => {
  const token = await issueToken(req.user.id, 'api', { name: String(req.body?.name || 'API token').slice(0, 60) });
  res.json({ token });
}));
r.delete('/tokens/:id', requireUser, h(async (req, res) => {
  await q('DELETE FROM tokens WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

// ---------- marketplace ----------
r.get('/apps', h(async (req, res) => {
  const { sort, q: search, tag, owner, offset } = req.query;
  const rows = await social.listApps({ viewer: req.user, sort, search, tag, owner, offset: Number(offset) || 0 });
  res.json({ apps: rows.map((a) => social.publicApp(a, req.user)) });
}));
r.get('/my/apps', requireUser, h(async (req, res) => {
  res.json({ apps: (await social.myApps(req.user)).map((a) => social.publicApp(a, req.user)) });
}));
r.get('/apps/:slug', h(async (req, res) => {
  const a = await social.getAppBySlug(req.params.slug, req.user);
  if (!a) return res.status(404).json({ error: 'App not found' });
  const out = social.publicApp(a, req.user);
  if (req.user?.id === a.owner_id) {
    out.database = { name: a.db_name, url_inside_app: 'available as $DATABASE_URL' };
    out.deployments = (await many(`SELECT id, status, runtime, message, source, changes, created_at, finished_at, CASE WHEN status='failed' THEN right(log, 3000) END AS log_tail
      FROM deployments WHERE app_id=$1 ORDER BY id DESC LIMIT 15`, [a.id])).map(({ log_tail, ...d }) => ({
      ...d, error: log_tail ? (log_tail.match(/✖ ([^\n]+)/g) || []).pop()?.slice(2) || null : null,
    }));
  }
  res.json({ app: out });
}));
r.post('/apps', requireUser, h(async (req, res) => {
  const a = await apps.createApp(req.user, req.body || {});
  res.status(201).json({ app: social.publicApp(a, req.user) });
}));
r.patch('/apps/:slug', requireUser, h(async (req, res) => {
  const owned = await ownedApp(req.user, req.params.slug);
  if (req.body?.icon_upload_id) {
    const icon = await claimOwned(req.user.id, req.body.icon_upload_id, 'app_icon', { appId: owned.id });
    await q('UPDATE apps SET icon_upload_id=$1, icon_auto=false WHERE id=$2', [icon.id, owned.id]);
  }
  const a = await apps.updateApp(await ownedApp(req.user, req.params.slug), req.body || {});
  res.json({ app: social.publicApp(a, req.user) });
}));
r.delete('/apps/:slug', requireUser, h(async (req, res) => {
  await apps.deleteApp(await ownedApp(req.user, req.params.slug));
  res.json({ ok: true });
}));
r.post('/apps/:slug/star', requireUser, h(async (req, res) => {
  const a = await social.getAppBySlug(req.params.slug, req.user);
  if (!a) return res.status(404).json({ error: 'App not found' });
  await social.toggleStar(a, req.user, req.body?.on !== false);
  res.json({ ok: true });
}));

// ---------- source & deploys ----------
r.get('/apps/:slug/files', requireUser, h(async (req, res) => {
  const a = await ownedApp(req.user, req.params.slug);
  if (req.query.path) return res.json(await apps.readFile(a.slug, req.query.path));
  res.json({ files: await apps.listFiles(a.slug) });
}));
r.put('/apps/:slug/files', requireUser, h(async (req, res) => {
  const a = await ownedApp(req.user, req.params.slug);
  res.json(await apps.writeFiles(a.slug, req.body?.files, { replace: !!req.body?.replace }));
}));
r.post('/apps/:slug/deploy', requireUser, h(async (req, res) => {
  const a = await ownedApp(req.user, req.params.slug);
  if (req.body?.files) await apps.writeFiles(a.slug, req.body.files, { replace: req.body.replace !== false });
  res.json(await deployAndWait(a, { message: req.body?.message, waitMs: 5000, source: req.headers.authorization ? 'api' : 'redeploy' }));
}));
r.get('/deployments/:id', requireUser, h(async (req, res) => {
  const d = await one(`SELECT a.owner_id FROM deployments d JOIN apps a ON a.id=d.app_id WHERE d.id=$1`, [req.params.id]);
  if (!d || d.owner_id !== req.user.id) return res.status(404).json({ error: 'Not found' });
  const full = await one('SELECT log FROM deployments WHERE id=$1', [req.params.id]);
  res.json({ ...(await deploymentStatus(req.params.id)), log: full.log });
}));
r.get('/apps/:slug/logs', requireUser, h(async (req, res) => {
  res.json({ logs: await apps.appLogs(await ownedApp(req.user, req.params.slug), Number(req.query.tail) || 200) });
}));
r.put('/apps/:slug/env', requireUser, h(async (req, res) => {
  const a = await apps.setEnv(await ownedApp(req.user, req.params.slug), req.body?.set, { unset: req.body?.unset || [] });
  res.json({ env_keys: Object.keys(a.env) });
}));
r.post('/apps/:slug/restart', requireUser, h(async (req, res) => {
  const a = await apps.restartApp(await ownedApp(req.user, req.params.slug));
  res.json({ status: a.status });
}));
// ---------- archive uploads (fast path: no file contents in tool calls) ----------
const rawBody = express.raw({ type: () => true, limit: '60mb' });

async function ingestArchive(app, buf, { deploy, message, source }) {
  const files = await archiveToFiles(buf);
  await apps.writeFiles(app.slug, files, { replace: true });
  const result = { app: app.slug, files_received: files.length };
  if (!deploy) return result;
  return { ...result, ...(await deployAndWait(app, { message, source, waitMs: 90_000 })) };
}

// Token-authenticated upload link (handed out by the get_upload_url MCP tool).
r.all('/upload/:token', rawBody, h(async (req, res) => {
  if (!['PUT', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Use PUT or POST with the archive as the raw body' });
  if (/multipart\/form-data/i.test(req.headers['content-type'] || '')) return res.status(400).json({ error: 'Send the archive as the raw body: curl -X PUT --data-binary @app.zip <url> (not -F)' });
  const t = await one(`UPDATE upload_tokens SET uses = uses + 1 WHERE token_hash=$1 AND expires_at > now() AND uses < 50 RETURNING *`, [sha256(req.params.token)]);
  if (!t) return res.status(401).json({ error: 'Upload link is invalid or expired. Ask Talos for a new one (get_upload_url).' });
  const app = await one('SELECT * FROM apps WHERE id=$1', [t.app_id]);
  // The first upload uses the message given to get_upload_url; later ones pass ?message=.
  res.json(await ingestArchive(app, req.body, { deploy: t.auto_deploy, message: req.query.message || (t.uses === 1 ? t.message : null), source: 'ai_upload' }));
}));

// Signed-in upload from the web UI (drag and drop a zip).
r.post('/apps/:slug/archive', requireUser, rawBody, h(async (req, res) => {
  const app = await ownedApp(req.user, req.params.slug);
  res.json(await ingestArchive(app, req.body, { deploy: req.query.deploy !== '0', message: req.query.message, source: 'web_upload' }));
}));

r.post('/apps/:slug/import', requireUser, h(async (req, res) => {
  const app = await ownedApp(req.user, req.params.slug);
  const files = await downloadArchive(String(req.body?.url || ''));
  await apps.writeFiles(app.slug, files, { replace: true });
  res.json({ files_received: files.length, ...(await deployAndWait(app, { message: `Imported from ${req.body.url}`, source: 'import', waitMs: 5000 })) });
}));

r.post('/apps/:slug/upload-url', requireUser, h(async (req, res) => {
  res.json(await createUploadUrl(req.user, await ownedApp(req.user, req.params.slug), { autoDeploy: req.body?.auto_deploy !== false }));
}));

r.post('/ship', requireUser, h(async (req, res) => res.json(await ship(req.user, { ...req.body, waitMs: 5000, source: 'api' }))));

// ---------- social ----------
r.get('/feed', h(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 50);
  const posts = await social.feed({ viewer: req.user, scope: req.query.scope, username: req.query.user, appSlug: req.query.app, before: req.query.before ? Number(req.query.before) : undefined, limit });
  res.json({ posts, next: posts.length === limit ? posts[posts.length - 1].id : null });
}));
r.get('/posts/:id', h(async (req, res) => {
  const p = await social.getPost(Number(req.params.id) || 0, req.user);
  if (!p) return res.status(404).json({ error: 'Post not found' });
  res.json({ post: p.post });
}));
r.get('/suggestions', h(async (req, res) => {
  const viewer = req.user?.id ?? 0;
  const users = await many(`SELECT u.id, u.username, u.display_name, u.avatar_url, u.bio,
      (SELECT count(*) FROM apps a WHERE a.owner_id=u.id AND a.visibility='public')::int AS app_count
    FROM users u WHERE u.id <> $1 AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=$1 AND f.followee_id=u.id)
    ORDER BY app_count DESC, (SELECT count(*) FROM posts p WHERE p.author_id=u.id) DESC, u.id DESC LIMIT 5`, [viewer]);
  res.json({ users: users.map(({ id, ...u }) => u) });
}));
r.post('/posts', requireUser, h(async (req, res) => {
  let appId = null;
  if (req.body?.app) {
    const a = await social.getAppBySlug(req.body.app, req.user);
    if (!a) return res.status(404).json({ error: 'App not found' });
    appId = a.id;
  }
  const ids = Array.isArray(req.body?.image_ids) ? req.body.image_ids.slice(0, 4) : [];
  const images = [];
  for (const id of ids) {
    const up = await claimOwned(req.user.id, id, 'post_image');
    if (up.post_id) return res.status(400).json({ error: 'Image is already attached to a post' });
    images.push(up.id);
  }
  res.status(201).json({ post: await social.createPost(req.user, { body: req.body?.body, appId, imageIds: images }) });
}));
r.delete('/posts/:id', requireUser, h(async (req, res) => {
  const post = await one('SELECT id FROM posts WHERE id=$1 AND author_id=$2', [req.params.id, req.user.id]);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  for (const up of await many(`SELECT * FROM uploads WHERE post_id=$1 AND deleted_at IS NULL`, [post.id])) await removeUpload(up);
  await q('DELETE FROM posts WHERE id=$1', [post.id]);
  res.json({ ok: true });
}));
r.post('/posts/:id/like', requireUser, h(async (req, res) => {
  await social.toggleLike(req.params.id, req.user, req.body?.on !== false);
  res.json({ ok: true });
}));
r.get('/posts/:id/comments', h(async (req, res) => res.json({ comments: await social.listComments(req.params.id) })));
r.post('/posts/:id/comments', requireUser, h(async (req, res) => {
  if (!(await one('SELECT 1 FROM posts WHERE id=$1', [req.params.id]))) return res.status(404).json({ error: 'Post not found' });
  res.status(201).json({ comment: await social.addComment(req.params.id, req.user, req.body?.body) });
}));
r.get('/users/:username', h(async (req, res) => {
  const u = await social.getProfile(req.params.username, req.user);
  if (!u) return res.status(404).json({ error: 'User not found' });
  const userApps = await social.listApps({ viewer: req.user, owner: u.username, sort: 'new' });
  res.json({ user: { ...u, id: undefined }, apps: userApps.map((a) => social.publicApp(a, req.user)) });
}));
r.post('/users/:username/follow', requireUser, h(async (req, res) => {
  await social.setFollow(req.user, req.params.username, req.body?.on !== false);
  res.json({ ok: true });
}));

r.use((err, _req, res, _next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Internal error' });
});

export default r;
