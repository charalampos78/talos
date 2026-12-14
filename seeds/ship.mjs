// Ships the starter apps through Talos's own MCP endpoint (the same ship_app tool an AI uses).
// Usage: TALOS_TOKEN=talos_... node seeds/ship.mjs [slug...]
import fs from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const MCP = process.env.TALOS_MCP || 'https://talos.buzee.net/mcp';
const only = process.argv.slice(2);
let id = 0;
async function call(name, args) {
  const r = await fetch(MCP, { method: 'POST', headers: { Authorization: `Bearer ${process.env.TALOS_TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  const text = j.result.content.map((c) => c.text).join('\n');
  if (j.result.isError) throw new Error(text);
  return text;
}
for (const a of JSON.parse(fs.readFileSync(HERE + 'apps.json', 'utf8'))) {
  if (only.length && !only.includes(a.slug)) continue;
  const dir = HERE + a.slug;
  const files = fs.readdirSync(dir).map((f) => ({ path: f, content: fs.readFileSync(`${dir}/${f}`, 'utf8') }));
  const t0 = Date.now();
  try {
    const out = await call('ship_app', { ...a, visibility: 'public', files, message: 'Initial release' });
    console.log(`${a.slug.padEnd(11)} ${((Date.now() - t0) / 1000).toFixed(1)}s  ${(out.match(/https:\/\/[^\s)]+/) || [''])[0]}  ${(out.match(/status[^\n]*/i) || [''])[0].slice(0, 40)}`);
  } catch (e) { console.log(`${a.slug.padEnd(11)} FAILED: ${e.message.slice(0, 200)}`); }
}
