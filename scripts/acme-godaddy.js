// certbot --manual hook: publishes/removes _acme-challenge TXT records via GoDaddy.
// Usage (by certbot): node acme-godaddy.js auth|cleanup   (uses CERTBOT_DOMAIN, CERTBOT_VALIDATION)
import dotenv from 'dotenv';
dotenv.config({ path: new URL('../.env', import.meta.url).pathname });
const [mode] = process.argv.slice(2);
const key = process.env.GODADDY_ACCESS_KEY_ID, secret = process.env.GODADDY_SECRET_ACCESS_KEY;
const fqdn = process.env.CERTBOT_DOMAIN.replace(/^\*\./, '');
const parts = fqdn.split('.');
const domain = parts.slice(-2).join('.');
const name = ['_acme-challenge', ...parts.slice(0, -2)].join('.');
const api = (path, opts = {}) => fetch(`https://api.godaddy.com/v1/domains/${domain}/records${path}`, {
  ...opts, headers: { Authorization: `sso-key ${key}:${secret}`, 'Content-Type': 'application/json' },
});
if (mode === 'auth') {
  // PATCH appends, so the wildcard and apex challenges can coexist.
  const r = await api('', { method: 'PATCH', body: JSON.stringify([{ type: 'TXT', name, data: process.env.CERTBOT_VALIDATION, ttl: 600 }]) });
  if (!r.ok) { console.error(await r.text()); process.exit(1); }
  // wait until a public resolver sees the value
  const { Resolver } = await import('node:dns/promises');
  const res = new Resolver(); res.setServers(['8.8.8.8', '1.1.1.1']);
  for (let i = 0; i < 40; i++) {
    const vals = (await res.resolveTxt(`${name}.${domain}`).catch(() => [])).flat();
    if (vals.includes(process.env.CERTBOT_VALIDATION)) { await new Promise((r) => setTimeout(r, 20000)); process.exit(0); }
    await new Promise((r) => setTimeout(r, 15000));
  }
  console.error('TXT record did not propagate in time'); process.exit(1);
} else if (mode === 'cleanup') {
  await api(`/TXT/${name}`, { method: 'DELETE' });
}
