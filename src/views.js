// Tiny server-rendered pages for OAuth consent and in-app sign-in (no SPA needed there).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const page = (title, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Talos</title><link rel="stylesheet" href="/styles.css"></head>
<body class="plain"><main class="narrow">${body}</main></body></html>`;
