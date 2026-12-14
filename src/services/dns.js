// Per-app DNS records at GoDaddy, while apps live directly under buzee.net.
// Talos never touches a name it didn't create: existing records and nginx sites are reserved.
import fs from 'node:fs';
import { config } from '../config.js';

const key = process.env.GODADDY_ACCESS_KEY_ID, secret = process.env.GODADDY_SECRET_ACCESS_KEY;
const zone = config.appsDomain.split('.').slice(-2).join('.');               // buzee.net
const sub = config.appsDomain.split('.').slice(0, -2).join('.');             // '' (or 'talos' if apps live under talos.buzee.net)
const enabled = !!(key && secret);
let serverIp = process.env.SERVER_IP || null;
let reserved = new Set();

const api = (path, opts = {}) => fetch(`https://api.godaddy.com/v1/domains/${zone}${path}`, {
  ...opts, headers: { Authorization: `sso-key ${key}:${secret}`, 'Content-Type': 'application/json', Accept: 'application/json' },
  signal: AbortSignal.timeout(15000),
});
const recordName = (slug) => (sub ? `${slug}.${sub}` : slug);

// Names that already exist in DNS or nginx can never become app subdomains.
export async function refreshReserved() {
  const next = new Set(['talos', 'www', 'mail', 'api']);
  try {
    for (const f of fs.readdirSync('/etc/nginx/sites-enabled')) {
      const txt = fs.readFileSync(`/etc/nginx/sites-enabled/${f}`, 'utf8');
      for (const m of txt.matchAll(/server_name\s+([^;]+);/g)) {
        for (const host of m[1].split(/\s+/)) {
          const h = host.toLowerCase();
          if (h.endsWith('.' + config.appsDomain)) next.add(h.slice(0, -(config.appsDomain.length + 1)).split('.').pop());
        }
      }
    }
  } catch { /* nginx dir unreadable: rely on DNS */ }
  if (enabled) {
    const res = await api('/records').catch(() => null);
    if (res?.ok) {
      const ip = await currentIp();
      for (const r of await res.json()) {
        const n = r.name.toLowerCase();
        if (sub && !n.endsWith('.' + sub)) continue;
        const label = sub ? n.slice(0, -(sub.length + 1)) : n;
        if (label.includes('.') || label === '@' || label === '*') { next.add(label.split('.').pop()); continue; }
        next.add(label);
      }
    }
  }
  // names Talos itself created stay usable by their apps; createApp checks the DB for those
  reserved = next;
  return reserved;
}

export const isReserved = (slug) => reserved.has(slug);

async function currentIp() {
  if (!serverIp) serverIp = (await (await fetch('https://checkip.amazonaws.com', { signal: AbortSignal.timeout(8000) })).text()).trim();
  return serverIp;
}

// Apps under the platform host (*.talos.buzee.net) are covered by its wildcard record.
const coveredByWildcard = () => config.appsDomain === config.platformHost || config.appsDomain.endsWith('.' + config.platformHost);

export async function createAppRecord(slug) {
  if (!enabled) return { skipped: 'no GoDaddy credentials' };
  if (coveredByWildcard()) return { skipped: 'wildcard' };
  const name = recordName(slug);
  const got = await api(`/records/A/${name}`);
  if (!got.ok) throw new Error(`GoDaddy API ${got.status}${got.status === 401 ? ' (API key rejected: check GODADDY_* in .env)' : ''}`);
  const existing = await got.json();
  const ip = await currentIp();
  if (existing.length && !(existing.length === 1 && existing[0].data === ip)) throw new Error(`DNS name ${name}.${zone} already exists`);
  const res = await api(`/records/A/${name}`, { method: 'PUT', body: JSON.stringify([{ data: ip, ttl: 600 }]) });
  if (!res.ok) throw new Error(`DNS create failed: ${res.status} ${await res.text()}`);
  return { created: `${name}.${zone}` };
}

// Only removes a record that points at this server (i.e. one Talos made).
// Creates any missing app records (e.g. after GoDaddy was unreachable, or after switching domains).
export async function ensureAllRecords(slugs) {
  if (!enabled || coveredByWildcard()) return;
  for (const s of slugs) await createAppRecord(s).catch((e) => console.warn(`[dns] ${s}: ${e.message}`));
}

export async function deleteAppRecord(slug) {
  if (!enabled) return;
  const name = recordName(slug);
  const existing = await (await api(`/records/A/${name}`)).json().catch(() => []);
  if (existing.length === 1 && existing[0].data === (await currentIp())) await api(`/records/A/${name}`, { method: 'DELETE' });
}
