import pg from 'pg';
import fs from 'node:fs';
import { config } from './config.js';

pg.types.setTypeParser(20, Number); // bigint ids → JS numbers

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
// An idle connection dropping (e.g. while Docker re-wires talos-pg's networks) must not crash the platform;
// the pool simply opens a new connection on the next query.
pool.on('error', (e) => console.warn('[db] idle connection error:', e.message));

export const q = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0] ?? null;
export const many = async (text, params) => (await pool.query(text, params)).rows;

export async function migrate() {
  const sql = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}

// Admin connection for provisioning per-app databases.
export async function withAdmin(fn) {
  const client = new pg.Client({ connectionString: config.pgAdminUrl });
  await client.connect();
  try { return await fn(client); } finally { await client.end(); }
}
