// Routes <slug>.<APPS_DOMAIN> requests to the right app: static files or a container.
import express from 'express';
import httpProxy from 'http-proxy';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { q, one } from './db.js';
import { sha256, randomToken } from './auth.js';
import * as apps from './services/apps.js';
import { page, esc } from './views.js';

const APP_COOKIE = '__talos';
const proxy = httpProxy.createProxyServer({ xfwd: true, ws: true, proxyTimeout: 120_000 });
proxy.on('error', (err, req, res) => {
  if (res?.writeHead && !res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/html' }); res.end(statusPage('App unavailable', 'The app is not responding right now. Try again in a moment.')); }
  else res?.destroy?.();
});

const cache = new Map();
async function appForHost(host) {
  const h = (host || '').split(':')[0].toLowerCase();
  const suffix = '.' + config.appsDomain;
  const hit = cache.get(h);
  if (hit && hit.at > Date.now() - 3000) return hit.app;
  let app = null;
  if (h.endsWith(suffix)) {
    const slug = h.slice(0, -suffix.length);
    if (!slug.includes('.')) app = await one('SELECT * FROM apps WHERE slug=$1', [slug]);
  } else {
    app = await one('SELECT * FROM apps WHERE custom_domain=$1', [h]);
  }
  cache.set(h, { app, at: Date.now() });
  return app;
}
// Everything except the platform's own host (and local access) is an app: either
// <slug>.APPS_DOMAIN or an app's custom domain, which nginx only forwards when configured.
export const isAppHost = (host) => {
  const h = (host || '').split(':')[0].toLowerCase();
  return h !== config.platformHost && !['localhost', '127.0.0.1', ''].includes(h);
};

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

async function sessionUser(req, app) {
  const token = parseCookies(req.headers.cookie)[APP_COOKIE];
  if (!token) return null;
  return one(`SELECT u.id, u.username, u.display_name, u.avatar_url FROM app_sessions s JOIN users u ON u.id=s.user_id
              WHERE s.token_hash=$1 AND s.app_id=$2 AND s.expires_at > now()`, [sha256(token), app.id]);
}

// Never let the app see the Talos cookie, and never trust client-sent identity headers.
function scrubAndInject(req, user) {
  for (const k of Object.keys(req.headers)) if (k.startsWith('x-talos-')) delete req.headers[k];
  if (req.headers.cookie) {
    const rest = req.headers.cookie.split(';').map((c) => c.trim()).filter((c) => !c.startsWith(APP_COOKIE + '=')).join('; ');
    if (rest) req.headers.cookie = rest; else delete req.headers.cookie;
  }
  if (user) {
    req.headers['x-talos-user-id'] = String(user.id);
    req.headers['x-talos-username'] = user.username;
    req.headers['x-talos-display-name'] = encodeURIComponent(user.display_name);
    if (user.avatar_url) req.headers['x-talos-avatar-url'] = user.avatar_url;
  }
}

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/');

function statusPage(title, msg, extra = '') {
  return page(title, `<div class="consent"><div class="mark">◆</div><h1>${esc(title)}</h1><p>${msg}</p>${extra}
    <p class="muted small"><a href="${config.platformUrl}">Hosted on Talos</a></p></div>`);
}

export const appRouter = express.Router();

appRouter.use(async (req, res, next) => {
  try {
    // Apps moved from <slug>.talos.buzee.net to <slug>.buzee.net: keep old links working.
    const host = (req.headers.host || '').split(':')[0].toLowerCase();
    if (config.legacyAppsDomain && host.endsWith('.' + config.legacyAppsDomain)) {
      const slug = host.slice(0, -(config.legacyAppsDomain.length + 1));
      return res.redirect(308, `${config.appUrl(slug)}${req.url}`);
    }
    const app = await appForHost(req.headers.host);
    if (!app) return res.status(404).send(statusPage('No app here', `Nothing is deployed at <b>${esc(req.headers.host)}</b> yet. <a href="${config.platformUrl}">Ship one on Talos</a>.`));
    const url = new URL(req.url, 'http://x');
    // An app with its own domain lives there; the talos subdomain forwards to it.
    if (app.custom_domain && (req.headers.host || '').split(':')[0].toLowerCase() !== app.custom_domain) {
      return res.redirect(308, `https://${app.custom_domain}${req.url}`);
    }
    const user = await sessionUser(req, app);

    // ---- built-in auth endpoints ----
    if (url.pathname === '/__talos/me') return res.json({ user: user ? { id: user.id, username: user.username, display_name: user.display_name, avatar_url: user.avatar_url } : null });
    if (url.pathname === '/__talos/login') {
      return res.redirect(`${config.platformUrl}/connect?app=${app.slug}&next=${encodeURIComponent(safeNext(url.searchParams.get('next')))}`);
    }
    if (url.pathname === '/__talos/callback') {
      const row = await one(`DELETE FROM app_login_codes WHERE code_hash=$1 AND app_id=$2 AND expires_at > now() RETURNING user_id`, [sha256(url.searchParams.get('code') || ''), app.id]);
      if (!row) return res.status(400).send(statusPage('Sign-in expired', 'That sign-in link has expired. <a href="/__talos/login">Try again</a>.'));
      const token = randomToken();
      await q(`INSERT INTO app_sessions (token_hash, app_id, user_id, expires_at) VALUES ($1,$2,$3, now() + interval '30 days')`, [sha256(token), app.id, row.user_id]);
      res.cookie(APP_COOKIE, token, { httpOnly: true, secure: config.scheme === 'https', sameSite: 'lax', maxAge: 30 * 86400e3, path: '/' });
      return res.redirect(safeNext(url.searchParams.get('next')));
    }
    if (url.pathname === '/__talos/logout') {
      const t = parseCookies(req.headers.cookie)[APP_COOKIE];
      if (t) await q('DELETE FROM app_sessions WHERE token_hash=$1', [sha256(t)]);
      res.clearCookie(APP_COOKIE, { path: '/' });
      return res.redirect(safeNext(url.searchParams.get('next')));
    }

    if (app.visibility === 'private' && user?.id !== app.owner_id) {
      return res.status(403).send(statusPage('Private app', 'This app is private.', `<a class="btn primary" href="/__talos/login?next=${encodeURIComponent(url.pathname)}">Sign in as owner</a>`));
    }
    if (!app.current_deployment_id) {
      const building = app.status === 'building';
      return res.status(503).send(statusPage(building ? 'Building…' : 'Not deployed yet', building ? `<b>${esc(app.name)}</b> is being built. This page refreshes automatically.` : `<b>${esc(app.name)}</b> hasn't been deployed yet.`)
        .replace('</head>', building ? '<meta http-equiv="refresh" content="5"></head>' : '</head>'));
    }

    scrubAndInject(req, user);

    if (app.runtime === 'static') return serveStatic(app, req, res);

    const awake = await apps.ensureAwake(app);
    if (!awake) return res.status(503).send(statusPage('App unavailable', `<b>${esc(app.name)}</b> is ${esc(app.status)}. The owner can check its logs.`));
    if (app.status !== 'running') cache.clear();
    proxy.web(req, res, { target: `http://127.0.0.1:${app.host_port}` });
  } catch (e) { next(e); }
});

const statics = new Map();
function serveStatic(app, req, res) {
  const dir = apps.staticDir(app.slug, app.current_deployment_id);
  const key = `${app.slug}:${app.current_deployment_id}`;
  if (!statics.has(key)) statics.set(key, express.static(dir, { index: 'index.html', maxAge: '5m', dotfiles: 'ignore' }));
  statics.get(key)(req, res, () => {
    // SPA fallback: unknown paths without a file extension get index.html
    if (path.extname(req.path)) return res.status(404).send('Not found');
    const notFound = path.join(dir, '404.html');
    if (fs.existsSync(notFound) && !fs.existsSync(path.join(dir, 'index.html'))) return res.status(404).sendFile(notFound);
    res.sendFile(path.join(dir, 'index.html'));
  });
}

export async function handleUpgrade(req, socket, head) {
  try {
    const app = await appForHost(req.headers.host);
    if (!app || app.runtime === 'static' || !app.host_port || app.visibility === 'private') return socket.destroy();
    if (!(await apps.ensureAwake(app))) return socket.destroy();
    scrubAndInject(req, await sessionUser(req, app));
    proxy.ws(req, socket, head, { target: `http://127.0.0.1:${app.host_port}` });
  } catch { socket.destroy(); }
}

// Platform side of "Sign in with Talos": /connect?app=slug&next=/path
export const connectRouter = express.Router();
connectRouter.get('/connect', async (req, res, next) => {
  try {
    const app = await one('SELECT * FROM apps WHERE slug=$1', [String(req.query.app || '')]);
    if (!app) return res.status(404).send(statusPage('Unknown app', 'That app does not exist.'));
    if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
    res.send(page(`Sign in to ${app.name}`, `<div class="consent"><div class="app-icon big">${esc(app.icon)}</div>
      <h1>Continue to <em>${esc(app.name)}</em></h1>
      <p>${esc(app.name)} will see your username <b>@${esc(req.user.username)}</b>, display name and avatar. Never your email or password.</p>
      <form method="post" action="/connect"><input type="hidden" name="app" value="${esc(app.slug)}"><input type="hidden" name="next" value="${esc(safeNext(req.query.next))}">
      <button class="btn primary">Continue as @${esc(req.user.username)}</button></form>
      <p class="small muted"><a href="${config.appUrl(app)}">Cancel</a></p></div>`));
  } catch (e) { next(e); }
});
connectRouter.post('/connect', express.urlencoded({ extended: false }), async (req, res, next) => {
  try {
    if (!req.user) return res.redirect('/login');
    const app = await one('SELECT * FROM apps WHERE slug=$1', [String(req.body.app || '')]);
    if (!app) return res.status(404).send('Unknown app');
    const code = randomToken();
    await q(`INSERT INTO app_login_codes (code_hash, app_id, user_id, expires_at) VALUES ($1,$2,$3, now() + interval '2 minutes')`, [sha256(code), app.id, req.user.id]);
    res.redirect(`${config.appUrl(app)}/__talos/callback?code=${encodeURIComponent(code)}&next=${encodeURIComponent(safeNext(req.body.next))}`);
  } catch (e) { next(e); }
});
