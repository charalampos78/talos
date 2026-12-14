// One-off: compute file manifests + change summaries for past deployments from their S3 source snapshots.
// Usage: node scripts/backfill-deploy-changes.mjs
import crypto from 'node:crypto';
import * as tar from 'tar';
import { many, one, q, pool } from '../src/db.js';
import { readObject } from '../src/services/storage.js';
import { diffManifests } from '../src/services/apps.js';

const manifestOfTgz = (buf) => new Promise((resolve, reject) => {
  const out = {};
  const p = new tar.Parser({ gzip: true });
  p.on('entry', (e) => {
    if (e.type !== 'File') return e.resume();
    const h = crypto.createHash('sha1');
    e.on('data', (c) => h.update(c));
    e.on('end', () => { out[e.path.replace(/^\.\//, '')] = h.digest('hex'); });
  });
  p.on('end', () => resolve(out)); p.on('error', reject);
  p.end(buf);
});

const deps = await many(`SELECT d.id, d.app_id, d.status, d.manifest, u.s3_key FROM deployments d LEFT JOIN uploads u ON u.id = d.source_upload_id ORDER BY d.app_id, d.id`);
for (const d of deps) {
  if (d.manifest) continue;
  if (!d.s3_key) { console.log(`#${d.id}: no snapshot, skipped`); continue; }
  try {
    const manifest = await manifestOfTgz(await readObject({ s3_key: d.s3_key }));
    await q('UPDATE deployments SET manifest=$1 WHERE id=$2', [manifest, d.id]);
    d.manifest = manifest;
  } catch (e) { console.log(`#${d.id}: ${e.message}`); }
}
// changes vs previous successful deploy of the same app, in order
for (const d of deps) {
  if (!d.manifest) continue;
  const prev = await one(`SELECT id, manifest FROM deployments WHERE app_id=$1 AND id < $2 AND status IN ('live','superseded') AND manifest IS NOT NULL ORDER BY id DESC LIMIT 1`, [d.app_id, d.id]);
  const c = diffManifests(prev?.manifest, d.manifest, prev?.id);
  await q('UPDATE deployments SET changes=$1 WHERE id=$2 AND changes IS NULL', [c, d.id]);
  console.log(`#${d.id}: ${c.first ? `first (${c.total})` : `+${c.added.length} ~${c.modified.length} -${c.removed.length}`}`);
}
await pool.end();
process.exit(0);
