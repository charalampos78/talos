// Serving and uploading files. Every read goes through canRead(); a refused read is a 404
// so nobody can probe whether another user's file exists.
import express from 'express';
import { one, many, q } from '../db.js';
import { requireUser } from '../auth.js';
import { store, signedUrl, remove, fileUrl, StorageError } from '../services/storage.js';

const r = express.Router();
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function canRead(upload, viewer) {
  if (!upload || upload.deleted_at) return false;
  const isOwner = viewer && upload.owner_id === viewer.id;
  switch (upload.kind) {
    case 'avatar': return true;                                   // profile pictures are public
    case 'post_image': return !!upload.post_id || isOwner;        // public once attached to a post
    case 'app_icon': {
      const app = await one('SELECT owner_id, visibility FROM apps WHERE id=$1', [upload.app_id]);
      return !!app && (app.visibility !== 'private' || app.owner_id === viewer?.id);
    }
    case 'source_archive':
    case 'app_file': {                                            // only the app's owner (apps use the storage API)
      const app = await one('SELECT owner_id FROM apps WHERE id=$1', [upload.app_id]);
      return !!app && app.owner_id === viewer?.id;
    }
    default: return false;
  }
}

// GET /files/:id → short-lived redirect to the private S3 object.
r.get('/files/:id', h(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).send('Not found');
  const upload = await one('SELECT * FROM uploads WHERE id=$1', [req.params.id]);
  if (!(await canRead(upload, req.user))) return res.status(404).send('Not found');
  res.set('Cache-Control', ['avatar', 'post_image', 'app_icon'].includes(upload.kind) ? 'public, max-age=50' : 'private, no-store');
  res.redirect(302, await signedUrl(upload, { seconds: 60 }));
}));

// POST /api/uploads?kind=avatar|post_image|app_icon[&app=<slug>]  body = the raw image bytes
r.post('/api/uploads', requireUser, express.raw({ type: () => true, limit: '12mb' }), h(async (req, res) => {
  const kind = String(req.query.kind || '');
  if (!['avatar', 'post_image', 'app_icon'].includes(kind)) return res.status(400).json({ error: 'kind must be avatar, post_image or app_icon' });
  let appId = null;
  if (kind === 'app_icon') {
    const app = await one('SELECT id, owner_id FROM apps WHERE slug=$1', [String(req.query.app || '')]);
    if (!app || app.owner_id !== req.user.id) return res.status(404).json({ error: 'App not found' });
    appId = app.id;
  }
  if (kind === 'post_image') {
    const { n } = await one(`SELECT count(*)::int AS n FROM uploads WHERE owner_id=$1 AND kind='post_image' AND post_id IS NULL AND deleted_at IS NULL AND created_at > now() - interval '1 day'`, [req.user.id]);
    if (n >= 20) return res.status(429).json({ error: 'Too many unattached images. Post or remove some first.' });
  }
  const up = await store({ kind, buf: req.body, ownerId: req.user.id, appId, filename: req.headers['x-filename'] });
  res.status(201).json({ id: up.id, url: fileUrl(up.id), content_type: up.content_type, size: Number(up.size) });
}));

r.delete('/api/uploads/:id', requireUser, h(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const up = await one(`SELECT u.* FROM uploads u LEFT JOIN apps a ON a.id=u.app_id
                        WHERE u.id=$1 AND u.deleted_at IS NULL AND (u.owner_id=$2 OR a.owner_id=$2)`, [req.params.id, req.user.id]);
  if (!up) return res.status(404).json({ error: 'Not found' });
  await remove(up);
  if (up.kind === 'avatar') await q(`UPDATE users SET avatar_upload_id=NULL, avatar_url=NULL WHERE id=$1 AND avatar_upload_id=$2`, [req.user.id, up.id]);
  if (up.kind === 'app_icon') await q(`UPDATE apps SET icon_upload_id=NULL WHERE icon_upload_id=$1`, [up.id]);
  res.json({ ok: true });
}));

r.use((err, _req, res, next) => (err instanceof StorageError ? res.status(err.status).json({ error: err.message }) : next(err)));
export default r;

// Helpers used by other routes to attach uploads the user really owns.
export async function claimOwned(userId, id, kind, { appId } = {}) {
  if (!id) return null;
  if (!UUID.test(String(id))) throw Object.assign(new Error('Invalid upload id'), { status: 400 });
  const up = await one(`SELECT * FROM uploads WHERE id=$1 AND owner_id=$2 AND kind=$3 AND deleted_at IS NULL ${appId ? 'AND app_id=$4' : ''}`,
    appId ? [id, userId, kind, appId] : [id, userId, kind]);
  if (!up) throw Object.assign(new Error('Upload not found'), { status: 404 });
  return up;
}

export async function removeAllForApp(appId) {
  for (const up of await many('SELECT * FROM uploads WHERE app_id=$1 AND deleted_at IS NULL', [appId])) await remove(up);
}
