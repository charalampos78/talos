// Points talos.<domain> and *.talos.<domain> at this server via the GoDaddy API.
// Usage: node scripts/dns.js [--check]
import 'dotenv/config';

const key = process.env.GODADDY_ACCESS_KEY_ID, secret = process.env.GODADDY_SECRET_ACCESS_KEY;
if (!key || !secret) { console.error('GODADDY_ACCESS_KEY_ID / GODADDY_SECRET_ACCESS_KEY missing in .env'); process.exit(1); }
const host = process.env.PLATFORM_HOST || 'talos.buzee.net';
const parts = host.split('.');
const domain = parts.slice(-2).join('.');
const name = parts.slice(0, -2).join('.');
const ip = process.env.SERVER_IP || (await (await fetch('https://checkip.amazonaws.com')).text()).trim();
const api = (path, opts = {}) => fetch(`https://api.godaddy.com/v1/domains/${domain}${path}`, {
  ...opts, headers: { Authorization: `sso-key ${key}:${secret}`, 'Content-Type': 'application/json', Accept: 'application/json' },
});

for (const rec of [name, `*.${name}`]) {
  const res = await api(`/records/A/${encodeURIComponent(rec)}`);
  if (!res.ok) { console.error(`GET ${rec}: ${res.status} ${await res.text()}`); process.exit(1); }
  const existing = await res.json();
  const current = existing.map((r) => r.data).join(',') || '(none)';
  if (existing.length === 1 && existing[0].data === ip) { console.log(`${rec}.${domain} A ${ip} — already set`); continue; }
  if (process.argv.includes('--check')) { console.log(`${rec}.${domain} A currently ${current}, would set ${ip}`); continue; }
  const put = await api(`/records/A/${encodeURIComponent(rec)}`, { method: 'PUT', body: JSON.stringify([{ data: ip, ttl: 600 }]) });
  console.log(put.ok ? `${rec}.${domain} A ${current} → ${ip}` : `PUT ${rec}: ${put.status} ${await put.text()}`);
}
