// Accès à l'API Web Spotify (tier Personal) + Last.fm (optionnel, pour les suggestions).
import { getAccessToken, expireAccessToken } from './auth.js';

const BASE = 'https://api.spotify.com/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(path, { method = 'GET', body } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getAccessToken();
    const r = await fetch(path.startsWith('http') ? path : BASE + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 429) { // quota : on attend ce que Spotify demande
      await sleep(Math.min(+(r.headers.get('Retry-After') || 2), 30) * 1000);
      continue;
    }
    if (r.status === 401 && attempt === 0) { expireAccessToken(); continue; }
    if (r.status === 204 || r.status === 202) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error(j?.error?.message || `Erreur Spotify ${r.status}`);
      e.status = r.status; e.reason = j?.error?.reason;
      throw e;
    }
    return j;
  }
  throw new Error('Spotify limite les requêtes, réessaie dans quelques minutes.');
}

function normalizeAlbum(a, addedAt) {
  return {
    id: a.id,
    name: a.name,
    uri: a.uri,
    url: a.external_urls?.spotify || `https://open.spotify.com/album/${a.id}`,
    artists: (a.artists || []).map((x) => ({ id: x.id, name: x.name })),
    image: (a.images?.[1] || a.images?.[0])?.url || null,
    imageLarge: a.images?.[0]?.url || null,
    release_date: a.release_date || '',
    year: parseInt(a.release_date, 10) || null,
    total_tracks: a.total_tracks || null,
    album_type: a.album_type || 'album',
    label: a.label || null,
    genres: a.genres || [],
    added_at: addedAt || null,
  };
}

// Tous les albums sauvegardés (« Ta bibliothèque » > Albums), par pages de 50.
export async function fetchSavedAlbums(onProgress) {
  const out = [];
  let url = '/me/albums?limit=50';
  while (url) {
    const j = await api(url);
    for (const it of j.items || []) if (it?.album) out.push(normalizeAlbum(it.album, it.added_at));
    onProgress?.(out.length, j.total);
    url = j.next;
  }
  return out;
}

// Genres des artistes (GET /artists par lots de 50). Si l'endpoint est indisponible, on continue sans.
export async function fetchArtistGenres(ids, onProgress) {
  const map = {};
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const j = await api(`/artists?ids=${ids.slice(i, i + 50).join(',')}`);
      for (const ar of j.artists || []) if (ar) map[ar.id] = ar.genres || [];
    } catch (e) {
      console.warn('Genres artistes indisponibles :', e.message);
      return map;
    }
    onProgress?.(Math.min(i + 50, ids.length), ids.length);
  }
  return map;
}

export const getDevices = async () => (await api('/me/player/devices'))?.devices || [];

// Lecture via Spotify Connect (Premium). Si aucun appareil actif, on prend le premier disponible.
export async function playOnDevice(contextUri) {
  try {
    await api('/me/player/play', { method: 'PUT', body: { context_uri: contextUri } });
    return 'ok';
  } catch (e) {
    if (e.status !== 404) throw e;
    const devices = await getDevices();
    if (!devices.length) return 'no-device';
    const d = devices.find((x) => x.type === 'Smartphone') || devices[0];
    await api(`/me/player/play?device_id=${encodeURIComponent(d.id)}`, { method: 'PUT', body: { context_uri: contextUri } });
    return 'ok';
  }
}

// --- Last.fm (facultatif) : tags communautaires d'un album -----------------------------
const JUNK = new Set(['albums i own', 'seen live', 'favorite albums', 'favourite albums', 'my albums', 'favorites', 'favourites', 'albums', 'album', 'vinyl', 'cd', 'owned', 'to listen']);

export async function fetchLastfmTags(apiKey, artist, album) {
  if (!apiKey) return [];
  const p = new URLSearchParams({ method: 'album.gettoptags', artist, album, api_key: apiKey, format: 'json', autocorrect: '1' });
  try {
    const r = await fetch(`https://ws.audioscrobbler.com/2.0/?${p}`);
    const j = await r.json();
    const tags = j?.toptags?.tag || [];
    const a = artist.toLowerCase();
    return tags
      .filter((t) => (+t.count || 0) >= 10)
      .map((t) => t.name.toLowerCase().trim())
      .filter((n) => n && n.length <= 30 && !JUNK.has(n) && n !== a && !/^\d+ ?(\/|of) ?\d+$/.test(n))
      .slice(0, 6);
  } catch {
    return [];
  }
}
