// File storage for hosted apps (e.g. a heat sheet PDF a user uploads inside SwimAI).
// Auth: the app's own TALOS_STORAGE_TOKEN, injected into its container. Every query is scoped
// to that app, so one app can never list, read or delete another app's files.
import express from 'express';
import { one, many } from '../db.js';
import { store, signedUrl, readObject, remove, StorageError } from '../services/storage.js';

const r = express.Router();
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUOTA = Number(process.env.APP_STORAGE_QUOTA_BYTES || 1e9);

r.use(h(async (req, res, next) => {
  const token = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
  if (!token.startsWith('tst_')) return res.status(401).json({ error: 'Use the app storage token: Authorization: Bearer $TALOS_STORAGE_TOKEN' });
  req.app_ = await one('SELECT id, slug FROM apps WHERE storage_token=$1', [token]);
  if (!req.app_) return res.status(401).json({ error: 'Invalid storage token' });
  next();
}));

const shape = (u) => ({ id: u.id, name: u.original_name, content_type: u.content_type, size: Number(u.size), user_id: u.end_user_id ? Number(u.end_user_id) : null, sha256: u.sha256, created_at: u.created_at });
const find = (app, id) => (UUID.test(id) ? one(`SELECT * FROM uploads WHERE id=$1 AND app_id=$2 AND kind='app_file' AND deleted_at IS NULL`, [id, app.id]) : null);

// Upload: raw body. Headers: Content-Type, X-Filename, optional X-Talos-User-Id (the signed-in user it belongs to)
r.post('/files', express.raw({ type: () => true, limit: '26mb' }), h(async (req, res) => {
  const { used } = await one(`SELECT coalesce(sum(size),0)::bigint AS used FROM uploads WHERE app_id=$1 AND kind='app_file' AND deleted_at IS NULL`, [req.app_.id]);
  if (Number(used) + (req.body?.length || 0) > QUOTA) return res.status(413).json({ error: `App storage quota reached (${QUOTA / 1e9} GB)` });
  const endUser = req.headers['x-talos-user-id'] ? Number(req.headers['x-talos-user-id']) : null;
  const up = await store({ kind: 'app_file', buf: req.body, appId: req.app_.id, endUserId: Number.isFinite(endUser) ? endUser : null,
    filename: req.headers['x-filename'] ? decodeURIComponent(String(req.headers['x-filename'])) : 'file', contentType: req.headers['content-type'] });
  res.status(201).json(shape(up));
}));

r.get('/files', h(async (req, res) => {
  const params = [req.app_.id];
  let where = `app_id=$1 AND kind='app_file' AND deleted_at IS NULL`;
  if (req.query.user) { params.push(Number(req.query.user)); where += ` AND end_user_id=$${params.length}`; }
  params.push(Math.min(Number(req.query.limit) || 100, 500));
  res.json({ files: (await many(`SELECT * FROM uploads WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length}`, params)).map(shape) });
}));

r.get('/files/:id', h(async (req, res) => {
  const up = await find(req.app_, req.params.id);
  if (!up) return res.status(404).json({ error: 'Not found' });
  res.set({ 'Content-Type': up.content_type, 'Content-Length': up.size, 'X-Content-Type-Options': 'nosniff' });
  res.send(await readObject(up));
}));

r.get('/files/:id/url', h(async (req, res) => {
  const up = await find(req.app_, req.params.id);
  if (!up) return res.status(404).json({ error: 'Not found' });
  const seconds = Math.min(Math.max(Number(req.query.seconds) || 300, 10), 3600);
  res.json({ url: await signedUrl(up, { seconds }), expires_in: seconds });
}));

r.delete('/files/:id', h(async (req, res) => {
  const up = await find(req.app_, req.params.id);
  if (!up) return res.status(404).json({ error: 'Not found' });
  await remove(up);
  res.json({ ok: true });
}));

r.use((err, _req, res, _next) => {
  if (err instanceof StorageError || err.status) return res.status(err.status).json({ error: err.message });
  console.error(err); res.status(500).json({ error: 'Internal error' });
});
export default r;
