// Moteur de suggestions de tags : combine plusieurs signaux, chacun pondéré.
export const norm = (s) => (s || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const pretty = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * @param album  album normalisé
 * @param S      état : { albums, tags, tagById, albumTags: Map<albumId, Set<tagId>> }
 * @param lastfm tags Last.fm (optionnel)
 * @returns [{ name, tagId?, score, sources: string[] }]
 */
export function suggestTags(album, S, lastfm = []) {
  const assigned = S.albumTags.get(album.id) || new Set();
  const byName = new Map(S.tags.map((t) => [norm(t.name), t]));
  const cands = new Map();

  const add = (name, score, source) => {
    const k = norm(name);
    if (!k) return;
    const t = byName.get(k);
    if (t && assigned.has(t.id)) return;
    const c = cands.get(k) || { name: t ? t.name : pretty(name), tagId: t?.id, score: 0, sources: new Set() };
    c.score += score;
    c.sources.add(source);
    cands.set(k, c);
  };

  // 1. Tags déjà posés sur d'autres albums du même artiste (signal le plus fort : tes propres choix).
  const artistIds = new Set(album.artists.map((a) => a.id));
  for (const other of S.albums) {
    if (other.id === album.id || !other.artists.some((a) => artistIds.has(a.id))) continue;
    for (const tid of S.albumTags.get(other.id) || []) {
      const t = S.tagById.get(tid);
      if (t) add(t.name, 3, 'même artiste');
    }
  }

  // 2. Tags souvent associés à ceux déjà posés sur cet album (co-occurrence).
  if (assigned.size) {
    const co = new Map();
    for (const set of S.albumTags.values()) {
      if (![...assigned].some((id) => set.has(id))) continue;
      for (const id of set) if (!assigned.has(id)) co.set(id, (co.get(id) || 0) + 1);
    }
    for (const [id, n] of co) {
      const t = S.tagById.get(id);
      if (t && n >= 2) add(t.name, Math.min(n, 4) * 0.6, 'souvent associé');
    }
  }

  // 3. Genres Spotify des artistes.
  for (const g of album.genres || []) add(g, 2, 'genre Spotify');

  // 4. Tags communautaires Last.fm.
  lastfm.forEach((t, i) => add(t, Math.max(2 - i * 0.25, 0.8), 'Last.fm'));

  // 5. Décennie et type.
  if (album.year) add(`${Math.floor(album.year / 10) * 10}s`, 1, 'décennie');
  if (album.album_type === 'compilation') add('Compilation', 1, 'type');
  if (album.album_type === 'single') add('EP / Single', 0.8, 'type');

  // Bonus si le tag existe déjà dans ta bibliothèque (évite la prolifération).
  for (const c of cands.values()) if (c.tagId) c.score += 1;

  return [...cands.values()]
    .map((c) => ({ ...c, sources: [...c.sources] }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}
