import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { SUPPORTED_PROTOCOL_VERSIONS, LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import pg from 'pg';
import { config } from './config.js';
import { one, many } from './db.js';
import { resolveUser, NO_ACCESS_MSG } from './auth.js';
import * as apps from './services/apps.js';
import * as social from './services/social.js';
import { ownedApp, deployAndWait, deploymentStatus, ship, ensureApp, createUploadUrl } from './services/ship.js';
import { downloadArchive } from './services/archive.js';

const INSTRUCTIONS = `Talos hosts apps that AI agents build, at https://<subdomain>.${config.appsDomain}, and has a social feed where people share them.

HOW TO SHIP: pick the fastest path. Writing file contents into a tool call is slow (every character must be generated), so only do that for small apps.
1. If you can run shell commands (code execution sandbox, Claude Code, Cursor, terminal): call get_upload_url (it creates the app if needed), then zip the project folder and send it with ONE curl command. This is the preferred path for anything over ~20 KB or more than a handful of files. If curl fails with a network/proxy/403 error from your sandbox, tell the user to allow the domain ${config.platformHost} in their AI app's code-execution network settings, and meanwhile use another path.
2. If the code is in a public GitHub repo or at a public URL (.zip/.tar.gz or a single file): call import_from_url.
3. Small apps (a few files, under ~20 KB total): call ship_app with the files inline.
4. If none of these work (e.g. no shell and a big project): give the user the project as a downloadable .zip and tell them to open ${config.platformUrl}/apps/<slug> → "Upload" tab and drop the zip there (create the app first with create_app).
Do not strip features or data just to make a project smaller; use path 1, 2 or 4 instead.

Talos detects the app type:
- Static site: an index.html (plus assets). No server needed.
- Front-end build (Vite/React/etc.): package.json with a "build" script and no "start" → Talos builds it and serves dist/ (or build/, out/).
- Node server: package.json with a "start" script (or server.js). MUST listen on process.env.PORT (3000) on 0.0.0.0.
- Python: requirements.txt + main.py/app.py (FastAPI → uvicorn, Flask+gunicorn, or plain). MUST listen on $PORT. Or add a Procfile "web: ...".
- Anything else: include a Dockerfile; the container must listen on $PORT (3000).
- Large data files (JSON, CSV, PDFs) can be shipped as files in the project; or seed them into the database with run_sql.
- Optional talos.json overrides: {"runtime":"node|python|static|docker","build":"...","start":"...","output":"dist"}.

DATABASE: every app gets its own PostgreSQL database. Server apps read the connection string from process.env.DATABASE_URL. Create tables on startup (CREATE TABLE IF NOT EXISTS ...). Use run_sql to inspect or migrate data. Static sites have no database access; if the app needs to store data, build a small Node/Python server.

USER LOGIN FOR FREE: in any hosted app, link to /__talos/login?next=/ to sign visitors in with their Talos account, and /__talos/logout to sign out. Server apps receive the signed-in user on every request as headers X-Talos-User-Id, X-Talos-Username, X-Talos-Display-Name (absent when signed out). Any app (static too) can fetch('/__talos/me') → {user: {...}} or {user: null}. Don't build password auth unless asked.

UPDATING AN EXISTING APP: use edit_files (find/replace, with deploy: true) instead of re-sending whole files with upload_files or ship_app; it is much faster. Group related tweaks into one call.

PHONE APP (native phone features): every Talos app also runs inside the Talos iPhone/Android app, full screen under a thin Talos bar (close, reload, share). No extra build or setup: deploy as usual and the app is on phones. Use standard web APIs to reach the phone's hardware; the phone asks the user's permission per app:
- Camera and microphone, live: navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: true }); record with MediaRecorder. Show the preview in <video playsinline muted autoplay>.
- Take or pick photos/videos: <input type="file" accept="image/*,video/*" capture="environment"> (opens the phone camera or library). Upload big files in parts and store them with Talos file storage.
- GPS: navigator.geolocation.getCurrentPosition / watchPosition with { enableHighAccuracy: true } (only while the app is open).
- Motion and compass: DeviceMotionEvent / DeviceOrientationEvent; on iPhone call DeviceMotionEvent.requestPermission() from a tap first.
- Share sheet: navigator.share({ title, url }). Clipboard, localStorage, IndexedDB and cookies work and persist; Talos sign-in persists.
- Not available: background location, Bluetooth, NFC, contacts, health data, push notifications (not yet), vibration on iPhone.
Inside the phone app navigator.userAgent contains "TalosApp/": hide your own "Install app"/"Add to Home Screen" prompts there. Design mobile-first: <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">, tap targets at least 44px, no hover-only controls, pad the bottom with env(safe-area-inset-bottom), and don't add a fixed top bar that duplicates the Talos bar. Keep navigation on the app's own address; links to other sites open in the phone's browser, and target="_blank" opens in the same view. Users can test each feature on their phone at ${config.platformUrl}/device-check.html.
APP ICON: give every app an icon: a PNG of at least 192x192 (512x512 is best) listed in a web manifest (<link rel="manifest">, icons with purpose "any") and/or <link rel="apple-touch-icon">. After each deploy Talos uses it as the app's icon in the marketplace, the feed and the phone app, unless the owner uploaded an icon on Talos. SVG is not used.

Builds can take 1-3 minutes. If ship_app/deploy returns status "building", call get_deployment until it's "live" or "failed". On failure, read log_tail, fix the files, and redeploy. For large projects, send files in chunks with upload_files and then call deploy. Write files as UTF-8 text; binary assets use encoding "base64". Never upload node_modules or build output.

FILE STORAGE: never keep user uploads on the container's disk (it is replaced on every deploy). Server apps get TALOS_STORAGE_URL and TALOS_STORAGE_TOKEN; store files in Talos's S3 with:
- upload:  POST $TALOS_STORAGE_URL/files  (raw body; headers Authorization: Bearer $TALOS_STORAGE_TOKEN, Content-Type, X-Filename, and X-Talos-User-Id = the signed-in user's id from the request header) → {id, name, size, ...}
- list:    GET  $TALOS_STORAGE_URL/files?user=<id>     - download: GET $TALOS_STORAGE_URL/files/<id>
- link:    GET  $TALOS_STORAGE_URL/files/<id>/url → short-lived URL to give the browser      - delete: DELETE $TALOS_STORAGE_URL/files/<id>
Files are private to the app. If files belong to individual users, ALWAYS pass X-Talos-User-Id on upload and check ownership (list with ?user=) before serving a file to a user, so one user can never see another user's files. Save only the file id in the database. Max 25 MB per file.

Once an app is live, give the user its URL. Launches are announced on the feed automatically for public apps; use post_update to share news.`;

const fileSchema = z.object({
  path: z.string().describe('Relative path, e.g. "index.html" or "src/App.jsx"'),
  content: z.string().describe('File contents (UTF-8 text, or base64 when encoding is "base64")'),
  encoding: z.enum(['utf8', 'base64']).optional(),
});

const ok = (data) => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: `Error: ${e.message}` }] });

function buildServer(user) {
  const server = new McpServer({ name: 'talos', version: '1.1.0' }, { instructions: INSTRUCTIONS });
  const tool = (name, description, inputSchema, handler, annotations = {}) =>
    server.registerTool(name, { description, inputSchema, annotations }, async (args) => {
      try { return ok(await handler(args)); } catch (e) { return fail(e); }
    });

  tool('whoami', 'Show the signed-in Talos account and platform info.', {}, async () => ({
    user: social.publicUser(user), apps_domain: config.appsDomain, profile: `${config.platformUrl}/@${user.username}`,
  }), { readOnlyHint: true });

  tool('check_subdomain', 'Check whether a subdomain is available for a new app.', { slug: z.string() }, async ({ slug }) => {
    const err = apps.validateSlug(slug);
    if (err) return { available: false, reason: err };
    const taken = await one('SELECT owner_id FROM apps WHERE slug=$1', [slug]);
    return { available: !taken, yours: taken?.owner_id === user.id, url: config.appUrl(slug) };
  }, { readOnlyHint: true });

  tool('ship_app',
    'Create (or update) an app and deploy it in one step with the files written inline. Best for SMALL projects (a few files, < ~20 KB); for anything bigger use get_upload_url (if you can run shell commands) or import_from_url. Provide the COMPLETE project files. Creates the subdomain, provisions a PostgreSQL database, builds, runs, and returns the live URL. Re-call with the same slug to ship a new version.',
    {
      name: z.string().describe('Display name, e.g. "Recipe Box"'),
      slug: z.string().optional().describe('Subdomain (lowercase, hyphens). Defaults from name. Reuse to update an existing app.'),
      tagline: z.string().max(140).optional().describe('One-line pitch shown in the marketplace'),
      description: z.string().max(5000).optional().describe('Longer description (markdown)'),
      icon: z.string().max(8).optional().describe('An emoji icon'),
      tags: z.array(z.string()).max(8).optional(),
      visibility: z.enum(['public', 'unlisted', 'private']).optional().describe('public = in marketplace & feed (default); unlisted = link only; private = owner only'),
      files: z.array(fileSchema).describe('All project files'),
      replace: z.boolean().optional().describe('Replace all existing files (default true). false = merge into existing files.'),
      message: z.string().max(200).optional().describe('What changed in this deploy, in a few words (e.g. "Fix relay heats in heat sheet parser"). Shown in the app\'s deploy history; always provide it when updating an app.'),
    },
    (a) => ship(user, a));

  const listingFields = {
    slug: z.string().optional().describe('Subdomain (lowercase, hyphens). Defaults from name. Reuse to update an existing app.'),
    name: z.string().optional().describe('Display name (required when creating a new app)'),
    tagline: z.string().max(140).optional(),
    description: z.string().max(5000).optional(),
    icon: z.string().max(8).optional().describe('An emoji icon'),
    tags: z.array(z.string()).max(8).optional(),
    visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  };

  tool('create_app', 'Create an app (subdomain + database) without deploying anything yet. Usually not needed: get_upload_url, import_from_url and ship_app create the app automatically.',
    listingFields, async (meta) => {
      const { app, created } = await ensureApp(user, meta);
      return { created, slug: app.slug, url: config.appUrl(app), manage: `${config.platformUrl}/apps/${app.slug}` };
    });

  tool('get_upload_url',
    'FASTEST way to ship a project of any size when you can run shell commands. Creates the app if needed and returns a one-time upload URL: zip the project and PUT it with curl. Talos replaces the app\'s files with the archive, builds and deploys, and the curl response contains the deployment status. Prefer this over ship_app for anything beyond a few small files.',
    { ...listingFields, auto_deploy: z.boolean().optional().describe('Deploy right after upload (default true)'), message: z.string().max(200).optional().describe('What changed in this deploy, in a few words (e.g. "Fix relay heats in heat sheet parser"). Shown in the app\'s deploy history; always provide it when updating an app.') },
    async ({ auto_deploy, message, ...meta }) => {
      const { app, created } = await ensureApp(user, meta);
      return { created, ...(await createUploadUrl(user, app, { autoDeploy: auto_deploy !== false, message })) };
    });

  tool('import_from_url', 'Ship a project from a public URL: a GitHub repo (https://github.com/owner/repo or .../tree/branch), a .zip/.tar.gz link, or a single file. Creates the app if needed, replaces its files, and deploys.',
    { ...listingFields, url: z.string().url(), message: z.string().max(200).optional().describe('What changed in this deploy, in a few words (e.g. "Fix relay heats in heat sheet parser"). Shown in the app\'s deploy history; always provide it when updating an app.') },
    async ({ url, message, ...meta }) => {
      const files = await downloadArchive(url);
      const { app, created } = await ensureApp(user, meta);
      await apps.writeFiles(app.slug, files, { replace: true });
      return { created, files_received: files.length, ...(await deployAndWait(app, { message: message || `Imported from ${url}`, source: 'import' })) };
    });

  const deployMsg = z.string().max(200).optional().describe('What changed, in a few words. Shown in the app\'s deploy history; always provide it when deploying.');

  tool('edit_files',
    'FASTEST way to change an existing app: find/replace edits on its source files instead of re-sending whole files. Each old_text must occur exactly once in its file (include enough surrounding lines to be unique); edits apply in order and are all-or-nothing. Set deploy: true to build and deploy in the same call. Use read_file first if you do not have the current text.',
    {
      slug: z.string(),
      edits: z.array(z.object({
        path: z.string().describe('Relative path of an existing text file'),
        old_text: z.string().describe('Exact text to replace; must occur exactly once in the file'),
        new_text: z.string().describe('Replacement text (empty string deletes old_text)'),
      })).min(1),
      deploy: z.boolean().optional().describe('Deploy right after editing (default false)'),
      message: deployMsg,
    },
    async ({ slug, edits, deploy, message }) => {
      const app = await ownedApp(user, slug);
      const result = await apps.editFiles(app.slug, edits);
      if (!deploy) return result;
      if (!result.files_changed.length) return { ...result, deployed: false, note: 'No changes, nothing to deploy' };
      return { ...result, ...(await deployAndWait(app, { message, source: 'ai_edit' })) };
    });

  tool('upload_files', 'Upload whole files into an existing app\'s source (new files, binaries, or large projects in chunks). To change part of an existing file, use edit_files instead. Set deploy: true on the last chunk to deploy in the same call.',
    { slug: z.string(), files: z.array(fileSchema), replace: z.boolean().optional().describe('Clear existing files first (use on the first chunk only)'), deploy: z.boolean().optional().describe('Deploy right after uploading (default false)'), message: deployMsg },
    async ({ slug, files, replace, deploy, message }) => {
      const app = await ownedApp(user, slug);
      const result = await apps.writeFiles(app.slug, files, { replace: !!replace });
      return deploy ? { ...result, ...(await deployAndWait(app, { message, source: 'ai_deploy' })) } : result;
    });

  tool('deploy', 'Build and deploy the app\'s current source files.', { slug: z.string(), message: z.string().max(200).optional().describe('What changed in this deploy, in a few words (e.g. "Fix relay heats in heat sheet parser"). Shown in the app\'s deploy history; always provide it when updating an app.') },
    async ({ slug, message }) => deployAndWait(await ownedApp(user, slug), { message, source: 'ai_deploy' }));

  tool('get_deployment', 'Check a deployment\'s status and build log.', { deployment_id: z.number() }, async ({ deployment_id }) => {
    const d = await one(`SELECT a.owner_id FROM deployments d JOIN apps a ON a.id=d.app_id WHERE d.id=$1`, [deployment_id]);
    if (!d || d.owner_id !== user.id) throw new Error('Deployment not found');
    return deploymentStatus(deployment_id);
  }, { readOnlyHint: true });

  tool('list_my_apps', 'List your apps with status and URLs.', {}, async () =>
    (await social.myApps(user)).map((a) => ({ slug: a.slug, name: a.name, status: a.status, runtime: a.runtime, visibility: a.visibility, url: config.appUrl(a), stars: Number(a.star_count) })),
  { readOnlyHint: true });

  tool('list_files', 'List an app\'s source files.', { slug: z.string() }, async ({ slug }) => apps.listFiles((await ownedApp(user, slug)).slug), { readOnlyHint: true });

  tool('read_file', 'Read one of an app\'s source files (to edit an existing app).', { slug: z.string(), path: z.string() },
    async ({ slug, path }) => apps.readFile((await ownedApp(user, slug)).slug, path), { readOnlyHint: true });

  tool('delete_files', 'Delete files from an app\'s source.', { slug: z.string(), paths: z.array(z.string()) }, async ({ slug, paths }) => {
    await apps.deleteFiles((await ownedApp(user, slug)).slug, paths); return { deleted: paths };
  });

  tool('get_logs', 'Get recent runtime logs (stdout/stderr) of a server app.', { slug: z.string(), tail: z.number().optional() },
    async ({ slug, tail }) => apps.appLogs(await ownedApp(user, slug), tail || 200), { readOnlyHint: true });

  tool('set_env', 'Set or remove environment variables (API keys etc.) for an app. The app restarts automatically.',
    { slug: z.string(), set: z.record(z.string(), z.string()).optional(), unset: z.array(z.string()).optional() },
    async ({ slug, set, unset }) => ({ env_keys: Object.keys((await apps.setEnv(await ownedApp(user, slug), set || {}, { unset: unset || [] })).env) }));

  tool('update_app', 'Update an app\'s marketplace listing (name, tagline, description, icon, tags, visibility).', {
    slug: z.string(), name: z.string().optional(), tagline: z.string().max(140).optional(), description: z.string().max(5000).optional(),
    icon: z.string().max(8).optional(), tags: z.array(z.string()).max(8).optional(), visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  }, async ({ slug, ...fields }) => social.publicApp(await apps.updateApp(await ownedApp(user, slug), fields), user));

  tool('restart_app', 'Restart a server app.', { slug: z.string() }, async ({ slug }) => ({ status: (await apps.restartApp(await ownedApp(user, slug))).status }));

  tool('delete_app', 'Permanently delete an app, its database and its subdomain. Confirm with the user first.', { slug: z.string(), confirm: z.literal(true) },
    async ({ slug }) => { await apps.deleteApp(await ownedApp(user, slug)); return { deleted: slug }; }, { destructiveHint: true });

  tool('run_sql', 'Run SQL against an app\'s own PostgreSQL database (inspect data, migrations, seed data). Returns up to 200 rows.',
    { slug: z.string(), sql: z.string() }, async ({ slug, sql }) => {
      const app = await ownedApp(user, slug);
      const client = new pg.Client({ connectionString: apps.databaseUrl(app, { external: true }), statement_timeout: 15000 });
      await client.connect();
      try {
        const res = await client.query(sql);
        const results = (Array.isArray(res) ? res : [res]).map((r) => ({ command: r.command, rowCount: r.rowCount, rows: r.rows?.slice(0, 200) }));
        return results.length === 1 ? results[0] : results;
      } finally { await client.end(); }
    });

  tool('post_update', 'Post to your Talos feed, optionally attached to one of your apps (e.g. announce a new feature).',
    { body: z.string().max(5000), app_slug: z.string().optional() }, async ({ body, app_slug }) => {
      const app = app_slug ? await ownedApp(user, app_slug) : null;
      return social.createPost(user, { body, appId: app?.id, kind: app ? 'update' : 'post' });
    });

  tool('read_feed', 'Read recent posts from the Talos community feed.', { scope: z.enum(['everyone', 'following']).optional() },
    async ({ scope }) => (await social.feed({ viewer: user, scope: scope || 'everyone', limit: 20 })).map((p) => ({
      id: p.id, by: p.author.username, body: p.body, app: p.app?.url, likes: p.like_count, comments: p.comment_count, at: p.created_at,
    })), { readOnlyHint: true });

  tool('browse_marketplace', 'Search apps in the Talos marketplace.', { search: z.string().optional(), sort: z.enum(['trending', 'top', 'new']).optional() },
    async ({ search, sort }) => (await social.listApps({ viewer: user, search, sort, limit: 20 })).map((a) => ({
      name: a.name, tagline: a.tagline, url: config.appUrl(a), by: a.owner_username, stars: Number(a.star_count),
    })), { readOnlyHint: true });

  return server;
}

export async function handleMcp(req, res) {
  let user = null;
  // Log rejected MCP calls with the reason, so client incompatibilities are visible in journalctl.
  const chunks = [];
  const [write, end] = [res.write.bind(res), res.end.bind(res)];
  res.write = (c, ...a) => { if (c && chunks.length < 4) chunks.push(Buffer.from(c)); return write(c, ...a); };
  res.end = (c, ...a) => { if (c && typeof c !== 'function') chunks.push(Buffer.from(c)); return end(c, ...a); };
  res.on('finish', () => {
    const rpcName = Array.isArray(req.body) ? req.body.map((m) => m.method).join(',') : req.body?.method;
    const toolName = req.body?.params?.name ? `:${req.body.params.name}` : '';
    if (res.statusCode < 400) console.log(`[mcp] ${res.statusCode} ${rpcName}${toolName} user=${user?.username || '-'} ua=${req.headers['user-agent']}`);
    if (res.statusCode >= 400 && res.statusCode !== 401) {
      const rpc = Array.isArray(req.body) ? req.body.map((m) => m.method).join(',') : req.body?.method;
      console.warn(`[mcp] ${res.statusCode} ${req.method} rpc=${rpc} proto=${req.headers['mcp-protocol-version']} accept=${req.headers.accept} ua=${req.headers['user-agent']} body=${Buffer.concat(chunks).toString().slice(0, 300)}`);
    }
  });
  user = await resolveUser(req, { allowNoAccess: true });
  if (user && !user.mcp_access) {
    // Signed in but not invited (or access was revoked): a 403, not a 401, so clients don't loop on re-auth.
    return res.status(403).json({ jsonrpc: '2.0', error: { code: -32003, message: NO_ACCESS_MSG }, id: null });
  }
  if (!user) {
    res.set('WWW-Authenticate', `Bearer resource_metadata="${config.platformUrl}/.well-known/oauth-protected-resource"`);
    return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Authentication required' }, id: null });
  }
  if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  // Clients newer than this SDK (e.g. Claude sending a 2026 protocol version) would get a 400.
  // Treat any unknown version as the newest one we speak; the core protocol is backward compatible.
  const pv = req.headers['mcp-protocol-version'];
  if (pv && !SUPPORTED_PROTOCOL_VERSIONS.includes(pv)) {
    req.headers['mcp-protocol-version'] = LATEST_PROTOCOL_VERSION;
    // the transport builds its Request from rawHeaders
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      if (req.rawHeaders[i].toLowerCase() === 'mcp-protocol-version') req.rawHeaders[i + 1] = LATEST_PROTOCOL_VERSION;
    }
  }
  const server = buildServer(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
