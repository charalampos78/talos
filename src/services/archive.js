// Turns an uploaded .zip / .tar.gz / .tar into the files list used by writeFiles,
// and downloads projects from public URLs (incl. GitHub repos) with SSRF protection.
import yauzl from 'yauzl';
import { Parser as TarParser } from 'tar';
import zlib from 'node:zlib';
import dns from 'node:dns/promises';
import net from 'node:net';
import { httpError } from './apps.js';

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 5000;
const SKIP_DIRS = new Set(['node_modules', '.git', '__MACOSX', '.venv', 'venv', '__pycache__', '.next', '.DS_Store']);

function cleanPath(p) {
  const parts = String(p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  if (parts.some((x) => x === '..') || /^[a-zA-Z]:/.test(parts[0] || '')) return null; // zip-slip
  if (parts.some((x) => SKIP_DIRS.has(x))) return null;
  return parts.join('/');
}

function readZip(buf) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buf, { lazyEntries: true, decodeStrings: true }, (err, zip) => {
      if (err) return reject(httpError(400, `Not a valid zip file: ${err.message}`));
      const out = []; let total = 0;
      zip.on('entry', (e) => {
        const isDir = /\/$/.test(e.fileName);
        const mode = (e.externalFileAttributes >>> 16) & 0o170000;
        const path = cleanPath(e.fileName);
        if (isDir || !path || mode === 0o120000) return zip.readEntry(); // skip dirs, junk, symlinks
        total += e.uncompressedSize;
        if (total > MAX_BYTES) return reject(httpError(413, 'Archive is larger than 50 MB uncompressed'));
        if (out.length >= MAX_FILES) return reject(httpError(413, `Archive has more than ${MAX_FILES} files`));
        zip.openReadStream(e, (err2, stream) => {
          if (err2) return reject(err2);
          const chunks = [];
          stream.on('data', (c) => chunks.push(c));
          stream.on('end', () => { out.push({ path, buf: Buffer.concat(chunks) }); zip.readEntry(); });
          stream.on('error', reject);
        });
      });
      zip.on('end', () => resolve(out));
      zip.on('error', (e) => reject(httpError(400, /relative path|absolute path/i.test(e.message) ? `Archive contains an unsafe file path (${e.message.split(': ').pop()}). Zip the project folder's contents only.` : `Could not read zip: ${e.message}`)));
      zip.readEntry();
    });
  });
}

function readTar(buf) {
  return new Promise((resolve, reject) => {
    const out = []; let total = 0;
    const parser = new TarParser({ strict: false });
    parser.on('entry', (e) => {
      const path = cleanPath(e.path);
      if (e.type !== 'File' || !path) return e.resume();
      total += e.size;
      if (total > MAX_BYTES || out.length >= MAX_FILES) { e.resume(); return reject(httpError(413, 'Archive too large (50 MB / 5000 files max)')); }
      const chunks = [];
      e.on('data', (c) => chunks.push(c));
      e.on('end', () => out.push({ path, buf: Buffer.concat(chunks) }));
    });
    parser.on('end', () => resolve(out));
    parser.on('error', (err) => reject(httpError(400, `Not a valid tar archive: ${err.message}`)));
    parser.end(buf);
  });
}

// GitHub zips wrap everything in "repo-branch/"; so do many hand-made zips.
function flatten(entries) {
  const firsts = new Set(entries.map((e) => e.path.split('/')[0]));
  if (firsts.size === 1 && entries.every((e) => e.path.includes('/'))) {
    const prefix = [...firsts][0] + '/';
    return flatten(entries.map((e) => ({ ...e, path: e.path.slice(prefix.length) })));
  }
  return entries;
}

export async function archiveToFiles(buf) {
  if (!buf?.length) throw httpError(400, 'Empty upload. Send the archive as the raw request body (curl --data-binary @app.zip).');
  let entries;
  if (buf[0] === 0x50 && buf[1] === 0x4b) entries = await readZip(buf);
  else if (buf[0] === 0x1f && buf[1] === 0x8b) {
    let raw;
    try { raw = zlib.gunzipSync(buf, { maxOutputLength: MAX_BYTES * 1.2 }); } catch { throw httpError(400, 'Invalid or too large .tar.gz'); }
    entries = await readTar(raw);
  } else if (buf.length > 262 && buf.subarray(257, 262).toString() === 'ustar') entries = await readTar(buf);
  else throw httpError(400, 'Upload must be a .zip, .tar.gz or .tar archive (sent as the raw body, not multipart).');
  entries = flatten(entries);
  if (!entries.length) throw httpError(400, 'The archive contains no files.');
  return entries.map((e) => ({ path: e.path, content: e.buf.toString('base64'), encoding: 'base64' }));
}

// ---------- download from URL ----------

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

async function assertPublicUrl(u) {
  const url = new URL(u);
  if (!['http:', 'https:'].includes(url.protocol)) throw httpError(400, 'Only http(s) URLs are supported');
  const addrs = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw httpError(400, `Cannot resolve ${url.hostname}`);
  if (addrs.some((a) => isPrivateIp(a.address))) throw httpError(400, 'That URL points to a private network address');
  return url;
}

// github.com/owner/repo[/tree/branch[/subdir]] → zipball URL
export function normalizeSourceUrl(u) {
  const m = String(u).match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:\/tree\/([^/]+))?\/?$/);
  if (m) return `https://codeload.github.com/${m[1]}/${m[2]}/zip/${m[3] ? `refs/heads/${m[3]}` : 'HEAD'}`;
  return u;
}

export async function downloadArchive(rawUrl) {
  let url = normalizeSourceUrl(rawUrl);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'Talos-Importer' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url).toString(); continue; }
    if (!res.ok) throw httpError(400, `Download failed: HTTP ${res.status} from ${new URL(url).hostname}`);
    if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) throw httpError(413, 'Download is larger than 50 MB');
    const chunks = []; let total = 0;
    for await (const c of res.body) { total += c.length; if (total > MAX_BYTES) throw httpError(413, 'Download is larger than 50 MB'); chunks.push(c); }
    const buf = Buffer.concat(chunks);
    // A single non-archive file (e.g. a raw index.html) is accepted as-is.
    const isArchive = (buf[0] === 0x50 && buf[1] === 0x4b) || (buf[0] === 0x1f && buf[1] === 0x8b);
    if (!isArchive) {
      const name = new URL(url).pathname.split('/').pop() || 'index.html';
      return [{ path: /\.\w+$/.test(name) ? name : 'index.html', content: buf.toString('base64'), encoding: 'base64' }];
    }
    return archiveToFiles(buf);
  }
  throw httpError(400, 'Too many redirects');
}
