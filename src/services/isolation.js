// Tenant isolation for app containers.
// - Each app runs on its own bridge network (10.213.0.0/16, a /28 per app), so apps can't reach
//   each other and can't forge X-Talos-* identity headers by calling another app directly.
// - talos-pg joins each app network; per-app roles keep databases apart.
// - Firewall: app networks can't reach the cloud metadata service, this host's services,
//   the VPC or other Docker networks. Public internet egress stays open (apps call APIs).
import { spawn } from 'node:child_process';
import { docker } from './docker.js';
import { config } from '../config.js';

export const APP_POOL = '10.213.0.0/16';
export const netName = (app) => `talos-app-net-${app.id}`;
export function subnetFor(app) {
  const i = Number(app.id);
  if (i >= 4096) throw new Error('app id outside network pool');
  return `10.213.${Math.floor(i / 16)}.${(i % 16) * 16}/28`;
}

export async function ensureAppNetwork(app) {
  const name = netName(app);
  if ((await docker(['network', 'inspect', name])).code !== 0) {
    const r = await docker(['network', 'create', '--driver', 'bridge', '--subnet', subnetFor(app), '--label', `talos.app=${app.slug}`, name]);
    if (r.code !== 0 && !/already exists/.test(r.out)) throw new Error(`network create failed: ${r.out}`);
  }
  const c = await docker(['network', 'connect', name, 'talos-pg']);
  if (c.code !== 0 && !/already exists|endpoint with name/.test(c.out)) throw new Error(`db attach failed: ${c.out}`);
  return name;
}

export async function removeAppNetwork(app) {
  await docker(['network', 'disconnect', '-f', netName(app), 'talos-pg']);
  await docker(['network', 'rm', netName(app)]);
}

const ipt = (args) => new Promise((resolve) => {
  const p = spawn('sudo', ['-n', 'iptables', '-w', ...args]); let out = '';
  p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => resolve({ code, out })); p.on('error', (e) => resolve({ code: -1, out: e.message }));
});

// Idempotent: each rule is added only if missing. Order matters: rules are inserted at the top.
const RULES = [
  // FORWARD path (traffic leaving the app network), evaluated in DOCKER-USER before Docker's own rules
  ['DOCKER-USER', ['-s', APP_POOL, '-d', '169.254.169.254/32', '-j', 'DROP']],   // cloud metadata (instance credentials)
  ['DOCKER-USER', ['-s', APP_POOL, '-d', '172.16.0.0/12', '-j', 'DROP']],        // VPC + other Docker networks
  ['DOCKER-USER', ['-s', APP_POOL, '-d', '192.168.0.0/16', '-j', 'DROP']],
  ['DOCKER-USER', ['-s', APP_POOL, '-d', '10.0.0.0/8', '-j', 'DROP']],           // other Docker networks here use 10.0.x (Coolify, etc.)
  ['DOCKER-USER', ['-s', APP_POOL, '-d', APP_POOL, '-j', 'RETURN']],              // app <-> its db; Docker's isolation chains still split apps
  ['DOCKER-USER', ['-i', 'docker0', '-d', '169.254.169.254/32', '-j', 'DROP']],    // build containers run on the default bridge
  // INPUT path: app containers must not reach services on this host (other sites, Redis, MySQL...)
  ['INPUT', ['-s', APP_POOL, '-j', 'DROP']],
  ['INPUT', ['-s', APP_POOL, '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']],
];

export async function ensureFirewall() {
  const results = [];
  for (const [chain, rule] of RULES) {
    if ((await ipt(['-C', chain, ...rule])).code === 0) continue;
    const r = await ipt(['-I', chain, '1', ...rule]);
    results.push(`${chain} ${rule.join(' ')}: ${r.code === 0 ? 'added' : 'FAILED ' + r.out.trim()}`);
  }
  if (results.length) console.log('[firewall]', results.join(' | '));
}
