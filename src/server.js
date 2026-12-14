import express from 'express';
import http from 'node:http';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { migrate } from './db.js';
import { attachUser, csrfGuard } from './auth.js';
import api from './routes/api.js';
import oauth from './routes/oauth.js';
import { handleMcp } from './mcp.js';
import files from './routes/files.js';
import appStorage from './routes/appStorage.js';
import { appRouter, connectRouter, handleUpgrade, isAppHost } from './proxy.js';
import { reconcile, startIdleReaper } from './services/apps.js';
import { refreshReserved, ensureAllRecords } from './services/dns.js';
import { many } from './db.js';
import { syncNginx } from './services/nginx.js';
import { ensureFirewall } from './services/isolation.js';
import { purgeDeleted } from './services/storage.js';

await migrate();
await ensureFirewall();
await reconcile();
await refreshReserved().catch((e) => console.warn('reserved names', e.message));
await syncNginx();
ensureAllRecords((await many('SELECT slug FROM apps WHERE custom_domain IS NULL')).map((r) => r.slug));
setInterval(() => refreshReserved().catch(() => {}), 30 * 60_000).unref();
startIdleReaper();
purgeDeleted().catch(() => {});
setInterval(() => purgeDeleted().catch(() => {}), 60 * 60_000).unref();

const platform = express();
platform.disable('x-powered-by');
platform.use((_req, res, next) => {
  // Consent/sign-in pages must never be framed by hosted apps (clickjacking).
  res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});
platform.use(cookieParser());
platform.use(attachUser());

// MCP: CORS-open (browser-based MCP clients), bearer auth only.
platform.use('/mcp', (req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version', 'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS', 'Access-Control-Expose-Headers': 'Mcp-Session-Id, WWW-Authenticate' });
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
platform.all('/mcp', express.json({ limit: '60mb' }), (req, res, next) => handleMcp(req, res).catch(next));

platform.use(csrfGuard);
platform.use(oauth);
platform.use(connectRouter);
platform.use(files);
platform.use('/api/app-storage', appStorage);
platform.use('/api', express.json({ limit: '60mb' }), api);
// Lets the Talos iPhone app (team 8DWTWF6SJK) use talos.buzee.net passkeys in its web view.
platform.get('/.well-known/apple-app-site-association', (_req, res) => res.type('application/json').json({ webcredentials: { apps: ['8DWTWF6SJK.net.buzee.talos'] } }));
platform.get('/healthz', (_req, res) => res.json({ ok: true }));
platform.use(express.static(new URL('../public', import.meta.url).pathname, { index: false, maxAge: 0, etag: true }));
// SPA routes
platform.get(/^\/(?!api\/|mcp|oauth\/|\.well-known\/).*/, (_req, res) => res.sendFile(new URL('../public/index.html', import.meta.url).pathname));
platform.use((err, _req, res, _next) => { console.error(err); res.status(err.status || 500).json({ error: err.status ? err.message : 'Internal error' }); });

const apps = express();
apps.disable('x-powered-by');
apps.use(appRouter);
apps.use((err, _req, res, _next) => { console.error(err); res.status(500).send('Internal error'); });

const root = express();
root.set('trust proxy', 'loopback');
root.use((req, res, next) => (isAppHost(req.headers.host) ? apps(req, res, next) : platform(req, res, next)));

const server = http.createServer(root);
server.on('upgrade', (req, socket, head) => {
  if (isAppHost(req.headers.host)) handleUpgrade(req, socket, head); else socket.destroy();
});
server.listen(config.port, '127.0.0.1', () => console.log(`[talos] listening on 127.0.0.1:${config.port} — ${config.platformUrl}`));
