// Keeps nginx's list of app hostnames in sync, so nginx forwards exactly those names to Talos
// (no catch-all: other names on the shared domain keep going wherever they go today).
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { many } from '../db.js';
import { config } from '../config.js';

const FILE = process.env.NGINX_APP_HOSTS || '/etc/nginx/talos/app-hosts.conf';
const run = (args) => new Promise((resolve) => {
  const p = spawn('sudo', ['-n', ...args]); let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => resolve({ code, out })); p.on('error', (e) => resolve({ code: -1, out: e.message }));
});

let chain = Promise.resolve();
export function syncNginx() {
  chain = chain.then(async () => {
    if (config.appsDomain === config.platformHost || config.appsDomain.endsWith('.' + config.platformHost)) {
      // served by the platform's own wildcard block: keep the apps block empty
      const placeholder = 'server_name talos-no-apps.invalid;\n';
      if ((await fs.readFile(FILE, 'utf8').catch(() => '')) !== placeholder) { await fs.writeFile(FILE, placeholder); await run(['/usr/sbin/nginx', '-s', 'reload']); }
      return;
    }
    const rows = await many(`SELECT slug, custom_domain FROM apps`);
    const hosts = rows.flatMap((r) => [`${r.slug}.${config.appsDomain}`, ...(r.custom_domain ? [r.custom_domain] : [])]);
    const body = `# Managed by Talos (src/services/nginx.js). Do not edit.\nserver_name ${hosts.length ? [...new Set(hosts)].join(' ') : 'talos-no-apps.invalid'};\n`;
    const prev = await fs.readFile(FILE, 'utf8').catch(() => '');
    if (prev === body) return;
    await fs.writeFile(FILE, body);
    const test = await run(['/usr/sbin/nginx', '-t']);
    if (test.code !== 0) { await fs.writeFile(FILE, prev); console.error('[nginx] config test failed, reverted:', test.out); return; }
    const reload = await run(['/usr/sbin/nginx', '-s', 'reload']);
    console.log(`[nginx] app hosts: ${hosts.length}${reload.code ? ' (reload failed: ' + reload.out + ')' : ''}`);
  }).catch((e) => console.error('[nginx] sync error', e.message));
  return chain;
}
