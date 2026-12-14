// Talos web client: tiny router + views, no build step.
import { mountConsole } from '/console.js';
import { mountField } from '/field.js';
import { passkeysSupported, platformAuthenticator, passkeyLabel, registerPasskey, signInWithPasskey } from '/passkey.js';
// Inside the Talos phone app (its web view adds TalosApp/ to the user agent).
if (/TalosApp\//.test(navigator.userAgent)) document.documentElement.classList.add('in-talos');
let cleanup = null; // teardown for the current page's animation
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null;
let platform = {};

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Send a picked image to Talos (stored privately in S3, served through /files/<id>).
async function uploadImage(file, kind, app) {
  if (file.size > 10e6) throw new Error('Image is too large (max 10 MB)');
  const res = await fetch(`/api/uploads?kind=${kind}${app ? `&app=${encodeURIComponent(app)}` : ''}`, {
    method: 'POST', body: file, credentials: 'same-origin',
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}
const iconHtml = (a) => `<span class="app-icon">${a?.icon_url ? `<img src="${esc(a.icon_url)}" alt="">` : esc(a?.icon)}</span>`;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return 'just now';
  const units = [[60, 'm'], [3600, 'h'], [86400, 'd'], [604800, 'w']];
  for (let i = units.length - 1; i >= 0; i--) if (s >= units[i][0]) return Math.floor(s / units[i][0]) + units[i][1];
  return '';
};
const avatar = (u, cls = '') => `<span class="avatar ${cls}">${u?.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc((u?.display_name || u?.username || '?')[0].toUpperCase())}</span>`;
const linkify = (s) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);

// ---------- router ----------
const routes = [
  [/^\/$/, feedPage],
  [/^\/explore$/, explorePage],
  [/^\/apps\/([a-z0-9-]+)$/, appPage],
  [/^\/@([a-z0-9_]+)$/, profilePage],
  [/^\/login$/, () => authPage('login')],
  [/^\/signup$/, () => authPage('signup')],
  [/^\/connect-ai$/, connectPage],
  [/^\/dashboard$/, dashboardPage],
  [/^\/settings$/, settingsPage],
  [/^\/post\/(\d+)$/, postPage],
  [/^\/invite\/([A-Za-z0-9]+)$/, invitePage],
  [/^\/admin$/, adminPage],
];

function navigate(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  render();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (a && !e.metaKey && !e.ctrlKey && a.origin === location.origin) { e.preventDefault(); navigate(a.pathname + a.search); }
});
window.addEventListener('popstate', render);

async function render() {
  const path = location.pathname;
  document.querySelectorAll('.nav a, .dock a').forEach((a) => a.classList.toggle('active', a.pathname === path));
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      cleanup?.(); cleanup = null;
      view.classList.remove('enter');
      view.innerHTML = '<div class="loading" role="status"><span></span>Loading</div>';
      try { await fn(...m.slice(1)); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      void view.offsetWidth; view.classList.add('enter');
      window.scrollTo(0, 0);
      return;
    }
  }
  view.innerHTML = '<div class="empty">Page not found. <a href="/" data-link>Go home</a></div>';
}

function renderNav() {
  $('#nav-right').innerHTML = me
    ? `${me.is_admin ? '<a class="btn small" href="/admin" data-link>Admin</a>' : ''}<a class="btn small" href="/dashboard" data-link>My apps</a>
       <a href="/@${esc(me.username)}" data-link title="Profile">${avatar(me)}</a>`
    : `<a class="btn small" href="/login" data-link>Sign in</a><a class="btn small primary" href="/signup" data-link>Get started</a>`;
  // Phone layout: the header's links move to a bottom dock.
  const tab = (href, icon, label) => `<a href="${href}" data-link${location.pathname === href ? ' class="active"' : ''}>${icon}<span>${label}</span></a>`;
  $('#dock').innerHTML = [
    tab('/', ICON.home, 'Feed'),
    tab('/explore', ICON.compass, 'Explore'),
    me ? tab('/dashboard', ICON.grid, 'My apps') : tab('/connect-ai', ICON.bolt, 'Connect AI'),
    me ? tab(`/@${esc(me.username)}`, avatar(me), 'Profile') : tab('/login', ICON.user, 'Sign in'),
  ].join('');
}

const requireLogin = () => { if (!me) { navigate(`/login?next=${encodeURIComponent(location.pathname)}`, true); return false; } return true; };

// ---------- shared components ----------
function appEmbed(app) {
  if (!app) return '';
  // The card itself launches the live app; "Details" goes to the app's Talos page.
  return `<div class="app-embed">
    <a class="app-embed-open" href="${esc(app.url)}" target="_blank" rel="noopener" title="Open ${esc(app.name)}">
      ${iconHtml(app)}
      <span><b>${esc(app.name)}</b><br><span class="muted small">${esc(app.tagline || app.url.replace('https://', ''))}</span></span></a>
    <a class="btn small ghost" href="/apps/${esc(app.slug)}" data-link>Details</a>
    <a class="btn small primary" href="${esc(app.url)}" target="_blank" rel="noopener">Open ↗</a></div>`;
}

function appCard(a) {
  return `<a class="app-card" href="/apps/${esc(a.slug)}" data-link>
    <div class="row">${iconHtml(a)}<div><div class="title">${esc(a.name)}</div><div class="muted small">by @${esc(a.owner?.username)}</div></div></div>
    <div class="tagline">${esc(a.tagline || 'No description yet')}</div>
    <div class="meta"><span>★ ${a.star_count}</span><span>${(a.tags || []).slice(0, 3).map((t) => '#' + esc(t)).join(' ')}</span></div></a>`;
}

const ic = (d) => `<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  faceid: ic('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9v1M15 9v1M12 9v4h-1M9 16c1.6 1.3 4.4 1.3 6 0"/>'),
  heart: ic('<path d="M12 20s-7-4.4-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.6-9 9-9 9z"/>'),
  chat: ic('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  share: ic('<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/>'),
  photo: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  home: ic('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
  compass: ic('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'),
  grid: ic('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  bolt: ic('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
  user: ic('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
};
function postHtml(p) {
  const badge = p.kind === 'launch' ? '<span class="badge launch">launched an app</span>' : p.kind === 'update' ? '<span class="badge">shipped an update</span>' : '';
  const mine = me && me.username === p.author.username;
  return `<article class="card post" data-post="${p.id}">
    <header class="post-head">
      <a href="/@${esc(p.author.username)}" data-link>${avatar(p.author)}</a>
      <div class="who"><a class="name" href="/@${esc(p.author.username)}" data-link>${esc(p.author.display_name)}</a> ${badge}
        <div class="muted small">@${esc(p.author.username)} · <a href="/post/${p.id}" data-link class="muted">${ago(p.created_at)}</a></div></div>
      ${mine ? '<button class="icon-btn" data-act="delete" title="Delete post" aria-label="Delete post">✕</button>' : ''}
    </header>
    <div class="post-body">${linkify(p.body)}</div>
    ${p.images?.length ? `<div class="post-images n${p.images.length}">${p.images.map((i) => `<a href="${esc(i.url)}" target="_blank" rel="noopener"><img src="${esc(i.url)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
    ${appEmbed(p.app)}
    <div class="post-stats muted small" ${p.like_count || p.comment_count ? '' : 'hidden'}><span class="likes" data-n="${p.like_count}">${p.like_count ? `♥ ${p.like_count}` : ''}</span><span>${p.comment_count ? `${p.comment_count} comment${p.comment_count === 1 ? '' : 's'}` : ''}</span></div>
    <div class="actions">
      <button class="act ${p.liked ? 'on' : ''}" data-act="like">${ICON.heart} Like</button>
      <button class="act" data-act="comments">${ICON.chat} Comment</button>
      <button class="act" data-act="share">${ICON.share} Share</button>
    </div>
    <div class="comments" hidden></div>
  </article>`;
}

function bindPosts(root) {
  if (root.dataset.bound) return;
  root.dataset.bound = '1';
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const el = btn.closest('[data-post]');
    const id = el.dataset.post;
    try {
      if (btn.dataset.act === 'like') {
        if (!requireLogin()) return;
        const on = !btn.classList.contains('on');
        btn.classList.toggle('on', on);
        const likes = el.querySelector('.likes'), n = Number(likes.dataset.n) + (on ? 1 : -1);
        likes.dataset.n = n; likes.textContent = n > 0 ? `♥ ${n}` : '';
        el.querySelector('.post-stats').hidden = !el.querySelector('.post-stats').textContent.trim();
        await api(`/posts/${id}/like`, { method: 'POST', body: { on } }).catch((err) => { btn.classList.toggle('on', !on); throw err; });
      } else if (btn.dataset.act === 'share') {
        const url = `${location.origin}/post/${id}`;
        if (navigator.share) await navigator.share({ url }).catch(() => {});
        else { await navigator.clipboard.writeText(url); toast('Link copied'); }
      } else if (btn.dataset.act === 'delete') {
        if (!confirm('Delete this post?')) return;
        await api(`/posts/${id}`, { method: 'DELETE' }); el.remove();
      } else if (btn.dataset.act === 'comments') {
        const box = el.querySelector('.comments');
        box.hidden = !box.hidden;
        if (!box.hidden) await loadComments(id, box);
      }
    } catch (err) { toast(err.message); }
  });
}

async function loadComments(id, box) {
  const { comments } = await api(`/posts/${id}/comments`);
  box.innerHTML = comments.map((c) => `<div class="comment"><a href="/@${esc(c.username)}" data-link><b>${esc(c.display_name)}</b></a>${linkify(c.body)} <span class="muted small">${ago(c.created_at)}</span></div>`).join('')
    + (me ? `<form class="row" style="margin-top:8px"><input name="body" placeholder="Write a comment…" maxlength="2000"><button class="btn small">Reply</button></form>` : '');
  const f = box.querySelector('form');
  f?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api(`/posts/${id}/comments`, { method: 'POST', body: { body: f.body.value } }); await loadComments(id, box); }
    catch (err) { toast(err.message); }
  });
}

// Infinite feed: loads a page, then the next one as the reader nears the bottom.
async function postList(query, root) {
  const base = query ? `${query}&` : '?';
  root.innerHTML = '';
  root.nextElementSibling?.classList.contains('feed-more') && root.nextElementSibling.remove();
  const more = document.createElement('div');
  more.className = 'feed-more'; more.setAttribute('role', 'status');
  root.after(more);
  bindPosts(root);
  let next = null, busy = false, done = false, first = true;
  const load = async () => {
    if (busy || done) return;
    busy = true; more.innerHTML = '<span class="spin"></span>';
    try {
      const page = await api(`/feed${base}limit=15${next ? `&before=${next}` : ''}`);
      root.insertAdjacentHTML('beforeend', page.posts.map(postHtml).join(''));
      next = page.next; done = !next;
      if (first && !page.posts.length) { more.innerHTML = '<div class="empty">No posts yet. Ship an app or say hello.</div>'; return; }
      more.innerHTML = done ? '<span class="muted small">You’re all caught up</span>' : '';
    } catch (err) { more.innerHTML = `<button class="btn small">Couldn't load more. Try again</button>`; more.querySelector('button').onclick = load; }
    finally { busy = false; first = false; }
    if (!done && more.getBoundingClientRect().top < innerHeight + 800) load();
  };
  const io = new IntersectionObserver((entries) => {
    if (!document.contains(more)) return io.disconnect();
    if (entries.some((e) => e.isIntersecting)) load();
  }, { rootMargin: '800px 0px' });
  io.observe(more);
  await load();
}

// ---------- pages ----------
async function feedPage() {
  const scope = new URLSearchParams(location.search).get('scope') || 'everyone';
  const [{ apps: trending }, { apps: fresh }, mine, { users: suggested }] = await Promise.all([
    api('/apps?sort=trending'), api('/apps?sort=new'), me ? api('/my/apps') : { apps: [] }, api('/suggestions')]);
  const hero = me ? '' : `<section class="hero">
      <div class="hero-copy">
        <h1 class="assemble">${['Your AI builds it.', 'Talos ships it.'].map((line, i) => `<span class="line" style="--i:${i}">${esc(line)}</span>`).join('')}</h1>
        <p class="lede">Ask Claude, ChatGPT or any AI agent to build an app. It goes live on its own address with a database and user sign-in already set up, and lands in a feed of people who build too.</p>
        <div class="row cta"><a class="btn primary" href="/signup" data-link>Start shipping</a><a class="btn" href="/connect-ai" data-link>See how it connects</a></div>
      </div>
      <figure class="console hud" id="console" aria-label="Example: an AI shipping an app to Talos">
        <figcaption><span class="dots"><i></i><i></i><i></i></span>deploy session<span class="rec">live</span></figcaption>
        <div class="console-body" aria-live="off"></div>
      </figure>
      <ol class="steps">
        <li><b>Connect</b><span>Add Talos to your AI as a connector. One URL, one sign-in.</span></li>
        <li><b>Build</b><span>"Build me a habit tracker with a database and ship it to Talos."</span></li>
        <li><b>Launch</b><span>Live at yourapp.${esc(platform.apps_domain)} and announced on the feed.</span></li>
      </ol></section>`;
  const rail = me ? `<nav class="rail" aria-label="Main">
      <a class="me-card card" href="/@${esc(me.username)}" data-link>${avatar(me, 'lg')}<b>${esc(me.display_name)}</b><span class="muted small">@${esc(me.username)}</span>
        <span class="me-stats"><span><b>${mine.apps.length}</b> apps</span><span><b class="on">${mine.apps.filter((a) => a.status === 'running').length}</b> live</span></span></a>
      <a class="rail-link on" href="/" data-link>${ICON.home}Home</a>
      <a class="rail-link" href="/explore" data-link>${ICON.compass}Explore apps</a>
      <a class="rail-link" href="/dashboard" data-link>${ICON.grid}My apps</a>
      <a class="rail-link" href="/connect-ai" data-link>${ICON.bolt}Connect an AI</a>
      <a class="rail-link" href="/settings" data-link>${ICON.gear}Settings</a>
      ${mine.apps.length ? `<h4>Your apps</h4>${mine.apps.slice(0, 6).map((a) => `<a class="rail-app" href="/apps/${esc(a.slug)}" data-link>${iconHtml(a)}<span>${esc(a.name)}</span><i class="dot ${a.status === 'running' ? 'live' : ''}" title="${esc(a.status)}"></i></a>`).join('')}` : ''}
    </nav>` : '';
  view.innerHTML = `${hero}
    <div class="social ${me ? '' : 'guest'}">
      ${rail}
      <section class="stream" aria-label="Feed">
        ${me ? `<form class="card composer" id="composer">
          <div class="composer-top">${avatar(me)}<textarea name="body" placeholder="What are you building, ${esc(me.display_name.split(' ')[0])}?" maxlength="5000" rows="2"></textarea></div>
          <div class="thumbs"></div>
          <div class="row"><label class="btn small ghost" title="Add images">${ICON.photo} Photo<input type="file" name="pick" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden></label>
          ${mine.apps.length ? `<select name="app"><option value="">Attach an app</option>${mine.apps.map((a) => `<option value="${esc(a.slug)}">${esc(a.icon)} ${esc(a.name)}</option>`).join('')}</select>` : ''}
          <span class="spacer"></span><button class="btn primary small">Post</button></div></form>` : ''}
        ${fresh.length ? `<div class="launch-strip" aria-label="New apps">${fresh.slice(0, 10).map((a) => `<a class="launch-tile" href="/apps/${esc(a.slug)}" data-link>${iconHtml(a)}<b>${esc(a.name)}</b><span class="muted small">@${esc(a.owner?.username)}</span></a>`).join('')}<a class="launch-tile more" href="/explore" data-link><span class="app-icon">→</span><b>See all</b><span class="muted small">Explore</span></a></div>` : ''}
        <div class="tabs"><button data-scope="everyone" class="${scope === 'everyone' ? 'on' : ''}">For you</button>${me ? `<button data-scope="following" class="${scope === 'following' ? 'on' : ''}">Following</button>` : ''}</div>
        <div id="posts" class="posts"></div>
      </section>
      <aside class="side">
        <div class="card"><h3>Trending apps</h3>
          ${trending.length ? trending.slice(0, 5).map((a, i) => `<a class="mini-app" href="/apps/${esc(a.slug)}" data-link><span class="rank">${i + 1}</span>${iconHtml(a)}<span><b>${esc(a.name)}</b><br><span class="muted small">★ ${a.star_count} · @${esc(a.owner?.username)}</span></span></a>`).join('') : '<p class="muted small">Nothing shipped yet. Be the first.</p>'}
          <a href="/explore" data-link class="small">Explore all apps</a></div>
        ${suggested.length ? `<div class="card"><h3>Builders to follow</h3>${suggested.map((u) => `<div class="suggest"><a href="/@${esc(u.username)}" data-link>${avatar(u)}</a><a class="who" href="/@${esc(u.username)}" data-link><b>${esc(u.display_name)}</b><span class="muted small">${u.app_count ? `${u.app_count} app${u.app_count === 1 ? '' : 's'}` : '@' + esc(u.username)}</span></a><button class="btn small" data-follow="${esc(u.username)}">Follow</button></div>`).join('')}</div>` : ''}
        <div class="card"><h3>Ship from your AI</h3><p class="small muted">Connect Claude, ChatGPT, Cursor or Claude Code in a minute.</p><a class="btn small" href="/connect-ai" data-link>Set up</a></div>
      </aside>
    </div>`;
  view.querySelectorAll('[data-follow]').forEach((b) => b.onclick = async () => {
    if (!requireLogin()) return;
    const on = !b.classList.contains('on');
    try { await api(`/users/${b.dataset.follow}/follow`, { method: 'POST', body: { on } }); b.classList.toggle('on', on); b.textContent = on ? 'Following' : 'Follow'; } catch (err) { toast(err.message); }
  });
  view.querySelector('#composer textarea')?.addEventListener('input', (e) => { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; });
  const con = $('#console');
  if (con) cleanup = mountConsole(con, platform.apps_domain);
  document.querySelectorAll('[data-scope]').forEach((b) => b.onclick = () => navigate(b.dataset.scope === 'everyone' ? '/' : '/?scope=following'));
  const form = $('#composer');
  let imageIds = [];
  form?.pick?.addEventListener('change', async () => {
    for (const file of [...form.pick.files].slice(0, 4 - imageIds.length)) {
      try {
        const up = await uploadImage(file, 'post_image');
        imageIds.push(up.id);
        form.querySelector('.thumbs').insertAdjacentHTML('beforeend', `<img src="${esc(up.url)}" alt="">`);
      } catch (err) { toast(err.message); }
    }
    form.pick.value = '';
  });
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/posts', { method: 'POST', body: { body: form.body.value, app: form.app?.value || undefined, image_ids: imageIds } });
      form.reset(); imageIds = []; form.querySelector('.thumbs').innerHTML = ''; await postList(`?scope=${scope}`, $('#posts'));
    } catch (err) { toast(err.message); }
  });
  await postList(`?scope=${scope}`, $('#posts'));
}

async function postPage(id) {
  const { post } = await api(`/posts/${id}`);
  view.innerHTML = `<div class="single"><a href="/" data-link class="small">← Back to feed</a><div id="one" class="posts" style="margin-top:14px">${postHtml(post)}</div></div>`;
  const root = $('#one'); bindPosts(root);
  const box = root.querySelector('.comments'); box.hidden = false; await loadComments(id, box);
}

async function explorePage() {
  const params = new URLSearchParams(location.search);
  const sort = params.get('sort') || 'trending', q = params.get('q') || '';
  view.innerHTML = `<h1>Explore</h1><p class="muted">Apps built with AI and shipped on Talos.</p>
    <form class="row" id="search" style="margin:18px 0"><input name="q" value="${esc(q)}" placeholder="Search apps…" style="flex:1;min-width:200px">
      <select name="sort" style="width:auto">${['trending', 'top', 'new'].map((s) => `<option ${s === sort ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <button class="btn">Search</button></form>
    <div id="grid" class="app-grid"></div>`;
  $('#search').onsubmit = (e) => { e.preventDefault(); const f = e.target; navigate(`/explore?q=${encodeURIComponent(f.q.value)}&sort=${f.sort.value}`); };
  const { apps } = await api(`/apps?sort=${sort}&q=${encodeURIComponent(q)}`);
  $('#grid').innerHTML = apps.length ? apps.map(appCard).join('') : '<div class="empty" style="grid-column:1/-1">No apps found.</div>';
}

// ---------- deploy history ----------
const DEP_SOURCE = { ai_ship: 'Shipped by AI', ai_deploy: 'Deployed by AI', ai_upload: 'Uploaded by AI', ai_edit: 'Edited by AI', import: 'Imported from URL', web_upload: 'Uploaded on the web', redeploy: 'Redeployed from the web', api: 'REST API' };
const DEP_STATUS = { superseded: 'previous', live: 'live', failed: 'failed', building: 'building', queued: 'queued' };
const fname = (p) => p.split('/').pop();
const nameList = (paths, max = 3) => paths.slice(0, max).map((p) => `<code>${esc(fname(p))}</code>`).join(', ') + (paths.length > max ? ` and ${paths.length - max} more` : '');
const took = (d) => { if (!d.finished_at) return ''; const s = Math.round((new Date(d.finished_at) - new Date(d.created_at)) / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };

// A one-line description of what a deployment did: the AI's release note if it gave one, otherwise built from the file changes.
function depTitle(d) {
  if (d.message) return esc(d.message);
  const c = d.changes;
  if (d.status === 'failed' && !c) return 'Build failed';
  if (!c) return d.status === 'building' || d.status === 'queued' ? 'Preparing…' : `${esc(d.runtime || 'App')} deploy <span class="muted">(no file details recorded)</span>`;
  if (c.first) return `First deploy · ${c.total} file${c.total === 1 ? '' : 's'}`;
  const parts = [];
  if (c.modified.length) parts.push(`Changed ${nameList(c.modified)}`);
  if (c.added.length) parts.push(`${parts.length ? 'added' : 'Added'} ${nameList(c.added, 2)}`);
  if (c.removed.length) parts.push(`${parts.length ? 'removed' : 'Removed'} ${nameList(c.removed, 2)}`);
  return parts.join(' · ') || (d.source === 'redeploy' ? 'Redeployed the same files' : 'Same files as before (rebuild)');
}

function depRow(d) {
  const c = d.changes;
  const n = c && !c.first ? c.added.length + c.modified.length + c.removed.length : 0;
  const meta = [
    `#${d.id}`,
    DEP_SOURCE[d.source],
    d.runtime,
    n ? `<span class="chg">${c.added.length ? `<i class="add">+${c.added.length}</i>` : ''}${c.modified.length ? `<i class="mod">~${c.modified.length}</i>` : ''}${c.removed.length ? `<i class="del">−${c.removed.length}</i>` : ''}</span>` : '',
    took(d) && `took ${took(d)}`,
    `<span title="${esc(new Date(d.created_at).toLocaleString())}">${ago(d.created_at)} ago</span>`,
  ].filter(Boolean).join(' · ');
  return `<div class="dep dep-item" id="dep-${d.id}">
    <span class="badge ${esc(d.status)}">${esc(DEP_STATUS[d.status] || d.status)}</span>
    <div class="dep-main"><div class="dep-title">${depTitle(d)}</div>
      <div class="muted small">${meta}</div>
      ${d.error ? `<div class="dep-err small">✖ ${esc(d.error)}</div>` : ''}</div>
    <button class="btn small" data-dep="${d.id}">Details</button>
    <div class="dep-more" hidden></div></div>`;
}

function depFiles(c) {
  if (!c) return '';
  if (c.first) return `<p class="small muted">First deploy with ${c.total} files.</p>`;
  const li = (cls, sym, list) => list.map((p) => `<li class="${cls}"><b>${sym}</b> ${esc(p)}</li>`).join('');
  const items = li('add', '+', c.added) + li('mod', '~', c.modified) + li('del', '−', c.removed);
  return items ? `<p class="small muted">Compared with #${c.base} (${c.total} files now):</p><ul class="dep-files">${items}</ul>` : `<p class="small muted">No file changes compared with #${c.base}.</p>`;
}

async function appPage(slug) {
  const { app } = await api(`/apps/${slug}`);
  const owner = me && app.owner?.username === me.username;
  document.title = `${app.name} · Talos`;
  view.innerHTML = `
    <div class="app-hero">${iconHtml(app)}
      <div style="flex:1"><h1>${esc(app.name)}</h1>
        <div class="muted">${esc(app.tagline)}</div>
        <div class="row small" style="margin-top:8px">by <a href="/@${esc(app.owner.username)}" data-link>@${esc(app.owner.username)}</a>
          · <span class="badge ${esc(app.status)}">${esc(app.status)}</span>
          ${app.visibility !== 'public' ? `<span class="badge">${esc(app.visibility)}</span>` : ''}
          ${(app.tags || []).map((t) => `<span class="muted">#${esc(t)}</span>`).join(' ')}</div>
        <div class="row" style="margin-top:16px">
          <a class="btn primary" href="${esc(app.url)}" target="_blank" rel="noopener">Open app ↗</a>
          <button class="btn ${app.starred ? 'on' : ''}" id="star">★ ${app.starred ? 'Starred' : 'Star'} · <span>${app.star_count}</span></button>
          <span class="mono small muted">${esc(app.url.replace('https://', ''))}</span>
        </div></div></div>
    <div class="grid-2"><div>
      ${app.description ? `<div class="card" style="margin-bottom:22px"><div class="post-body">${linkify(app.description)}</div></div>` : ''}
      ${owner ? ownerPanel(app) : ''}
      <h2 style="margin-top:28px">Posts</h2>
      ${me ? `<form class="card composer" id="composer"><textarea name="body" placeholder="Say something about ${esc(app.name)}…"></textarea><div class="row"><span class="spacer"></span><button class="btn primary small">Post</button></div></form>` : ''}
      <div id="posts" style="margin-top:14px"></div>
    </div>
    <aside class="side"><div class="card"><h3>Details</h3><dl class="kv">
      <dt>Runtime</dt><dd>${esc(app.runtime || '—')}</dd>
      <dt>Shipped</dt><dd>${new Date(app.created_at).toLocaleDateString()}</dd>
      <dt>Updated</dt><dd>${ago(app.updated_at)} ago</dd></dl></div></aside></div>`;

  $('#star').onclick = async () => {
    if (!requireLogin()) return;
    try { await api(`/apps/${slug}/star`, { method: 'POST', body: { on: !app.starred } }); appPage(slug); } catch (e) { toast(e.message); }
  };
  const form = $('#composer');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/posts', { method: 'POST', body: { body: form.body.value, app: slug } }); form.reset(); await postList(`?app=${slug}`, $('#posts')); } catch (err) { toast(err.message); }
  });
  if (owner) bindOwner(app);
  await postList(`?app=${slug}`, $('#posts'));
}

function ownerPanel(app) {
  return `<div class="card"><div class="tabs" id="otabs">
      <button class="on" data-t="deploys">Deployments</button><button data-t="upload">Upload</button><button data-t="logs">Logs</button><button data-t="env">Environment</button><button data-t="settings">Settings</button></div>
    <div id="opanel"></div></div>`;
}

function uploadWidget() {
  return `<label class="drop" id="drop"><input type="file" id="zipfile" accept=".zip,.tar.gz,.tgz,.tar" hidden>
      <b>Drop your project .zip here</b><span class="muted small">or click to choose · .zip, .tar.gz · up to 50 MB · replaces the app's files and deploys</span></label>
    <form class="row" id="importf" style="margin-top:12px"><input name="url" placeholder="…or import from a GitHub repo / .zip URL" style="flex:1"><button class="btn small">Import</button></form>
    <pre class="logbox" id="uplog" hidden></pre>`;
}

function bindUpload(slug, done) {
  const log = $('#uplog');
  const report = (d) => { log.hidden = false; log.textContent = `${d.status === 'live' ? '✓ Live' : d.status === 'failed' ? '✖ Failed' : '… ' + d.status}${d.files_received ? ` · ${d.files_received} files` : ''}\n\n${d.log_tail || ''}`; if (d.status === 'live') setTimeout(done, 1500); };
  const send = async (file) => {
    log.hidden = false; log.textContent = `Uploading ${file.name} (${(file.size / 1e6).toFixed(1)} MB) and building… this can take a minute or two.`;
    try {
      const res = await fetch(`/api/apps/${slug}/archive`, { method: 'POST', body: file, credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' } });
      const d = await res.json(); if (!res.ok) throw new Error(d.error);
      report(d);
    } catch (e) { log.textContent = '✖ ' + e.message; }
  };
  const drop = $('#drop');
  $('#zipfile').onchange = (e) => e.target.files[0] && send(e.target.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && send(e.dataTransfer.files[0]); };
  $('#importf').onsubmit = async (e) => {
    e.preventDefault(); log.hidden = false; log.textContent = 'Downloading and building…';
    try { report(await api(`/apps/${slug}/import`, { method: 'POST', body: { url: e.target.url.value } })); } catch (err) { log.textContent = '✖ ' + err.message; }
  };
}

function bindOwner(app) {
  const panel = $('#opanel');
  const show = async (t) => {
    document.querySelectorAll('#otabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'deploys') {
      panel.innerHTML = `<div class="deps">${(app.deployments || []).map(depRow).join('') || '<p class="muted small">No deployments yet.</p>'}</div>`
        + `<div class="row" style="margin-top:14px"><button class="btn small" id="redeploy">Redeploy current files</button><button class="btn small" id="restart">Restart</button></div>`;
      panel.querySelectorAll('[data-dep]').forEach((b) => b.onclick = async () => {
        const box = $(`#dep-${b.dataset.dep} .dep-more`);
        if (!box.hidden) { box.hidden = true; b.textContent = 'Details'; return; }
        const d = await api(`/deployments/${b.dataset.dep}`);
        box.innerHTML = depFiles((app.deployments || []).find((x) => String(x.id) === b.dataset.dep)?.changes) + `<pre class="logbox">${esc(d.log || '(empty log)')}</pre>`;
        box.hidden = false; b.textContent = 'Hide';
        const pre = box.querySelector('pre'); pre.scrollTop = pre.scrollHeight;
      });
      $('#redeploy').onclick = async () => { try { const d = await api(`/apps/${app.slug}/deploy`, { method: 'POST', body: {} }); toast(`Deployment #${d.deployment_id}: ${d.status}`); setTimeout(() => appPage(app.slug), 1500); } catch (e) { toast(e.message); } };
      $('#restart').onclick = async () => { try { await api(`/apps/${app.slug}/restart`, { method: 'POST' }); toast('Restarted'); } catch (e) { toast(e.message); } };
    } else if (t === 'upload') {
      panel.innerHTML = uploadWidget();
      bindUpload(app.slug, () => appPage(app.slug));
    } else if (t === 'logs') {
      panel.innerHTML = '<pre class="logbox">Loading…</pre>';
      const { logs } = await api(`/apps/${app.slug}/logs`);
      panel.querySelector('pre').textContent = logs;
    } else if (t === 'env') {
      panel.innerHTML = `<p class="small muted"><code>PORT</code> and <code>DATABASE_URL</code> are set automatically. Values are hidden once saved.</p>
        ${(app.env_keys || []).map((k) => `<div class="dep"><code>${esc(k)}</code><span class="spacer"></span><button class="btn small danger" data-unset="${esc(k)}">Remove</button></div>`).join('') || '<p class="muted small">No variables yet.</p>'}
        <form class="row" id="envf" style="margin-top:12px"><input name="k" placeholder="NAME" style="flex:1"><input name="v" placeholder="value" style="flex:2"><button class="btn small">Save</button></form>`;
      const save = async (body) => { try { await api(`/apps/${app.slug}/env`, { method: 'PUT', body }); toast('Saved, app restarting'); appPage(app.slug); } catch (e) { toast(e.message); } };
      $('#envf').onsubmit = (e) => { e.preventDefault(); save({ set: { [e.target.k.value]: e.target.v.value } }); };
      panel.querySelectorAll('[data-unset]').forEach((b) => b.onclick = () => save({ unset: [b.dataset.unset] }));
    } else if (t === 'settings') {
      panel.innerHTML = `<form id="setf">
        <div class="row" style="align-items:flex-end">${iconHtml(app)}<label class="btn small">Upload icon<input type="file" id="iconpick" accept="image/png,image/jpeg,image/gif,image/webp" hidden></label>${app.icon_url ? '<button type="button" class="btn small" id="iconclear">Use emoji instead</button>' : ''}</div>
        <div class="row"><div style="width:90px"><label>Emoji icon</label><input name="icon" value="${esc(app.icon)}" maxlength="8"></div><div style="flex:1"><label>Name</label><input name="name" value="${esc(app.name)}"></div></div>
        <label>Tagline</label><input name="tagline" value="${esc(app.tagline)}" maxlength="140">
        <label>Description</label><textarea name="description">${esc(app.description)}</textarea>
        <label>Tags (comma separated)</label><input name="tags" value="${esc((app.tags || []).join(', '))}">
        <label>Visibility</label><select name="visibility">${['public', 'unlisted', 'private'].map((v) => `<option ${v === app.visibility ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <div class="row" style="margin-top:16px"><button class="btn primary small">Save</button><span class="spacer"></span><button type="button" class="btn small danger" id="del">Delete app</button></div></form>`;
      $('#setf').onsubmit = async (e) => {
        e.preventDefault(); const f = e.target;
        try { await api(`/apps/${app.slug}`, { method: 'PATCH', body: { icon: f.icon.value, name: f.name.value, tagline: f.tagline.value, description: f.description.value, visibility: f.visibility.value, tags: f.tags.value.split(',').map((s) => s.trim()).filter(Boolean) } }); toast('Saved'); appPage(app.slug); } catch (err) { toast(err.message); }
      };
      $('#iconpick').onchange = async (e) => {
        try { const up = await uploadImage(e.target.files[0], 'app_icon', app.slug); await api(`/apps/${app.slug}`, { method: 'PATCH', body: { icon_upload_id: up.id } }); toast('Icon updated'); appPage(app.slug); } catch (err) { toast(err.message); }
      };
      if ($('#iconclear')) $('#iconclear').onclick = async () => {
        try { await api(`/uploads/${app.icon_url.split('/').pop()}`, { method: 'DELETE' }); toast('Icon removed'); appPage(app.slug); } catch (err) { toast(err.message); }
      };
      $('#del').onclick = async () => {
        if (prompt(`This deletes the app, its database and its subdomain. Type "${app.slug}" to confirm.`) !== app.slug) return;
        try { await api(`/apps/${app.slug}`, { method: 'DELETE' }); toast('Deleted'); navigate('/dashboard'); } catch (err) { toast(err.message); }
      };
    }
  };
  document.querySelectorAll('#otabs button').forEach((b) => b.onclick = () => show(b.dataset.t));
  show('deploys');
}

async function profilePage(username) {
  const { user, apps } = await api(`/users/${username}`);
  const self = me?.username === username;
  view.innerHTML = `<div class="row" style="gap:20px;margin-bottom:26px">${avatar(user, 'lg')}
      <div style="flex:1"><h1 style="margin:0">${esc(user.display_name)}</h1><div class="muted">@${esc(user.username)}</div>
        ${user.bio ? `<p>${linkify(user.bio)}</p>` : ''}
        <div class="small muted"><b>${user.followers}</b> followers · <b>${user.following}</b> following · <b>${apps.length}</b> apps</div></div>
      ${self ? '<a class="btn" href="/settings" data-link>Edit profile</a>' : me ? `<button class="btn ${user.is_following ? 'on' : 'primary'}" id="follow">${user.is_following ? 'Following' : 'Follow'}</button>` : ''}</div>
    <h2>Apps</h2><div class="app-grid" style="margin-bottom:30px">${apps.length ? apps.map(appCard).join('') : '<div class="empty" style="grid-column:1/-1">No apps shipped yet.</div>'}</div>
    <h2>Posts</h2><div id="posts"></div>`;
  $('#follow')?.addEventListener('click', async () => { try { await api(`/users/${username}/follow`, { method: 'POST', body: { on: !user.is_following } }); profilePage(username); } catch (e) { toast(e.message); } });
  await postList(`?user=${username}`, $('#posts'));
}

function authPage(mode) {
  const next = new URLSearchParams(location.search).get('next');
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const qs = next ? `?next=${encodeURIComponent(next)}` : '';
  view.innerHTML = `<form class="card auth-card" id="auth">
    <h1>${mode === 'login' ? 'Welcome back' : 'Join Talos'}</h1>
    <p class="muted">${mode === 'login' ? 'Sign in to ship and share.' : 'Ship apps your AI builds. Free.'}</p>
    ${mode === 'login' && passkeysSupported() ? `<button type="button" class="btn primary passkey-btn" id="pk">${ICON.faceid}Sign in with ${esc(passkeyLabel())}</button>
      <div class="or"><span>or use your password</span></div>` : ''}
    ${mode === 'signup' ? `<label>Email</label><input name="email" type="email" required autocomplete="email">
      <label>Username</label><input name="username" required pattern="[a-z0-9_]{3,24}" title="3-24 lowercase letters, numbers, underscores" autocomplete="username">
      <label>Display name</label><input name="display_name" autocomplete="name">`
      : `<label>Email or username</label><input name="login" required autocomplete="username">`}
    <label>Password</label><input name="password" type="password" required minlength="8" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}">
    <button class="btn primary">${mode === 'login' ? 'Sign in' : 'Create account'}</button>
    <div class="error" id="err"></div>
    <p class="small muted" style="text-align:center;margin-top:16px">${mode === 'login' ? `New here? <a href="/signup${qs}" data-link>Create an account</a>` : `Have an account? <a href="/login${qs}" data-link>Sign in</a>`}</p></form>`;
  const finish = async (r, viaPasskey) => {
    me = (await api('/me')).user || r.user; renderNav();
    // OAuth / app sign-in flows are server-rendered pages: do a full navigation
    if (/^\/(oauth|connect)/.test(dest)) { location.href = dest; return; }
    navigate(dest);
    if (!viaPasskey) offerPasskey();
  };
  $('#auth').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try { await finish(await api(`/auth/${mode}`, { method: 'POST', body }), false); } catch (err) { $('#err').textContent = err.message; }
  };
  $('#pk')?.addEventListener('click', async () => {
    $('#err').textContent = '';
    try { const r = await signInWithPasskey(); if (r) await finish(r, true); } catch (err) { $('#err').textContent = err.message; }
  });
}

// After a password sign-in on a phone or laptop with Face ID / Touch ID, offer it once per device.
// (The browser only shows the passkey prompt from a tap, so this is a sheet with a button.)
async function offerPasskey() {
  const KEY = 'talos.passkey.offered';
  if (localStorage.getItem(KEY) || !(await platformAuthenticator())) return;
  localStorage.setItem(KEY, '1');
  const label = passkeyLabel();
  const sheet = document.createElement('div');
  sheet.className = 'sheet card';
  sheet.innerHTML = `<div class="sheet-icon">${ICON.faceid}</div><h3>Sign in with ${esc(label)}?</h3>
    <p class="small muted">Next time, skip the password: just look at your phone.</p>
    <div class="row"><button class="btn" data-no>Not now</button><button class="btn primary" data-yes>Turn on ${esc(label)}</button></div>`;
  document.body.append(sheet);
  sheet.querySelector('[data-no]').onclick = () => sheet.remove();
  sheet.querySelector('[data-yes]').onclick = async () => {
    try { if (await registerPasskey()) { sheet.remove(); toast(`${label} sign-in is on`); } } catch (err) { sheet.remove(); toast(err.message); }
  };
}

// Connecting an AI is invitation only. Signed-in users without access see an invite-code box instead of the setup steps.
function inviteGate(prefill = '') {
  return `<div class="card invite-gate"><h2>Invitation only</h2>
    <p class="small">Connecting an AI to Talos is invite-only for now. Have a code? Enter it to unlock MCP and API tokens. You can still use Talos on the web without one.</p>
    ${me ? `<form class="row" id="redeem"><input name="code" placeholder="Invite code" value="${esc(prefill)}" required autocomplete="off" style="flex:1"><button class="btn primary small">Unlock</button></form><div class="error" id="redeem-err"></div>`
      : `<p class="small"><a href="/login?next=/connect-ai" data-link>Sign in</a> or <a href="/signup?next=/connect-ai" data-link>create an account</a> first.</p>`}</div>`;
}
function bindRedeem(after) {
  const f = $('#redeem'); if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/invites/redeem', { method: 'POST', body: { code: f.code.value } }); me = (await api('/me')).user; toast("You're in. Connect your AI below."); after(); }
    catch (err) { $('#redeem-err').textContent = err.message; }
  };
}

async function invitePage(code) {
  if (me?.mcp_access) { toast('You already have access'); return navigate('/connect-ai', true); }
  if (!me) {
    view.innerHTML = `<div class="card auth-card"><h1>You're invited</h1><p class="muted">You've been invited to connect your AI to Talos. Create an account or sign in to accept.</p>
      <div class="row" style="margin-top:16px"><a class="btn primary" href="/signup?next=/invite/${esc(code)}" data-link>Create account</a><a class="btn" href="/login?next=/invite/${esc(code)}" data-link>Sign in</a></div></div>`;
    return;
  }
  view.innerHTML = `<div class="single">${inviteGate(code)}</div>`;
  bindRedeem(() => navigate('/connect-ai'));
}

async function connectPage() {
  const mcp = platform.mcp_url;
  const locked = !me?.mcp_access;
  const clients = {
    'Claude.ai / Desktop': `<ol><li>Open <b>Settings → Connectors → Add custom connector</b>.</li><li>Name it <b>Talos</b> and paste the URL:</li></ol>${copyBox(mcp)}<p>Click <b>Connect</b>, sign in, and allow access. Then ask: <i>"Build a tip calculator and ship it to Talos."</i></p>`,
    'ChatGPT': `<ol><li>In ChatGPT, open <b>Settings → Apps & Connectors → Advanced</b> and turn on <b>Developer mode</b>.</li><li><b>Create</b> a connector, name it Talos, and use this MCP server URL with <b>OAuth</b> authentication:</li></ol>${copyBox(mcp)}<p>Sign in when prompted, then ask ChatGPT to build and ship your app with Talos.</p>`,
    'Claude Code': `<p>Run this in your terminal (opens a browser to sign in):</p>${copyBox(`claude mcp add --transport http talos ${mcp}`)}<p>Or use an API token (below) instead of OAuth:</p>${copyBox(`claude mcp add --transport http talos ${mcp} --header "Authorization: Bearer YOUR_TOKEN"`)}`,
    'Cursor / others': `<p>Add to your MCP config (e.g. <code>~/.cursor/mcp.json</code>):</p>${copyBox(JSON.stringify({ mcpServers: { talos: { url: mcp, headers: { Authorization: 'Bearer YOUR_TOKEN' } } } }, null, 2))}<p>Any MCP client that supports Streamable HTTP works. Use OAuth if it supports it, or an API token.</p>`,
    'REST API': `<p>No MCP? Ship with a single HTTP call:</p>${copyBox(`curl -X POST ${location.origin}/api/ship \\\n  -H "Authorization: Bearer YOUR_TOKEN" -H "Content-Type: application/json" \\\n  -d '{"name":"Hello","slug":"hello-${me?.username || 'you'}","files":[{"path":"index.html","content":"<h1>Hello from Talos</h1>"}]}'`)}`,
  };
  view.innerHTML = `<h1>Connect your AI</h1>
    <p class="muted" style="max-width:62ch">Talos is an MCP server. Once connected, your AI can create apps, upload code, provision databases, read logs and post to your feed for you.</p>
    <div class="grid-2" style="margin-top:20px"><div>
      ${locked ? inviteGate() : ''}
      <div class="card ${locked ? 'locked' : ''}" ${locked ? 'inert' : ''}><div class="client-tabs">${Object.keys(clients).map((k, i) => `<button class="btn small ${i ? '' : 'on'}" data-c="${esc(k)}">${esc(k)}</button>`).join('')}</div><div id="cbody"></div></div>
      <div class="card"><h2>What your AI gets</h2>
        <p class="small">A subdomain like <code>yourapp.${esc(platform.apps_domain)}</code> with HTTPS · a private PostgreSQL database (<code>$DATABASE_URL</code>) · "Sign in with Talos" for your app's users (<code>/__talos/login</code>, user in <code>X-Talos-*</code> headers) · build logs, runtime logs, env vars, SQL access · automatic launch post on the feed.</p>
        <p class="small muted">Supported: static sites, Vite/React builds, Node, Python (FastAPI/Flask), or any Dockerfile.</p></div>
    </div><aside class="side"><div class="card"><h3>API tokens</h3><div id="tokens">${!me ? '<p class="small muted"><a href="/login?next=/connect-ai" data-link>Sign in</a> to create tokens.</p>' : locked ? '<p class="small muted">Available once you have an invite.</p>' : ''}</div></div></aside></div>`;
  const show = (k) => { $('#cbody').innerHTML = clients[k]; document.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === k)); bindCopy(); };
  document.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => show(b.dataset.c));
  show(Object.keys(clients)[0]);
  bindRedeem(() => connectPage());
  if (me && !locked) await renderTokens();
}

async function adminPage() {
  if (!requireLogin()) return;
  if (!me.is_admin) { view.innerHTML = '<div class="empty">Admins only.</div>'; return; }
  const [{ invites }, { users }] = await Promise.all([api('/admin/invites'), api('/admin/users')]);
  const link = (c) => `${location.origin}/invite/${c}`;
  const state = (i) => i.revoked_at ? 'revoked' : (i.expires_at && new Date(i.expires_at) < new Date()) ? 'expired' : i.uses >= i.max_uses ? 'used up' : 'active';
  view.innerHTML = `<h1>Admin</h1><p class="muted" style="max-width:62ch">Connecting an AI (MCP, API tokens) is invitation only. Send someone an invite link, or grant access by username.</p>
    <div class="grid-2" style="margin-top:20px"><div>
      <div class="card"><h2>New invite</h2>
        <form id="newinv" class="row" style="flex-wrap:wrap">
          <input name="note" placeholder="Who is it for? (optional)" style="flex:2;min-width:180px">
          <label class="small muted">Uses <input name="max_uses" type="number" min="1" max="1000" value="1" style="width:70px"></label>
          <label class="small muted">Expires in <input name="expires_days" type="number" min="0" value="14" style="width:70px"> days</label>
          <button class="btn primary small">Create</button></form><div id="newinvval"></div></div>
      <div class="card"><h2>Invites</h2>${invites.map((i) => `<div class="dep"><span><span class="mono">${esc(i.code)}</span> · <span class="badge">${state(i)}</span>${i.note ? ` · ${esc(i.note)}` : ''}<br>
          <span class="muted small">${i.uses}/${i.max_uses} used${i.redeemed_by.length ? ` by ${i.redeemed_by.map((u) => '@' + esc(u)).join(', ')}` : ''} · created ${ago(i.created_at)} ago${i.expires_at ? ` · expires ${new Date(i.expires_at).toLocaleDateString()}` : ''}</span></span>
          <span class="spacer"></span>${state(i) === 'active' ? `<button class="btn small" data-copy="${esc(link(i.code))}">Copy link</button><button class="btn small danger" data-revinv="${i.id}">Revoke</button>` : ''}</div>`).join('') || '<p class="small muted">No invites yet.</p>'}</div>
    </div><aside class="side"><div class="card"><h3>Users</h3>
      <form id="grant" class="row" style="margin-bottom:12px"><input name="username" placeholder="username" style="flex:1"><button class="btn small">Grant</button></form>
      ${users.map((u) => `<div class="suggest">${avatar(u)}<a class="who" href="/@${esc(u.username)}" data-link><b>${esc(u.display_name)}</b><span class="muted small">@${esc(u.username)}${u.is_admin ? ' · admin' : ''}</span></a>
        ${u.is_admin ? '' : `<button class="btn small ${u.mcp_access ? 'on' : ''}" data-access="${esc(u.username)}" data-on="${u.mcp_access ? 1 : 0}">${u.mcp_access ? 'Has access' : 'Grant'}</button>`}</div>`).join('')}
    </div></aside></div>`;
  bindCopy();
  $('#newinv').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { invite } = await api('/admin/invites', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      await adminPage();
      $('#newinvval').innerHTML = `<p class="small" style="margin-top:12px">Send this link (code <b class="mono">${esc(invite.code)}</b>):</p>${copyBox(link(invite.code))}`;
      bindCopy();
    } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-revinv]').forEach((b) => b.onclick = async () => {
    if (!confirm('Revoke this invite? People who already used it keep access.')) return;
    await api(`/admin/invites/${b.dataset.revinv}`, { method: 'DELETE' }); adminPage();
  });
  const setAccess = async (username, on) => {
    if (!on && !confirm(`Revoke @${username}'s access? Their connected AIs and API tokens stop working right away.`)) return;
    try { await api(`/admin/users/${encodeURIComponent(username)}/access`, { method: 'POST', body: { on } }); toast(on ? 'Access granted' : 'Access revoked'); adminPage(); } catch (err) { toast(err.message); }
  };
  document.querySelectorAll('[data-access]').forEach((b) => b.onclick = () => setAccess(b.dataset.access, b.dataset.on !== '1'));
  $('#grant').onsubmit = (e) => { e.preventDefault(); const u = e.target.username.value.trim().replace(/^@/, '').toLowerCase(); if (u) setAccess(u, true); };
}

const copyBox = (text) => `<div class="copy"><pre>${esc(text)}</pre><button class="btn small" data-copy="${esc(text)}">Copy</button></div>`;
function bindCopy() {
  document.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => { navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); });
}

async function renderTokens() {
  const { tokens } = await api('/tokens');
  $('#tokens').innerHTML = `${tokens.map((t) => `<div class="dep"><span>${esc(t.name || t.kind)}<br><span class="muted small">${t.kind === 'api' ? 'API token' : 'OAuth'} · used ${t.last_used_at ? ago(t.last_used_at) + ' ago' : 'never'}</span></span><span class="spacer"></span><button class="btn small danger" data-revoke="${t.id}">Revoke</button></div>`).join('') || '<p class="small muted">No tokens.</p>'}
    <form class="row" id="newtok" style="margin-top:12px"><input name="name" placeholder="Token name" style="flex:1"><button class="btn small">Create</button></form><div id="newtokval"></div>`;
  $('#newtok').onsubmit = async (e) => {
    e.preventDefault();
    const { token } = await api('/tokens', { method: 'POST', body: { name: e.target.name.value || 'API token' } });
    await renderTokens();
    $('#newtokval').innerHTML = `<p class="small" style="margin-top:12px">Copy it now. It won't be shown again.</p>${copyBox(token)}`;
    bindCopy();
  };
  document.querySelectorAll('[data-revoke]').forEach((b) => b.onclick = async () => { await api(`/tokens/${b.dataset.revoke}`, { method: 'DELETE' }); renderTokens(); });
}

async function dashboardPage() {
  if (!requireLogin()) return;
  const { apps } = await api('/my/apps');
  setTimeout(() => {
    const f = $('#newf'); if (!f) return;
    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const body = Object.fromEntries(new FormData(f)); if (!body.slug) delete body.slug;
        const { app } = await api('/apps', { method: 'POST', body });
        f.hidden = true;
        $('#newupload').innerHTML = `<p>Created <b>${esc(app.name)}</b> at <span class="mono">${esc(app.url.replace('https://', ''))}</span>. Now add the code:</p>` + uploadWidget();
        bindUpload(app.slug, () => navigate(`/apps/${app.slug}`));
      } catch (err) { $('#newerr').textContent = ' ' + err.message; }
    };
  });
  view.innerHTML = `<div class="row"><h1 style="margin:0">My apps</h1><span class="spacer"></span><a class="btn primary" href="/connect-ai" data-link>Ship a new app</a></div>
    <p class="muted">Ask your AI to build something and ship it to Talos. It shows up here. Or upload a project yourself:</p>
    <details class="card" id="newapp" style="margin-top:14px"><summary style="cursor:pointer"><b>New app from a .zip or GitHub repo</b></summary>
      <form id="newf"><div class="row"><div style="width:80px"><label>Icon</label><input name="icon" value="✦" maxlength="8"></div>
        <div style="flex:2"><label>Name</label><input name="name" required></div>
        <div style="flex:2"><label>Subdomain</label><input name="slug" placeholder="auto" pattern="[a-z][a-z0-9-]{1,30}[a-z0-9]"></div>
        <div style="flex:1"><label>Visibility</label><select name="visibility"><option>public</option><option>unlisted</option><option>private</option></select></div></div>
        <button class="btn primary small" style="margin-top:14px">Create app</button><span class="error" id="newerr"></span></form>
      <div id="newupload"></div></details>
    <div class="app-grid" style="margin-top:20px">${apps.length ? apps.map((a) => appCard(a).replace('<div class="meta">', `<div class="meta"><span class="badge ${esc(a.status)}">${esc(a.status)}</span>`)).join('') : `<div class="empty" style="grid-column:1/-1">No apps yet.<br><br>Try telling Claude or ChatGPT:<br><i>"Build me a shared grocery list app with a database and ship it to Talos."</i></div>`}</div>`;
}

function settingsPage() {
  if (!requireLogin()) return;
  view.innerHTML = `<form class="card auth-card" id="prof"><h1>Profile</h1>
    <label>Display name</label><input name="display_name" value="${esc(me.display_name)}" maxlength="60">
    <label>Bio</label><textarea name="bio" maxlength="500">${esc(me.bio)}</textarea>
    <label>Profile picture</label>
    <div class="row">${avatar(me, 'lg')}<label class="btn small">Upload your own<input type="file" id="avpick" accept="image/png,image/jpeg,image/gif,image/webp" hidden></label></div>
    <p class="muted small" style="margin:14px 0 8px">Or pick a bot</p>
    <div class="bot-grid" id="bots"></div>
    <button class="btn primary">Save</button>
    <div id="pks"></div>
    <button type="button" class="btn" id="logout" style="width:100%;justify-content:center;margin-top:10px">Sign out</button></form>`;
  $('#prof').onsubmit = async (e) => {
    e.preventDefault();
    try { me = { ...me, ...(await api('/me', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) })).user }; renderNav(); toast('Saved'); } catch (err) { toast(err.message); }
  };
  fetch('/avatars/index.json').then((r) => r.json()).then((bots) => {
    const grid = $('#bots'); if (!grid) return;
    grid.innerHTML = bots.map((b) => `<button type="button" class="bot ${me.avatar_url?.endsWith(`/avatars/${b.id}.svg`) ? 'on' : ''}" data-bot="${esc(b.id)}" title="${esc(b.label)}" aria-label="${esc(b.label)}"><img src="/avatars/${esc(b.id)}.svg" alt="" loading="lazy"></button>`).join('');
    grid.onclick = async (e) => {
      const btn = e.target.closest('[data-bot]'); if (!btn) return;
      try { me = { ...me, ...(await api('/me', { method: 'PATCH', body: { avatar_preset: btn.dataset.bot } })).user }; renderNav(); settingsPage(); toast(`You're now: ${btn.title}`); } catch (err) { toast(err.message); }
    };
  });
  $('#avpick').onchange = async (e) => {
    try {
      const up = await uploadImage(e.target.files[0], 'avatar');
      me = { ...me, ...(await api('/me', { method: 'PATCH', body: { avatar_upload_id: up.id } })).user }; renderNav(); settingsPage(); toast('Photo updated');
    } catch (err) { toast(err.message); }
  };
  renderPasskeys();
  $('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); me = null; renderNav(); navigate('/'); };
}

// Settings: the passkeys (Face ID etc.) that can sign in to this account.
async function renderPasskeys() {
  const box = $('#pks'); if (!box || !passkeysSupported()) return;
  const { passkeys } = await api('/auth/passkeys');
  const label = passkeyLabel();
  box.innerHTML = `<h3 style="margin:24px 0 8px">Sign-in with ${esc(label)}</h3>
    ${passkeys.length ? passkeys.map((k) => `<div class="pk-row">${ICON.faceid}<span><b>${esc(k.name || 'Passkey')}</b><span class="muted small"> · added ${ago(k.created_at)}${k.last_used_at ? ` · used ${ago(k.last_used_at)}` : ''}</span></span><button type="button" class="btn small" data-rm="${esc(k.id)}">Remove</button></div>`).join('')
      : `<p class="small muted">Sign in without your password, using ${esc(label)}.</p>`}
    <button type="button" class="btn" id="pkadd" style="width:100%;justify-content:center;margin-top:8px">${ICON.faceid}Turn on ${esc(label)} on this device</button>`;
  $('#pkadd').onclick = async () => { try { if (await registerPasskey()) { toast(`${label} sign-in is on`); renderPasskeys(); } } catch (err) { toast(err.message); } };
  box.onclick = async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    if (!confirm('Remove this passkey? That device will need your password to sign in.')) return;
    try { await api(`/auth/passkeys/${encodeURIComponent(b.dataset.rm)}`, { method: 'DELETE' }); renderPasskeys(); } catch (err) { toast(err.message); }
  };
}

// ---------- boot ----------
mountField($('#field'));
// Holographic sheen: panels catch light where the pointer is.
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return; // touches would restyle cards on every scroll frame
  const el = e.target.closest?.('.card, .app-card, .steps li, .console');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`);
  if (el.classList.contains('console') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`); el.style.setProperty('--ry', `${(x * 8).toFixed(2)}deg`);
  }
}, { passive: true });
document.addEventListener('pointerout', (e) => { if (e.target.classList?.contains('console') && !e.relatedTarget?.closest?.('.console')) { e.target.style.setProperty('--rx', '0deg'); e.target.style.setProperty('--ry', '0deg'); } });
const boot = await api('/me');
me = boot.user; platform = boot.platform;
renderNav();
render();
