// One-off: give existing apps the icon they declare for themselves (see src/services/appIcon.js).
// Run from the repo root: node scripts/backfill-app-icons.mjs [slug...]
import { many, pool, migrate } from '../src/db.js';
import { refreshAutoIcon } from '../src/services/appIcon.js';

await migrate();
const slugs = process.argv.slice(2);
const apps = await many(slugs.length ? 'SELECT id, slug FROM apps WHERE slug = ANY($1) ORDER BY id' : 'SELECT id, slug FROM apps ORDER BY id', slugs.length ? [slugs] : []);
for (const a of apps) {
  try { console.log(a.slug.padEnd(14), JSON.stringify(await refreshAutoIcon(a.id))); }
  catch (e) { console.log(a.slug.padEnd(14), 'error', e.message); }
}
await pool.end();
