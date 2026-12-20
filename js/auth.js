// Authentification Spotify — Authorization Code + PKCE (aucun secret, aucun serveur).
const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SCOPES = [
  'user-library-read',          // lire les albums sauvegardés
  'user-read-playback-state',   // lister les appareils Spotify Connect
  'user-modify-playback-state', // lancer la lecture sur un appareil
];
const K = {
  client: 'crate_client_id',
  verifier: 'crate_pkce_verifier',
  state: 'crate_pkce_state',
  tokens: 'crate_tokens',
};

export class AuthError extends Error {}

export const getClientId = () => localStorage.getItem(K.client) || '';
// Un Client ID = 32 caractères hexadécimaux minuscules. On retire espaces, caractères invisibles
// et majuscules ajoutées par le clavier iOS.
export const cleanClientId = (v) => (v || '').toLowerCase().replace(/[^0-9a-f]/g, '');
export const isValidClientId = (v) => /^[0-9a-f]{32}$/.test(v || '');
export const setClientId = (v) => { const c = cleanClientId(v); localStorage.setItem(K.client, c); return c; };

// L'URI de redirection = l'adresse de l'app elle-même (à déclarer à l'identique dans le dashboard Spotify).
export function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function randomString(len) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return b64url(a).slice(0, len);
}

export function loadTokens() {
  try { return JSON.parse(localStorage.getItem(K.tokens)); } catch { return null; }
}
function saveTokens(j, newGrant) {
  const old = loadTokens() || {};
  localStorage.setItem(K.tokens, JSON.stringify({
    access_token: j.access_token,
    // PKCE : le refresh token est à usage unique, on garde toujours le dernier reçu.
    refresh_token: j.refresh_token || old.refresh_token,
    expires_at: Date.now() + (j.expires_in - 60) * 1000,
    granted_at: newGrant ? Date.now() : (old.granted_at || Date.now()),
  }));
}
export const isLoggedIn = () => !!loadTokens()?.refresh_token;
export function logout() { localStorage.removeItem(K.tokens); }
export function expireAccessToken() {
  const t = loadTokens();
  if (t) { t.expires_at = 0; localStorage.setItem(K.tokens, JSON.stringify(t)); }
}
// Spotify fait expirer les refresh tokens 6 mois après l'autorisation.
export function daysBeforeReauth() {
  const t = loadTokens();
  if (!t?.granted_at) return null;
  return Math.round((t.granted_at + 182 * 864e5 - Date.now()) / 864e5);
}

export async function login() {
  if (!getClientId()) throw new Error('Renseigne d’abord ton Client ID Spotify (Réglages).');
  if (!isValidClientId(getClientId())) throw new Error(`Client ID invalide : ${getClientId().length} caractères au lieu de 32. Recopie-le depuis le dashboard Spotify.`);
  const verifier = randomString(64);
  const state = randomString(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  // localStorage (et non sessionStorage) : survit au passage par la page Spotify dans une PWA iOS.
  localStorage.setItem(K.verifier, verifier);
  localStorage.setItem(K.state, state);
  const p = new URLSearchParams({
    client_id: getClientId(),
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: SCOPES.join(' '),
  });
  location.assign(`${AUTH_URL}?${p}`);
}

const cleanUrl = () => history.replaceState(null, '', redirectUri());

// À appeler au démarrage : échange le ?code= contre des tokens si on revient de Spotify.
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (q.has('error')) { cleanUrl(); throw new Error(`Connexion refusée par Spotify (${q.get('error')})`); }
  if (!q.has('code')) return false;
  if (q.get('state') !== localStorage.getItem(K.state)) { cleanUrl(); throw new Error('Réponse Spotify invalide (state). Réessaie.'); }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: q.get('code'),
    redirect_uri: redirectUri(),
    client_id: getClientId(),
    code_verifier: localStorage.getItem(K.verifier) || '',
  });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json().catch(() => ({}));
  localStorage.removeItem(K.verifier);
  localStorage.removeItem(K.state);
  cleanUrl();
  if (!r.ok) throw new Error(`Échec de connexion : ${j.error_description || j.error || r.status}`);
  saveTokens(j, true);
  return true;
}

let refreshing = null;
export async function getAccessToken() {
  const t = loadTokens();
  if (!t?.refresh_token) throw new AuthError('Non connecté à Spotify');
  if (Date.now() < t.expires_at) return t.access_token;
  // Un seul refresh à la fois (rotation des refresh tokens).
  refreshing ||= refresh(t).finally(() => { refreshing = null; });
  return refreshing;
}

async function refresh(t) {
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: getClientId() });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === 'invalid_grant') { logout(); throw new AuthError('Session Spotify expirée : reconnecte-toi.'); }
    throw new Error(`Rafraîchissement du token impossible (${j.error || r.status})`);
  }
  saveTokens(j, false);
  return j.access_token;
}
