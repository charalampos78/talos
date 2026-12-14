// File storage on S3. Objects are always private; access goes through Talos (permission check)
// and a presigned URL that expires in seconds. Keys say exactly whose file it is:
//   talos/users/<userId>/avatars/<uploadId>.<ext>
//   talos/users/<userId>/posts/<uploadId>.<ext>
//   talos/apps/<appId>/media/<uploadId>.<ext>
//   talos/apps/<appId>/source/<deploymentId>-<uploadId>.tar.gz
//   talos/apps/<appId>/storage/<uploadId>/<safe-filename>
import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { one, q } from '../db.js';
import { config } from '../config.js';

const bucket = process.env.S3_BUCKET || process.env.AWS_BUCKET;
const region = process.env.S3_REGION || process.env.AWS_DEFAULT_REGION;
const prefix = (process.env.S3_PREFIX ?? 'talos/').replace(/^\/+/, '');
export const storageEnabled = !!(bucket && region && process.env.AWS_ACCESS_KEY_ID);
const s3 = storageEnabled ? new S3Client({ region, ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}) }) : null;

export class StorageError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// Sniff real file type from bytes; never trust the client's Content-Type for images.
const IMAGE_TYPES = [
  { type: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/gif', ext: 'gif', test: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  { type: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];
export function sniffImage(buf) {
  const t = IMAGE_TYPES.find((x) => buf.length > 12 && x.test(buf));
  if (!t) throw new StorageError(415, 'Images must be JPEG, PNG, GIF or WebP. (SVG is not accepted: it can carry scripts.)');
  return t;
}

const LIMITS = { avatar: 5e6, post_image: 10e6, app_icon: 2e6, app_file: 25e6, source_archive: 60e6 };
const safeName = (n) => String(n || 'file').normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/^\.+/, '').slice(0, 120) || 'file';

function keyFor({ kind, id, ownerId, appId, deploymentId, ext, filename }) {
  switch (kind) {
    case 'avatar': return `${prefix}users/${ownerId}/avatars/${id}.${ext}`;
    case 'post_image': return `${prefix}users/${ownerId}/posts/${id}.${ext}`;
    case 'app_icon': return `${prefix}apps/${appId}/media/${id}.${ext}`;
    case 'source_archive': return `${prefix}apps/${appId}/source/${deploymentId}-${id}.tar.gz`;
    case 'app_file': return `${prefix}apps/${appId}/storage/${id}/${safeName(filename)}`;
    default: throw new Error(`unknown upload kind ${kind}`);
  }
}

export async function store({ kind, buf, ownerId = null, appId = null, endUserId = null, deploymentId = null, filename = null, contentType = null }) {
  if (!storageEnabled) throw new StorageError(503, 'File storage is not configured on this server.');
  if (!buf?.length) throw new StorageError(400, 'Empty upload');
  if (buf.length > LIMITS[kind]) throw new StorageError(413, `File too large (max ${Math.round(LIMITS[kind] / 1e6)} MB)`);
  let ext = 'bin', type = contentType || 'application/octet-stream';
  if (['avatar', 'post_image', 'app_icon'].includes(kind)) ({ ext, type } = sniffImage(buf));
  if (kind === 'source_archive') type = 'application/gzip';
  // Arbitrary app files: browsers must never render them as HTML/SVG on our origin.
  if (kind === 'app_file' && /html|svg|xml|javascript/i.test(type)) type = 'application/octet-stream';
  const id = crypto.randomUUID();
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const Key = keyFor({ kind, id, ownerId, appId, deploymentId, ext, filename });
  await s3.send(new PutObjectCommand({
    Bucket: bucket, Key, Body: buf, ContentType: type, ServerSideEncryption: 'AES256',
    Metadata: { 'talos-upload-id': id, 'talos-kind': kind, 'talos-owner-id': String(ownerId ?? ''), 'talos-app-id': String(appId ?? ''), 'talos-end-user-id': String(endUserId ?? ''), sha256 },
  }));
  return one(`INSERT INTO uploads (id, owner_id, app_id, kind, end_user_id, s3_key, content_type, size, sha256, original_name)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [id, ownerId, appId, kind, endUserId, Key, type, buf.length, sha256, filename ? String(filename).slice(0, 255) : null]);
}

// Short-lived link straight to S3; images display inline, everything else downloads.
export async function signedUrl(upload, { seconds = 60 } = {}) {
  const inline = upload.content_type.startsWith('image/');
  const name = safeName(upload.original_name || upload.s3_key.split('/').pop());
  return getSignedUrl(s3, new GetObjectCommand({
    Bucket: bucket, Key: upload.s3_key,
    ResponseContentType: upload.content_type,
    ResponseContentDisposition: `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
  }), { expiresIn: seconds });
}

export async function readObject(upload) {
  const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: upload.s3_key }));
  return Buffer.from(await r.Body.transformToByteArray());
}

// Marks the row deleted (it stops being served at once), then tries to remove the S3 object.
export async function remove(upload) {
  await q('UPDATE uploads SET deleted_at = now() WHERE id=$1 AND deleted_at IS NULL', [upload.id]);
  try { await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: upload.s3_key })); await q('UPDATE uploads SET purged_at=now() WHERE id=$1', [upload.id]); }
  catch (e) { console.warn(`[storage] could not delete ${upload.s3_key}: ${e.name} (row marked deleted; will retry)`); }
}

// Retry S3 deletes that failed earlier (e.g. before the key was allowed to delete).
export async function purgeDeleted() {
  if (!storageEnabled) return;
  const rows = await (await import('../db.js')).many('SELECT id, s3_key FROM uploads WHERE deleted_at IS NOT NULL AND purged_at IS NULL LIMIT 500');
  let done = 0;
  for (const r of rows) {
    try { await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: r.s3_key })); await q('UPDATE uploads SET purged_at=now() WHERE id=$1', [r.id]); done++; }
    catch { break; } // still not allowed; try again next round
  }
  if (rows.length) console.log(`[storage] purged ${done}/${rows.length} deleted files from S3`);
}

export const fileUrl = (id) => (id ? `${config.platformUrl}/files/${id}` : null);
