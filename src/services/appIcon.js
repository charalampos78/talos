import crypto from 'node:crypto';
import { config } from '../config.js';
import { q, one } from '../db.js';
import { store, remove, storageEnabled } from './storage.js';

// After a deploy, use the icon the app declares for itself (web manifest or apple-touch-icon)
// as its Talos listing icon, so the marketplace, feed and phone app show the same icon as the app.
// An icon the owner uploaded by hand always wins (icon_auto = false).

const MAX_BYTES = 2e6;
const TIMEOUT_MS = 10_000;

// Only ever fetch from the app's own origin: the URLs come from user code, and following them
// anywhere else would let an app make the server fetch internal addresses.
function sameOrigin(href, base) {
  try {
    const u = new URL(href, base);
    return u.origin === new URL(base).origin ? u : null;
  } catch { return null; }
}

async function get(url, { maxBytes = MAX_BYTES } = {}) {
  const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'TalosIconFetcher/1' } });
  if (r.status !== 200) return null;
  const len = Number(r.headers.get('content-length') || 0);
  if (len > maxBytes) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length > maxBytes ? null : { buf, type: r.headers.get('content-type') || '' };
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(2).find((v) => v !== undefined) ?? null;
const largest = (sizes) => Math.max(0, ...String(sizes || '').split(/\s+/).map((s) => parseInt(s, 10) || 0));

// Candidate icon URLs, best first.
async function candidates(base) {
  const page = await get(base, { maxBytes: 1e6 });
  const html = page?.buf.toString('utf8') || '';
  const links = html.match(/<link\b[^>]*>/gi) || [];
  const out = [];

  const manifestTag = links.find((t) => /\bmanifest\b/i.test(attr(t, 'rel') || ''));
  const manifestUrl = manifestTag && sameOrigin(attr(manifestTag, 'href'), base);
  if (manifestUrl) {
    try {
      const m = await get(manifestUrl.href, { maxBytes: 200_000 });
      const icons = (m ? JSON.parse(m.buf.toString('utf8')).icons : null) || [];
      icons
        .filter((i) => i?.src && !/svg/i.test(i.type || '') && !/\.svg(\?|$)/i.test(i.src))
        .filter((i) => !i.purpose || /\bany\b/.test(i.purpose)) // maskable-only icons are cropped oddly
        .sort((a, b) => largest(b.sizes) - largest(a.sizes))
        .forEach((i) => out.push(sameOrigin(i.src, manifestUrl.href)));
    } catch { /* bad manifest: fall through to the other sources */ }
  }
  links.filter((t) => /apple-touch-icon/i.test(attr(t, 'rel') || '')).forEach((t) => out.push(sameOrigin(attr(t, 'href'), base)));
  links.filter((t) => /^(shortcut )?icon$/i.test(attr(t, 'rel') || '') && largest(attr(t, 'sizes')) >= 128).forEach((t) => out.push(sameOrigin(attr(t, 'href'), base)));
  out.push(sameOrigin('/apple-touch-icon.png', base));

  const seen = new Set();
  return out.filter((u) => u && /^https?:$/.test(u.protocol) && !seen.has(u.href) && seen.add(u.href));
}

export async function refreshAutoIcon(appId) {
  if (!storageEnabled) return { skipped: 'storage disabled' };
  const app = await one('SELECT * FROM apps WHERE id=$1', [appId]);
  if (!app) return { skipped: 'no app' };
  if (app.icon_upload_id && !app.icon_auto) return { skipped: 'owner uploaded an icon' };
  if (app.visibility === 'private') return { skipped: 'private app' };

  const base = config.appUrl(app);
  for (const url of await candidates(base)) {
    let got;
    try { got = await get(url.href); } catch { continue; }
    if (!got?.buf.length) continue;
    const sha = crypto.createHash('sha256').update(got.buf).digest('hex');
    const current = app.icon_upload_id ? await one('SELECT * FROM uploads WHERE id=$1', [app.icon_upload_id]) : null;
    if (current?.sha256 === sha) return { unchanged: url.href };
    let up;
    try { up = await store({ kind: 'app_icon', buf: got.buf, ownerId: app.owner_id, appId: app.id, filename: 'app-icon' }); }
    catch { continue; } // not a PNG/JPEG/GIF/WebP, or too big: try the next candidate
    // Don't overwrite an icon the owner uploaded while we were fetching.
    const set = await one(`UPDATE apps SET icon_upload_id=$1, icon_auto=true WHERE id=$2 AND (icon_upload_id IS NULL OR icon_auto) RETURNING id`, [up.id, app.id]);
    if (!set) { await remove(up); return { skipped: 'owner uploaded an icon' }; }
    if (current) await remove(current);
    return { updated: url.href };
  }
  return { none: true };
}
