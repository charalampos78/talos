// Talos platform: where the mini apps are listed and served from.
export const PLATFORM_URL = 'https://talos.buzee.net';
export const APPS_DOMAIN = 'talos.buzee.net';

// Pinned at the top of the home screen. SwimAi is the first use case.
export const FEATURED_SLUGS = ['swimai'];

export type TalosApp = {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  icon: string;
  icon_url: string | null;
  url: string;
  status: string;
  owner: { username: string; display_name: string };
};

export async function fetchApps(): Promise<TalosApp[]> {
  const r = await fetch(`${PLATFORM_URL}/api/apps`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Talos returned ${r.status}`);
  const body = (await r.json()) as { apps: TalosApp[] };
  return body.apps;
}

export async function fetchApp(slug: string): Promise<TalosApp> {
  const r = await fetch(`${PLATFORM_URL}/api/apps/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(r.status === 404 ? 'App not found' : `Talos returned ${r.status}`);
  return ((await r.json()) as { app: TalosApp }).app;
}

// Pages on Talos (the platform and every *.talos.buzee.net app) stay inside the app.
// Everything else opens in the phone's browser.
export function isTalosUrl(url: string): boolean {
  if (/^(about:|data:|blob:)/.test(url)) return true;
  const m = url.match(/^https:\/\/([^/:?#]+)/i);
  if (!m) return false;
  const host = m[1].toLowerCase();
  return host === APPS_DOMAIN || host.endsWith(`.${APPS_DOMAIN}`);
}

export const appUrl = (slug: string) => `https://${slug}.${APPS_DOMAIN}/`;

// Where a link should go from the Talos home screen (the web app):
// the platform stays in the home view, a Talos app opens full screen, anything else goes to the browser.
export type LinkTarget = { kind: 'platform' } | { kind: 'app'; slug: string } | { kind: 'external' };
export function classify(url: string): LinkTarget {
  if (/^(about:|data:|blob:)/.test(url)) return { kind: 'platform' };
  const m = url.match(/^https:\/\/([^/:?#]+)/i);
  if (!m) return { kind: 'external' };
  const host = m[1].toLowerCase();
  if (host === APPS_DOMAIN) return { kind: 'platform' };
  if (host.endsWith(`.${APPS_DOMAIN}`)) return { kind: 'app', slug: host.slice(0, -(APPS_DOMAIN.length + 1)).split('.').pop()! };
  return { kind: 'external' };
}
