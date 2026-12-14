import 'dotenv/config';

const env = (k, d) => process.env[k] ?? d;

export const config = {
  port: Number(env('PORT', 3040)),
  platformHost: env('PLATFORM_HOST', 'talos.buzee.net'),
  appsDomain: env('APPS_DOMAIN', 'talos.buzee.net'),
  legacyAppsDomain: env('LEGACY_APPS_DOMAIN', ''),   // old apps domain: requests there redirect to the new one
  scheme: env('PUBLIC_SCHEME', 'https'),
  sessionSecret: env('SESSION_SECRET', 'dev-secret'),
  databaseUrl: env('DATABASE_URL'),
  pgAdminUrl: env('PG_ADMIN_URL'),
  appsPgHost: env('APPS_PG_HOST', 'talos-pg'),
  dockerCmd: env('DOCKER_CMD', 'docker'),
  dataDir: env('DATA_DIR', '/var/lib/talos'),
  network: env('DOCKER_NETWORK', 'talos-net'),
  appMemory: env('APP_MEMORY', '256m'),
  appCpus: env('APP_CPUS', '0.5'),
  idleMinutes: Number(env('IDLE_MINUTES', 30)),
  minFreeDiskGb: Number(env('MIN_FREE_DISK_GB', 1.5)),
  maxAppsPerUser: Number(env('MAX_APPS_PER_USER', 5)),
  adminUsernames: env('ADMIN_USERNAMES', 'charalampos78').split(',').map((s) => s.trim()).filter(Boolean),
  portRangeStart: Number(env('PORT_RANGE_START', 41000)),
};

config.platformUrl = `${config.scheme}://${config.platformHost}`;
// Accepts a slug or an app row; a row with a custom domain gets that domain.
config.appUrl = (x) => (typeof x === 'object' && x?.custom_domain)
  ? `https://${x.custom_domain}`
  : `${config.scheme}://${typeof x === 'object' ? x.slug : x}.${config.appsDomain}`;
