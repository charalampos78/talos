import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { q, one, many, withAdmin } from '../db.js';
import { docker, dockerOk, containerState } from './docker.js';
import { detectRuntime, dockerfileFor } from './runtime.js';
import { isReserved, createAppRecord, deleteAppRecord } from './dns.js';
import { syncNginx } from './nginx.js';
import { ensureAppNetwork, removeAppNetwork, netName } from './isolation.js';
import { store, storageEnabled } from './storage.js';
import { removeAllForApp } from '../routes/files.js';
import { refreshAutoIcon } from './appIcon.js';
import * as tar from 'tar';

const RESERVED = new Set(['www', 'api', 'app', 'apps', 'admin', 'talos', 'mail', 'mcp', 'static', 'cdn', 'auth', 'login', 'oauth', 'docs', 'status', 'blog', 'help', 'support', 'dev', 'staging', 'ns1', 'ns2', 'smtp', 'ftp']);
const SLUG_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const MAX_FILES = 5000;
const MAX_BYTES = 50 * 1024 * 1024;

export const appDir = (slug) => path.join(config.dataDir, 'apps', slug);
export const sourceDir = (slug) => path.join(appDir(slug), 'source');
export const staticDir = (slug, depId) => path.join(appDir(slug), 'static', String(depId));

export function validateSlug(slug) {
  if (!SLUG_RE.test(slug) || slug.includes('--')) return 'Subdomain must be 3-32 chars: lowercase letters, numbers and single hyphens, starting with a letter.';
  if (RESERVED.has(slug) || isReserved(slug)) return `"${slug}" is already in use on ${config.appsDomain}. Pick another name.`;
  return null;
}

export const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 32) || 'app';

// ---------- creation & database provisioning ----------

export async function createApp(owner, { name, slug, tagline = '', description = '', icon, tags = [], visibility = 'public' }) {
  slug = (slug || slugify(name)).toLowerCase();
  const err = validateSlug(slug);
  if (err) throw httpError(400, err);
  if (await one('SELECT 1 FROM apps WHERE slug=$1', [slug])) throw httpError(409, `Subdomain "${slug}" is taken.`);
  const { count } = await one('SELECT count(*)::int AS count FROM apps WHERE owner_id=$1', [owner.id]);
  const limit = (await one('SELECT app_limit FROM users WHERE id=$1', [owner.id]))?.app_limit ?? config.maxAppsPerUser;
  if (count >= limit) throw httpError(403, `App limit reached (${limit}).`);

  await createAppRecord(slug).catch((e) => console.warn(`[dns] ${slug}: ${e.message} (will retry at startup)`));
  const dbName = `app_${slug.replace(/-/g, '_')}`;
  const dbPassword = crypto.randomBytes(18).toString('hex');
  await withAdmin(async (c) => {
    await c.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await c.query(`DROP ROLE IF EXISTS "${dbName}"`);
    await c.query(`CREATE ROLE "${dbName}" LOGIN PASSWORD '${dbPassword}' CONNECTION LIMIT 20`);
    await c.query(`CREATE DATABASE "${dbName}" OWNER "${dbName}"`);
    await c.query(`REVOKE ALL ON DATABASE "${dbName}" FROM PUBLIC`);
  });

  const app = await one(
    `INSERT INTO apps (owner_id, slug, name, tagline, description, icon, tags, visibility, db_name, db_user, db_password)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10) RETURNING *`,
    [owner.id, slug, name, tagline, description, icon || '✦', tags, visibility, dbName, dbPassword]
  );
  await fsp.mkdir(sourceDir(slug), { recursive: true });
  await syncNginx();
  return app;
}

export function databaseUrl(app, { external = false } = {}) {
  const host = external ? '127.0.0.1:5433' : `${config.appsPgHost}:5432`;
  return `postgres://${app.db_user}:${app.db_password}@${host}/${app.db_name}`;
}

export async function updateApp(app, fields) {
  const allowed = ['name', 'tagline', 'description', 'icon', 'tags', 'visibility'];
  const sets = [], vals = [];
  for (const k of allowed) if (fields[k] !== undefined) { vals.push(fields[k]); sets.push(`${k}=$${vals.length}`); }
  if (fields.visibility && !['public', 'unlisted', 'private'].includes(fields.visibility)) throw httpError(400, 'visibility must be public, unlisted or private');
  if (!sets.length) return app;
  vals.push(app.id);
  return one(`UPDATE apps SET ${sets.join(', ')}, updated_at=now() WHERE id=$${vals.length} RETURNING *`, vals);
}

export async function deleteApp(app) {
  await removeAllForApp(app.id).catch((e) => console.warn('[storage] cleanup', e.message));
  if (app.container_name) await docker(['rm', '-f', app.container_name]);
  await removeAppNetwork(app).catch(() => {});
  if (app.image) await docker(['image', 'rm', '-f', app.image]);
  await q('DELETE FROM apps WHERE id=$1', [app.id]);
  await withAdmin(async (c) => {
    await c.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1`, [app.db_name]);
    await c.query(`DROP DATABASE IF EXISTS "${app.db_name}"`);
    await c.query(`DROP ROLE IF EXISTS "${app.db_user}"`);
  });
  await fsp.rm(appDir(app.slug), { recursive: true, force: true });
  if (!app.custom_domain) await deleteAppRecord(app.slug).catch((e) => console.warn('dns delete', e.message));
  await syncNginx();
}

// ---------- source workspace (what AIs upload into) ----------

function safePath(root, rel) {
  const clean = String(rel).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.split('/').some((p) => p === '..' || p === '')) throw httpError(400, `Invalid file path: ${rel}`);
  const full = path.join(root, clean);
  if (!full.startsWith(root + path.sep)) throw httpError(400, `Invalid file path: ${rel}`);
  return full;
}

export async function writeFiles(slug, files, { replace = false } = {}) {
  const root = sourceDir(slug);
  if (!Array.isArray(files)) throw httpError(400, 'files must be an array of { path, content, encoding? }');
  if (files.length > MAX_FILES) throw httpError(400, `Too many files (max ${MAX_FILES})`);
  const buffers = files.map((f) => {
    if (typeof f?.path !== 'string' || typeof f?.content !== 'string') throw httpError(400, 'each file needs string "path" and "content"');
    return [safePath(root, f.path), Buffer.from(f.content, f.encoding === 'base64' ? 'base64' : 'utf8')];
  });
  const total = buffers.reduce((n, [, b]) => n + b.length, 0);
  if (total > MAX_BYTES) throw httpError(413, 'Upload too large (max 50 MB)');
  if (replace) await fsp.rm(root, { recursive: true, force: true });
  await fsp.mkdir(root, { recursive: true });
  for (const [full, buf] of buffers) {
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, buf);
  }
  return { written: buffers.length, bytes: total };
}

// Find/replace edits on existing source files. Each old_text must occur exactly once in the
// file as it stands when that edit is applied. All-or-nothing: if any edit fails, nothing is written.
export async function editFiles(slug, edits) {
  const root = sourceDir(slug);
  if (!Array.isArray(edits) || !edits.length) throw httpError(400, 'edits must be a non-empty array of { path, old_text, new_text }');
  const docs = new Map(); // full path -> { rel, text, original }
  for (const [i, e] of edits.entries()) {
    if (typeof e?.path !== 'string' || typeof e?.old_text !== 'string' || typeof e?.new_text !== 'string') throw httpError(400, `edit ${i + 1}: needs string path, old_text and new_text`);
    const full = safePath(root, e.path);
    if (!docs.has(full)) {
      const buf = await fsp.readFile(full).catch(() => { throw httpError(404, `edit ${i + 1}: file not found: ${e.path}`); });
      if (buf.subarray(0, 8000).includes(0)) throw httpError(400, `edit ${i + 1}: ${e.path} is binary; upload it with upload_files instead`);
      const text = buf.toString('utf8');
      docs.set(full, { rel: e.path, text, original: text });
    }
    const doc = docs.get(full);
    if (!e.old_text) throw httpError(400, `edit ${i + 1}: old_text is empty`);
    const first = doc.text.indexOf(e.old_text);
    if (first < 0) throw httpError(409, `edit ${i + 1}: old_text not found in ${e.path}. Read the file again; it may have changed.`);
    if (doc.text.indexOf(e.old_text, first + 1) >= 0) throw httpError(409, `edit ${i + 1}: old_text occurs more than once in ${e.path}. Include more surrounding text so it is unique.`);
    doc.text = doc.text.slice(0, first) + e.new_text + doc.text.slice(first + e.old_text.length);
  }
  const changed = [];
  for (const [full, doc] of docs) {
    if (doc.text === doc.original) continue;
    await fsp.writeFile(full, doc.text);
    changed.push({ path: doc.rel, bytes: Buffer.byteLength(doc.text) });
  }
  return { edits_applied: edits.length, files_changed: changed };
}

export async function deleteFiles(slug, paths) {
  const root = sourceDir(slug);
  for (const p of paths) await fsp.rm(safePath(root, p), { recursive: true, force: true });
}

const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.next', 'dist', 'build']);

export async function listFiles(slug) {
  const root = sourceDir(slug);
  const out = [];
  async function walk(dir) {
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else out.push({ path: path.relative(root, full), size: (await fsp.stat(full)).size });
    }
  }
  await walk(root);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export async function readFile(slug, rel) {
  const full = safePath(sourceDir(slug), rel);
  const buf = await fsp.readFile(full).catch(() => { throw httpError(404, 'File not found'); });
  const isText = !buf.subarray(0, 8000).includes(0);
  return isText ? { path: rel, encoding: 'utf8', content: buf.toString('utf8') } : { path: rel, encoding: 'base64', content: buf.toString('base64') };
}

// ---------- deployment pipeline ----------

let buildChain = Promise.resolve(); // one build at a time: this box is small

// source: what triggered it (ai_ship, ai_deploy, ai_edit, ai_upload, import, web_upload, redeploy, api).
export async function startDeployment(app, message = null, { source = null } = {}) {
  const files = await listFiles(app.slug);
  if (!files.length) throw httpError(400, 'No files uploaded yet. Upload your project files first.');
  message = String(message || '').trim().slice(0, 200) || null;
  const dep = await one(`INSERT INTO deployments (app_id, message, source) VALUES ($1,$2,$3) RETURNING *`, [app.id, message, source]);
  await q(`UPDATE apps SET status = CASE WHEN status IN ('new','failed') THEN 'building' ELSE status END WHERE id=$1`, [app.id]);
  const job = buildChain.then(() => runDeployment(app.id, dep.id)).catch((e) => console.error('deploy error', e));
  buildChain = job;
  return { deployment: dep, done: job };
}

// { relativePath: sha1 } for every file in a directory tree.
export async function manifestOf(root) {
  const out = {};
  async function walk(dir) {
    for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile()) out[path.relative(root, full)] = crypto.createHash('sha1').update(await fsp.readFile(full)).digest('hex');
    }
  }
  await walk(root);
  return out;
}

// Compare a deployment's files with the app's previous successful deployment.
export function diffManifests(prev, cur, baseId = null) {
  if (!prev) return { base: null, added: Object.keys(cur).sort(), modified: [], removed: [], total: Object.keys(cur).length, first: true };
  const added = [], modified = [], removed = [];
  for (const [p, h] of Object.entries(cur)) { if (!(p in prev)) added.push(p); else if (prev[p] !== h) modified.push(p); }
  for (const p of Object.keys(prev)) if (!(p in cur)) removed.push(p);
  return { base: baseId, added: added.sort(), modified: modified.sort(), removed: removed.sort(), total: Object.keys(cur).length };
}

async function recordChanges(appId, depId, dir) {
  const manifest = await manifestOf(dir);
  const prev = await one(`SELECT id, manifest FROM deployments WHERE app_id=$1 AND id < $2 AND status IN ('live','superseded') AND manifest IS NOT NULL ORDER BY id DESC LIMIT 1`, [appId, depId]);
  const changes = diffManifests(prev?.manifest, manifest, prev?.id);
  await q('UPDATE deployments SET manifest=$1, changes=$2 WHERE id=$3', [manifest, changes, depId]);
  return changes;
}

async function runDeployment(appId, depId) {
  let log = '';
  let flushTimer = null;
  const flush = () => q('UPDATE deployments SET log=$1 WHERE id=$2', [log.slice(-200_000), depId]);
  const append = (s) => { log += s; if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 1000); };
  const step = (s) => append(`\n▸ ${s}\n`);

  const app = await one('SELECT * FROM apps WHERE id=$1', [appId]);
  await q(`UPDATE deployments SET status='building' WHERE id=$1`, [depId]);
  const buildDir = path.join(appDir(app.slug), 'builds', String(depId));
  try {
    const { bavail, bsize } = await fsp.statfs(config.dataDir);
    const freeGb = (bavail * bsize) / 1e9;
    if (freeGb < config.minFreeDiskGb) throw new Error(`Server is low on disk space (${freeGb.toFixed(1)} GB free). Try again later.`);

    step('Preparing source');
    await fsp.rm(buildDir, { recursive: true, force: true });
    await fsp.cp(sourceDir(app.slug), buildDir, { recursive: true, verbatimSymlinks: true, filter: async (src) => {
      if (src === sourceDir(app.slug)) return true;
      if (SKIP.has(path.basename(src))) return false;
      return !(await fsp.lstat(src)).isSymbolicLink();
    } });
    try {
      const c = await recordChanges(app.id, depId, buildDir);
      const n = c.added.length + c.modified.length + c.removed.length;
      append(c.first ? `${c.total} files (first deploy)\n` : n ? `${n} file${n === 1 ? '' : 's'} changed since #${c.base}: ${[...c.added.map((f) => '+' + f), ...c.modified.map((f) => '~' + f), ...c.removed.map((f) => '-' + f)].slice(0, 12).join(' ')}${n > 12 ? ' …' : ''}\n` : `No file changes since #${c.base}\n`);
    } catch (e) { append(`(change summary skipped: ${e.message})\n`); }

    // Snapshot exactly what was deployed (S3: talos/apps/<appId>/source/<deploymentId>-<uploadId>.tar.gz)
    if (storageEnabled) {
      try {
        const chunks = [];
        await new Promise((resolve, reject) => tar.create({ gzip: true, cwd: buildDir, portable: true }, ['.']).on('data', (c) => chunks.push(c)).on('end', resolve).on('error', reject));
        const snap = await store({ kind: 'source_archive', buf: Buffer.concat(chunks), ownerId: app.owner_id, appId: app.id, deploymentId: depId, filename: `${app.slug}-${depId}.tar.gz` });
        await q('UPDATE deployments SET source_upload_id=$1 WHERE id=$2', [snap.id, depId]);
        step(`Source snapshot saved (${(snap.size / 1024).toFixed(0)} KB)`);
      } catch (e) { append(`(source snapshot skipped: ${e.message})\n`); }
    }

    const spec = detectRuntime(buildDir);
    step(`Detected runtime: ${spec.runtime}`);
    await q('UPDATE deployments SET runtime=$1 WHERE id=$2', [spec.runtime, depId]);

    if (spec.runtime === 'static' || spec.runtime === 'static-build') {
      let outDir = path.join(buildDir, spec.output || '.');
      if (spec.runtime === 'static-build') {
        step(`Building: ${spec.build}`);
        const r = await docker(['run', '--rm', '--memory', '768m', '--user', `${process.getuid()}:${process.getgid()}`,
          '-e', 'HOME=/tmp', '-e', `TALOS_APP_URL=${config.appUrl(app)}`,
          '-v', `${buildDir}:/app`, '-w', '/app', 'node:20-alpine',
          'sh', '-c', `(if [ -f package-lock.json ]; then npm ci; else npm install; fi) && ${spec.build}`], { onData: append });
        if (r.code !== 0) throw new Error('Build command failed');
        const candidates = spec.output ? [spec.output] : ['dist', 'build', 'out', 'public', '.'];
        const found = candidates.find((c) => fs.existsSync(path.join(buildDir, c, 'index.html')));
        if (!found) throw new Error('Build finished but no index.html found in dist/, build/, out/ or public/. Set "output" in talos.json.');
        outDir = path.join(buildDir, found);
      }
      if (!fs.existsSync(path.join(outDir, 'index.html'))) throw new Error('Static site needs an index.html');
      step('Publishing static files');
      const dest = staticDir(app.slug, depId);
      await fsp.cp(outDir, dest, { recursive: true, verbatimSymlinks: true, filter: async (s) => {
        if (['node_modules', '.git'].includes(path.basename(s))) return false;
        return !(await fsp.lstat(s)).isSymbolicLink(); // a symlink could point at another app's files
      } });
      const old = app.container_name;
      await q(`UPDATE apps SET runtime=$1, status='running', current_deployment_id=$2, container_name=NULL, host_port=NULL, image=NULL, updated_at=now() WHERE id=$3`,
        [spec.runtime === 'static-build' ? 'static' : 'static', depId, app.id]);
      if (old) await docker(['rm', '-f', old]);
    } else {
      const df = dockerfileFor(spec);
      if (df) await fsp.writeFile(path.join(buildDir, 'Dockerfile'), df);
      await fsp.writeFile(path.join(buildDir, '.dockerignore'), 'node_modules\n.git\n__pycache__\n.venv\n');
      const image = `talos-app/${app.slug}:${depId}`;
      step(`Building image ${image}`);
      const b = await docker(['build', '--progress=plain', '-t', image, buildDir], { onData: append });
      if (b.code !== 0) throw new Error('Image build failed');

      const port = await allocatePort();
      const name = `talos-app-${app.slug}-${depId}`;
      step(`Starting container on port ${port}`);
      await startContainer(app, { name, image, port });
      step('Waiting for the app to accept connections on $PORT (3000)');
      const healthy = await waitForPort(port, name, 60_000);
      if (!healthy) {
        const logs = await docker(['logs', '--tail', '80', name]);
        append(`\n--- container output ---\n${logs.out}\n`);
        await docker(['rm', '-f', name]);
        throw new Error('App did not start listening on port 3000 within 60s. Make sure it listens on process.env.PORT (0.0.0.0).');
      }
      const old = { name: app.container_name, image: app.image };
      await q(`UPDATE apps SET runtime=$1, status='running', current_deployment_id=$2, container_name=$3, host_port=$4, image=$5, updated_at=now() WHERE id=$6`,
        [spec.runtime, depId, name, port, image, app.id]);
      touch(app.slug);
      if (old.name && old.name !== name) await docker(['rm', '-f', old.name]);
      if (old.image && old.image !== image) await docker(['image', 'rm', old.image]);
    }

    // previous static deploys are no longer needed
    const staticRoot = path.join(appDir(app.slug), 'static');
    for (const d of await fsp.readdir(staticRoot).catch(() => [])) {
      if (d !== String(depId)) await fsp.rm(path.join(staticRoot, d), { recursive: true, force: true });
    }
    step(`Live at ${config.appUrl(app)}`);
    await q(`UPDATE deployments SET status='superseded' WHERE app_id=$1 AND status='live'`, [app.id]);
    await q(`UPDATE deployments SET status='live', finished_at=now() WHERE id=$1`, [depId]);
    // First successful deploy of a public app is announced on the owner's feed.
    await q(`INSERT INTO posts (author_id, app_id, kind, body)
             SELECT a.owner_id, a.id, 'launch', 'Just shipped ' || a.name || CASE WHEN a.tagline <> '' THEN ' — ' || a.tagline ELSE '' END || ' 🚀'
             FROM apps a WHERE a.id=$1 AND a.visibility='public' AND NOT EXISTS (SELECT 1 FROM posts WHERE app_id=a.id AND kind='launch')`, [app.id]);
    // Pick up the icon the app declares for itself (manifest / apple-touch-icon); runs after the deploy, never blocks it.
    refreshAutoIcon(app.id).then((r) => r.updated && console.log(`[icon] ${app.slug}: ${r.updated}`)).catch((e) => console.warn(`[icon] ${app.slug}: ${e.message}`));
  } catch (e) {
    append(`\n✖ ${e.message}\n`);
    await q(`UPDATE deployments SET status='failed', finished_at=now() WHERE id=$1`, [depId]);
    await q(`UPDATE apps SET status = CASE WHEN current_deployment_id IS NULL THEN 'failed' ELSE status END WHERE id=$1`, [app.id]);
  } finally {
    clearTimeout(flushTimer);
    await flush();
    await fsp.rm(buildDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function storageToken(app) {
  if (app.storage_token) return app.storage_token;
  const t = 'tst_' + crypto.randomBytes(24).toString('base64url');
  await q('UPDATE apps SET storage_token=$1 WHERE id=$2 AND storage_token IS NULL', [t, app.id]);
  return (await one('SELECT storage_token FROM apps WHERE id=$1', [app.id])).storage_token;
}

function containerEnv(app) {
  const env = {
    ...app.env,
    PORT: '3000',
    DATABASE_URL: databaseUrl(app),
    TALOS_APP_SLUG: app.slug,
    TALOS_APP_URL: config.appUrl(app),
    TALOS_PLATFORM_URL: config.platformUrl,
    ...(app.storage_token ? { TALOS_STORAGE_URL: `${config.platformUrl}/api/app-storage`, TALOS_STORAGE_TOKEN: app.storage_token } : {}),
  };
  return Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
}

async function startContainer(app, { name, image, port }) {
  await docker(['rm', '-f', name]);
  await ensureAppNetwork(app);
  if (storageEnabled) app = { ...app, storage_token: await storageToken(app) };
  await dockerOk(['run', '-d', '--name', name,
    '--network', netName(app), '--restart', 'unless-stopped',
    '--memory', config.appMemory, '--memory-swap', config.appMemory, '--cpus', config.appCpus, '--pids-limit', '256',
    '--security-opt', 'no-new-privileges', '--cap-drop', 'ALL',
    '--cap-add', 'CHOWN', '--cap-add', 'SETUID', '--cap-add', 'SETGID', '--cap-add', 'DAC_OVERRIDE', '--cap-add', 'FOWNER',
    '--log-opt', 'max-size=5m', '--log-opt', 'max-file=2',
    '--label', `talos.app=${app.slug}`,
    '-p', `127.0.0.1:${port}:3000`,
    ...containerEnv(app), image]);
}

async function allocatePort() {
  const used = new Set((await many('SELECT host_port FROM apps WHERE host_port IS NOT NULL')).map((r) => r.host_port));
  for (let p = config.portRangeStart; p < config.portRangeStart + 2000; p++) {
    if (used.has(p)) continue;
    if (await portFree(p)) return p;
  }
  throw new Error('No free ports');
}

const portFree = (port) => new Promise((res) => {
  const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true)));
  s.listen(port, '127.0.0.1');
});

const canConnect = (port) => new Promise((res) => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); res(true); });
  s.once('error', () => res(false));
  s.setTimeout(1000, () => { s.destroy(); res(false); });
});

async function waitForPort(port, name, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    // docker-proxy accepts connections even if nothing listens inside; confirm with an HTTP exchange
    if (await canConnect(port) && await httpResponds(port)) return true;
    if ((await containerState(name)) !== 'running') return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function httpResponds(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000), redirect: 'manual' });
    return r.status > 0;
  } catch { return false; }
}

// ---------- env, logs, lifecycle ----------

export async function setEnv(app, vars, { unset = [] } = {}) {
  const env = { ...app.env };
  for (const [k, v] of Object.entries(vars || {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw httpError(400, `Invalid env var name: ${k}`);
    if (['PORT', 'DATABASE_URL'].includes(k)) throw httpError(400, `${k} is managed by Talos`);
    env[k] = String(v);
  }
  for (const k of unset) delete env[k];
  const updated = await one('UPDATE apps SET env=$1, updated_at=now() WHERE id=$2 RETURNING *', [env, app.id]);
  if (updated.container_name) await restartApp(updated);
  return updated;
}

export async function restartApp(app) {
  if (!app.image) return app;
  await startContainer(app, { name: app.container_name, image: app.image, port: app.host_port });
  await waitForPort(app.host_port, app.container_name, 45_000);
  touch(app.slug);
  return one(`UPDATE apps SET status='running' WHERE id=$1 RETURNING *`, [app.id]);
}

export async function appLogs(app, tail = 200) {
  if (!app.container_name) return '(static app: no runtime logs)';
  const r = await docker(['logs', '--tail', String(Math.min(tail, 2000)), '--timestamps', app.container_name]);
  return r.out || '(no output yet)';
}

// ---------- scale to zero ----------

const lastHit = new Map();
const waking = new Map();
export const touch = (slug) => lastHit.set(slug, Date.now());

export async function ensureAwake(app) {
  touch(app.slug);
  if (app.status === 'running') return true;
  if (app.status !== 'sleeping' || !app.container_name) return false;
  if (!waking.has(app.slug)) {
    waking.set(app.slug, (async () => {
      await docker(['start', app.container_name]);
      const ok = await waitForPort(app.host_port, app.container_name, 45_000);
      if (ok) await q(`UPDATE apps SET status='running' WHERE id=$1`, [app.id]);
      return ok;
    })().finally(() => waking.delete(app.slug)));
  }
  return waking.get(app.slug);
}

export function startIdleReaper() {
  setInterval(async () => {
    const running = await many(`SELECT * FROM apps WHERE status='running' AND container_name IS NOT NULL`);
    const cutoff = Date.now() - config.idleMinutes * 60_000;
    for (const app of running) {
      if (!lastHit.has(app.slug)) { touch(app.slug); continue; }
      if (lastHit.get(app.slug) < cutoff) {
        await docker(['stop', '-t', '5', app.container_name]);
        await q(`UPDATE apps SET status='sleeping' WHERE id=$1 AND status='running'`, [app.id]);
        console.log(`[talos] ${app.slug} is idle, sleeping`);
      }
    }
  }, 60_000).unref();
}

// After a reboot, make the DB reflect what docker actually has.
export async function reconcile() {
  const apps = await many(`SELECT * FROM apps WHERE container_name IS NOT NULL`);
  for (const app of apps) {
    const st = await containerState(app.container_name);
    const status = st === 'running' ? 'running' : st ? 'sleeping' : 'stopped';
    await q('UPDATE apps SET status=$1 WHERE id=$2', [status, app.id]);
  }
  await q(`UPDATE deployments SET status='failed', log = log || E'\n✖ interrupted by server restart' WHERE status IN ('queued','building')`);
}

export function httpError(status, message) {
  const e = new Error(message); e.status = status; return e;
}
