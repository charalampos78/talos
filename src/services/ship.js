import { one, q } from '../db.js';
import { sha256, randomToken } from '../auth.js';
import { config } from '../config.js';
import * as apps from './apps.js';

export async function ownedApp(user, slug) {
  const app = await one('SELECT * FROM apps WHERE slug=$1', [String(slug || '').toLowerCase()]);
  if (!app) throw apps.httpError(404, `App "${slug}" not found`);
  if (app.owner_id !== user.id) throw apps.httpError(403, `You don't own "${slug}"`);
  return app;
}

export async function deploymentStatus(depId) {
  const d = await one(`SELECT d.*, a.slug, a.custom_domain FROM deployments d JOIN apps a ON a.id=d.app_id WHERE d.id=$1`, [depId]);
  if (!d) return null;
  return {
    deployment_id: d.id, app: d.slug, status: d.status, runtime: d.runtime, message: d.message,
    files_changed: d.changes && !d.changes.first ? { since: d.changes.base, added: d.changes.added, modified: d.changes.modified, removed: d.changes.removed } : undefined,
    url: config.appUrl({ slug: d.slug, custom_domain: d.custom_domain }), created_at: d.created_at, finished_at: d.finished_at,
    log_tail: d.log.slice(-4000),
  };
}

// Waits up to waitMs for the build; long builds keep running and can be polled.
export async function deployAndWait(app, { message, source, waitMs = 45_000 } = {}) {
  const { deployment, done } = await apps.startDeployment(app, message, { source });
  await Promise.race([done, new Promise((r) => setTimeout(r, waitMs))]);
  return deploymentStatus(deployment.id);
}

// Find the user's app by slug, or create it; applies any listing fields given.
export async function ensureApp(user, { slug, name, tagline, description, icon, tags, visibility }) {
  let app = slug ? await one('SELECT * FROM apps WHERE slug=$1', [slug.toLowerCase()]) : null;
  let created = false;
  if (app && app.owner_id !== user.id) throw apps.httpError(409, `Subdomain "${slug}" is taken by another user`);
  if (!app) {
    if (!name) throw apps.httpError(400, 'name is required for a new app');
    app = await apps.createApp(user, { name, slug, tagline, description, icon, tags, visibility });
    created = true;
  } else {
    app = await apps.updateApp(app, { name, tagline, description, icon, tags, visibility });
  }
  return { app, created };
}

// One-shot: create the app if needed, write files, deploy.
export async function ship(user, { files, replace = true, message, waitMs, source = 'ai_ship', ...meta }) {
  const { app, created } = await ensureApp(user, meta);
  if (files?.length) await apps.writeFiles(app.slug, files, { replace });
  const status = await deployAndWait(app, { message, waitMs, source });
  return { created, ...status };
}

export async function createUploadUrl(user, app, { autoDeploy = true, message = null } = {}) {
  const token = randomToken('up_');
  await q(`INSERT INTO upload_tokens (token_hash, app_id, user_id, auto_deploy, expires_at, message) VALUES ($1,$2,$3,$4, now() + interval '60 minutes', $5)`,
    [sha256(token), app.id, user.id, autoDeploy, message ? String(message).slice(0, 200) : null]);
  const url = `${config.platformUrl}/api/upload/${token}`;
  return {
    app: app.slug, upload_url: url, expires_in_minutes: 60, auto_deploy: autoDeploy,
    how: `From the project folder (exclude node_modules/.git/build output):\n  zip -r /tmp/app.zip . -x 'node_modules/*' '.git/*' 'dist/*' && curl -sS -X PUT --data-binary @/tmp/app.zip ${url}\nor: tar czf /tmp/app.tgz --exclude=node_modules --exclude=.git . && curl -sS -X PUT --data-binary @/tmp/app.tgz ${url}\nThe archive REPLACES the app's files. The response is JSON with the deployment status; poll get_deployment if it says "building". The link can be reused for fixes until it expires: for each later upload, add ?message=<what changed, URL-encoded> to the URL so the app's deploy history says what that upload did.`,
  };
}
