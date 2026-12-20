// Stockage local (IndexedDB) — les tags restent sur l'appareil, séparés des données Spotify.
const DB_NAME = 'crate';
const DB_VERSION = 1;
const STORES = { albums: 'id', tags: 'id', categories: 'id', albumTags: 'albumId' };

let dbp;
function open() {
  return (dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath });
      }
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

async function tx(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((v) => { result = v; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const getAll = (store) => tx(store, 'readonly', (s) => req(s.getAll()));
export const put = (store, v) => tx(store, 'readwrite', (s) => { s.put(v); });
export const putMany = (store, vs) => tx(store, 'readwrite', (s) => { vs.forEach((v) => s.put(v)); });
export const del = (store, key) => tx(store, 'readwrite', (s) => { s.delete(key); });
export const clear = (store) => tx(store, 'readwrite', (s) => { s.clear(); });
export const replaceAll = (store, vs) => tx(store, 'readwrite', (s) => { s.clear(); vs.forEach((v) => s.put(v)); });
export const getMeta = (k) => tx('meta', 'readonly', (s) => req(s.get(k)));
export const setMeta = (k, v) => tx('meta', 'readwrite', (s) => { s.put(v, k); });

// Demande au navigateur de ne pas purger les données (important sur iOS).
export async function requestPersistence() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}
