// Passkeys in the browser (Face ID on iPhone, Touch ID on Mac, Windows Hello, security keys).
// Talks to /api/auth/passkey/*; no library, just the WebAuthn JSON <-> binary plumbing.

const b64u = {
  toBuf: (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer; },
  from: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
};

async function post(path, body) {
  const res = await fetch('/api/auth/passkey' + path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const passkeysSupported = () => !!window.PublicKeyCredential && !!navigator.credentials?.create;

// Does this device have a built-in authenticator (Face ID / Touch ID / Hello)?
export async function platformAuthenticator() {
  try { return passkeysSupported() && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

// What to call it on this device.
export function passkeyLabel() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|TalosApp/.test(ua)) return 'Face ID';
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'Face ID'; // iPadOS desktop UA
  if (/Macintosh/.test(ua)) return 'Touch ID';
  if (/Windows/.test(ua)) return 'Windows Hello';
  return 'a passkey';
}

// A cancelled prompt is not an error worth showing.
const cancelled = (e) => e?.name === 'NotAllowedError' || e?.name === 'AbortError';

export async function registerPasskey() {
  const o = await post('/register/options');
  const publicKey = {
    ...o,
    challenge: b64u.toBuf(o.challenge),
    user: { ...o.user, id: b64u.toBuf(o.user.id) },
    excludeCredentials: (o.excludeCredentials || []).map((c) => ({ ...c, id: b64u.toBuf(c.id) })),
  };
  let cred;
  try { cred = await navigator.credentials.create({ publicKey }); } catch (e) {
    if (e?.name === 'InvalidStateError') throw new Error('Face ID sign-in is already on for this device.');
    if (cancelled(e)) return false;
    throw e;
  }
  const r = cred.response;
  await post('/register/verify', { response: {
    id: cred.id, rawId: b64u.from(cred.rawId), type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: cred.getClientExtensionResults?.() || {},
    response: {
      clientDataJSON: b64u.from(r.clientDataJSON), attestationObject: b64u.from(r.attestationObject),
      transports: r.getTransports?.() || [],
    },
  } });
  return true;
}

// Returns {user} when signed in, or null if the person cancelled.
export async function signInWithPasskey() {
  const o = await post('/login/options');
  const publicKey = { ...o, challenge: b64u.toBuf(o.challenge), allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: b64u.toBuf(c.id) })) };
  let cred;
  try { cred = await navigator.credentials.get({ publicKey }); } catch (e) { if (cancelled(e)) return null; throw e; }
  const r = cred.response;
  return post('/login/verify', { response: {
    id: cred.id, rawId: b64u.from(cred.rawId), type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: cred.getClientExtensionResults?.() || {},
    response: {
      clientDataJSON: b64u.from(r.clientDataJSON), authenticatorData: b64u.from(r.authenticatorData),
      signature: b64u.from(r.signature), userHandle: r.userHandle ? b64u.from(r.userHandle) : undefined,
    },
  } });
}
