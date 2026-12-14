// Hero deploy console: replays what really happens when an AI ships an app to Talos.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SCRIPT = (domain) => [
  { t: 'cmd', text: 'claude › "Build a team standup board and ship it to Talos"' },
  { t: 'dim', text: '→ talos.get_upload_url({ name: "Standup Board" })' },
  { t: 'ok', text: '✓ subdomain reserved   standup-board.' + domain },
  { t: 'ok', text: '✓ postgres provisioned  app_standup_board' },
  { t: 'dim', text: '$ zip -r app.zip . && curl -X PUT --data-binary @app.zip …' },
  { t: 'ok', text: '✓ upload received      24 files · 182 KB · 0.3s' },
  { t: 'bar', text: 'building image' },
  { t: 'ok', text: '✓ runtime detected      node 20' },
  { t: 'ok', text: '✓ health check passed   :3000 responding' },
  { t: 'live', text: 'LIVE  https://standup-board.' + domain },
  { t: 'dim', text: '↳ launch posted to the feed' },
];

export function mountConsole(el, domain) {
  const body = el.querySelector('.console-body');
  const lines = SCRIPT(domain);
  let timer = null, alive = true;

  const row = (l) => {
    const d = document.createElement('div');
    d.className = `cl ${l.t}`;
    if (l.t === 'bar') d.innerHTML = `<span>${l.text}</span><span class="bar"><i></i></span><span class="pct">0%</span>`;
    else d.textContent = l.text;
    return d;
  };

  if (reduced) { lines.forEach((l) => { const d = row(l); if (l.t === 'bar') { d.querySelector('i').style.width = '100%'; d.querySelector('.pct').textContent = '100%'; } body.append(d); }); return () => {}; }

  const wait = (ms) => new Promise((r) => { timer = setTimeout(r, ms); });

  async function type(d, text) {
    d.textContent = '';
    d.classList.add('typing');
    for (let i = 1; i <= text.length && alive; i++) { d.textContent = text.slice(0, i); await wait(text.length > 50 ? 14 : 22); }
    d.classList.remove('typing');
  }

  async function run() {
    while (alive) {
      body.innerHTML = '';
      for (const l of lines) {
        if (!alive) return;
        const d = row(l);
        body.append(d);
        if (l.t === 'cmd' || l.t === 'dim') await type(d, l.text);
        else if (l.t === 'bar') {
          const fill = d.querySelector('i'), pct = d.querySelector('.pct');
          for (let p = 0; p <= 100 && alive; p += 4) { fill.style.width = p + '%'; pct.textContent = p + '%'; await wait(45); }
        } else await wait(260);
        await wait(l.t === 'cmd' ? 500 : 160);
      }
      await wait(5200);
    }
  }
  run();
  return () => { alive = false; clearTimeout(timer); };
}
