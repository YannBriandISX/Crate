import * as auth from './auth.js';
import * as sp from './api.js';
import * as db from './db.js';
import { suggestTags, norm } from './suggest.js';
import { demoAlbums, DEMO_TAGS } from './demo.js';

const COLORS = ['#ff7a45', '#ffc53d', '#73d13d', '#36cfc9', '#4096ff', '#9254de', '#f759ab', '#bfbfbf', '#13c2c2', '#ff4d4f'];

// ---------------------------------------------------------------------------------- état
const S = {
  albums: [], tags: [], categories: [],
  albumTags: new Map(),          // albumId -> Set(tagId)
  tagById: new Map(), albumById: new Map(), catById: new Map(),
  tab: 'library',
  filter: { tags: new Set(), mode: 'and', untagged: false, q: '', sort: 'added' },
  selection: null,               // Set(albumId) en mode sélection
  tagsEdit: false,
  triage: { queue: [], idx: 0 },
  lastfmKey: localStorage.getItem('crate_lastfm_key') || '',
  lastfmCache: new Map(),
  lastSync: null, demo: false, busy: '',
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const artistNames = (a) => a.artists.map((x) => x.name).join(', ');

function reindex() {
  S.tagById = new Map(S.tags.map((t) => [t.id, t]));
  S.albumById = new Map(S.albums.map((a) => [a.id, a]));
  S.catById = new Map(S.categories.map((c) => [c.id, c]));
}

let toastTimer;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------------------------------------------------------------------------------- persistance
async function loadAll() {
  const [albums, tags, cats, at] = await Promise.all([db.getAll('albums'), db.getAll('tags'), db.getAll('categories'), db.getAll('albumTags')]);
  S.albums = albums; S.tags = tags; S.categories = cats;
  S.albumTags = new Map(at.map((r) => [r.albumId, new Set(r.tagIds)]));
  S.lastSync = await db.getMeta('lastSync');
  S.demo = !!(await db.getMeta('demo'));
  reindex();
}

async function saveAlbumTags(albumId) {
  const set = S.albumTags.get(albumId);
  if (!set || !set.size) { S.albumTags.delete(albumId); await db.del('albumTags', albumId); }
  else await db.put('albumTags', { albumId, tagIds: [...set] });
}

const sortedCats = () => [...S.categories].sort((a, b) => a.order - b.order);
const tagsOfCat = (catId) => S.tags.filter((t) => (t.categoryId || null) === catId).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
const allTagsOrdered = () => [...sortedCats().flatMap((c) => tagsOfCat(c.id)), ...tagsOfCat(null)];
const tagCount = (id) => { let n = 0; for (const s of S.albumTags.values()) if (s.has(id)) n++; return n; };

async function createTag(name, categoryId = null) {
  name = name.trim();
  if (!name) return null;
  const existing = S.tags.find((t) => norm(t.name) === norm(name));
  if (existing) return existing;
  const t = { id: uid(), name, color: COLORS[S.tags.length % COLORS.length], categoryId, order: tagsOfCat(categoryId).length };
  S.tags.push(t);
  reindex();
  await db.put('tags', t);
  return t;
}

async function toggleTag(albumId, tagId, force) {
  const set = S.albumTags.get(albumId) || new Set();
  const on = force ?? !set.has(tagId);
  on ? set.add(tagId) : set.delete(tagId);
  S.albumTags.set(albumId, set);
  await saveAlbumTags(albumId);
}

async function deleteTag(id) {
  for (const [albumId, set] of S.albumTags) if (set.delete(id)) await saveAlbumTags(albumId);
  S.tags = S.tags.filter((t) => t.id !== id);
  S.filter.tags.delete(id);
  reindex();
  await db.del('tags', id);
}

async function mergeTag(fromId, intoId) {
  for (const [albumId, set] of S.albumTags) {
    if (set.has(fromId)) { set.delete(fromId); set.add(intoId); await saveAlbumTags(albumId); }
  }
  await deleteTag(fromId);
}

// ---------------------------------------------------------------------------------- filtres
function filteredAlbums() {
  const f = S.filter;
  const words = norm(f.q).split(' ').filter(Boolean);
  const list = S.albums.filter((a) => {
    const set = S.albumTags.get(a.id);
    if (f.untagged && set?.size) return false;
    if (f.tags.size) {
      const ids = [...f.tags];
      const ok = f.mode === 'and' ? ids.every((id) => set?.has(id)) : ids.some((id) => set?.has(id));
      if (!ok) return false;
    }
    if (words.length) {
      const tagNames = [...(set || [])].map((id) => S.tagById.get(id)?.name || '').join(' ');
      const hay = norm(`${a.name} ${artistNames(a)} ${a.year || ''} ${tagNames}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const cmp = {
    added: (a, b) => (b.added_at || '').localeCompare(a.added_at || ''),
    artist: (a, b) => artistNames(a).localeCompare(artistNames(b)) || (a.year || 0) - (b.year || 0),
    name: (a, b) => a.name.localeCompare(b.name),
    year: (a, b) => (b.year || 0) - (a.year || 0),
    yearAsc: (a, b) => (a.year || 0) - (b.year || 0),
  }[f.sort];
  return list.sort(cmp);
}

// ---------------------------------------------------------------------------------- rendu
function setTop(title, actionsHtml = '') {
  $('#title').textContent = title;
  $('#top-actions').innerHTML = actionsHtml;
}

function render() {
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  ({ library: renderLibrary, tags: renderTags, triage: renderTriage, settings: renderSettings })[S.tab]();
}

function tagDots(albumId) {
  const set = S.albumTags.get(albumId);
  if (!set?.size) return '';
  return `<div class="dots">${[...set].slice(0, 6).map((id) => {
    const t = S.tagById.get(id);
    return t ? `<i style="background:${t.color}" title="${esc(t.name)}"></i>` : '';
  }).join('')}</div>`;
}

function chip(t, { active = false, action = '', extra = '', count = null, x = false } = {}) {
  return `<button class="chip ${active ? 'on' : ''}" style="--c:${t.color}" data-a="${action}" data-id="${t.id}" ${extra}>
    <i></i>${esc(t.name)}${count !== null ? `<small>${count}</small>` : ''}${x ? '<b>×</b>' : ''}</button>`;
}

// --- Bibliothèque
function renderLibrary() {
  const sel = S.selection;
  setTop(sel ? `${sel.size} sélectionné(s)` : 'Albums',
    sel ? `<button class="btn ghost" data-a="sel-all">Tout</button><button class="btn ghost" data-a="sel-cancel">Annuler</button>`
        : (S.albums.length ? `<button class="btn ghost" data-a="sel-start">Sélectionner</button>` : ''));

  if (!S.albums.length) {
    $('#view').innerHTML = `<div class="empty">
      <h2>Ta bibliothèque est vide</h2>
      <p>Connecte ton compte Spotify puis synchronise tes albums, ou essaie le mode démo.</p>
      <button class="btn primary" data-a="goto-settings">Aller aux réglages</button>
      <button class="btn" data-a="demo-load">Essayer la démo</button></div>`;
    return;
  }
  const f = S.filter;
  const tags = allTagsOrdered();
  $('#view').innerHTML = `
    <div class="filters">
      <div class="searchrow">
        <input id="q" type="search" placeholder="Rechercher album, artiste, année, tag…" value="${esc(f.q)}" autocomplete="off">
        <select id="sort" aria-label="Tri">
          ${[['added', 'Ajout récent'], ['artist', 'Artiste'], ['name', 'Titre'], ['year', 'Année ↓'], ['yearAsc', 'Année ↑']]
            .map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="chips scroll">
        <button class="chip plain ${f.untagged ? 'on' : ''}" data-a="f-untagged">Non tagués</button>
        ${f.tags.size > 1 ? `<button class="chip plain on" data-a="f-mode">${f.mode === 'and' ? 'ET' : 'OU'}</button>` : ''}
        ${tags.map((t) => chip(t, { active: f.tags.has(t.id), action: 'f-tag' })).join('')}
        ${f.tags.size || f.untagged || f.q ? `<button class="chip plain" data-a="f-clear">Effacer</button>` : ''}
      </div>
    </div>
    <div id="grid-wrap"></div>
    ${sel ? `<div class="floatbar"><button class="btn primary" data-a="bulk-tag" ${sel.size ? '' : 'disabled'}>Taguer ${sel.size} album(s)</button></div>` : ''}`;
  renderGrid();
}

function renderGrid() {
  const list = filteredAlbums();
  const sel = S.selection;
  $('#grid-wrap').innerHTML = `<p class="count">${list.length} album(s)</p>
    <div class="grid">${list.map((a) => `
      <button class="tile ${sel?.has(a.id) ? 'picked' : ''}" data-a="album" data-id="${a.id}">
        <div class="cover">${a.image ? `<img loading="lazy" src="${esc(a.image)}" alt="">` : ''}${sel ? '<span class="check">✓</span>' : ''}</div>
        <div class="meta"><b>${esc(a.name)}</b><span>${esc(artistNames(a))}${a.year ? ` · ${a.year}` : ''}</span></div>
        ${tagDots(a.id)}
      </button>`).join('')}</div>`;
}

// --- Fiche album (feuille modale)
function openSheet(html) {
  $('#sheet').innerHTML = `<div class="grab"></div>${html}`;
  $('#sheet').classList.remove('hidden');
  $('#sheet-backdrop').classList.remove('hidden');
  document.body.classList.add('noscroll');
}
function closeSheet() {
  $('#sheet').classList.add('hidden');
  $('#sheet').innerHTML = '';
  $('#sheet-backdrop').classList.add('hidden');
  document.body.classList.remove('noscroll');
  S.sheetAlbum = null;
  render();
}

function tagEditorHtml(a, prefix) {
  const set = S.albumTags.get(a.id) || new Set();
  const assigned = allTagsOrdered().filter((t) => set.has(t.id));
  return `
    <div class="block">
      <h3>Tags</h3>
      <div class="chips wrap">${assigned.length ? assigned.map((t) => chip(t, { active: true, action: `${prefix}-untag`, x: true })).join('') : '<span class="muted">Aucun tag pour l’instant</span>'}</div>
      <div class="addtag">
        <input id="tag-input" type="text" placeholder="Ajouter ou créer un tag…" autocomplete="off" enterkeyhint="done">
        <div id="tag-ac" class="ac"></div>
      </div>
    </div>
    <div class="block">
      <h3>Suggestions <small class="muted" id="sugg-note"></small></h3>
      <div class="chips wrap" id="sugg">${suggestionsHtml(a, prefix)}</div>
    </div>
    <div class="block">
      <h3>Tous mes tags</h3>
      <div class="chips wrap">${allTagsOrdered().filter((t) => !set.has(t.id)).map((t) => chip(t, { action: `${prefix}-tag` })).join('') || '<span class="muted">Crée ton premier tag ci-dessus</span>'}</div>
    </div>`;
}

function suggestionsHtml(a, prefix) {
  const sugg = suggestTags(a, S, S.lastfmCache.get(a.id) || []);
  if (!sugg.length) return '<span class="muted">Pas de suggestion (synchronise, ou ajoute une clé Last.fm dans Réglages).</span>';
  return sugg.map((s) => `<button class="chip sugg" data-a="${prefix}-sugg" data-name="${esc(s.name)}" title="${esc(s.sources.join(', '))}">
    + ${esc(s.name)}<small>${esc(s.sources[0])}</small></button>`).join('');
}

async function loadLastfm(a, rerender) {
  if (!S.lastfmKey || S.lastfmCache.has(a.id) || a.demo) return;
  S.lastfmCache.set(a.id, []);
  const tags = await sp.fetchLastfmTags(S.lastfmKey, a.artists[0]?.name || '', a.name);
  S.lastfmCache.set(a.id, tags);
  if (tags.length) rerender();
}

function renderAlbumSheet(id) {
  const a = S.albumById.get(id);
  if (!a) return;
  S.sheetAlbum = id;
  const scroll = $('#sheet').scrollTop;
  openSheet(`
    <div class="albumhead">
      ${a.imageLarge ? `<img src="${esc(a.imageLarge)}" alt="">` : '<div class="noimg"></div>'}
      <div>
        <h2>${esc(a.name)}</h2>
        <p>${esc(artistNames(a))}</p>
        <p class="muted">${[a.year, a.total_tracks && `${a.total_tracks} titres`, a.album_type !== 'album' && a.album_type, a.label].filter(Boolean).map(esc).join(' · ')}</p>
        ${a.genres?.length ? `<p class="muted small">${a.genres.map(esc).join(' · ')}</p>` : ''}
      </div>
    </div>
    <div class="playrow">
      <button class="btn primary" data-a="open-spotify" data-id="${a.id}">▶ Ouvrir dans Spotify</button>
      <button class="btn" data-a="play-device" data-id="${a.id}">Lire sur un appareil</button>
    </div>
    ${tagEditorHtml(a, 'al')}
    <button class="btn block-btn" data-a="close-sheet">Fermer</button>`);
  $('#sheet').scrollTop = scroll;
  loadLastfm(a, () => { if (S.sheetAlbum === id) $('#sugg').innerHTML = suggestionsHtml(a, 'al'); });
}

function renderAutocomplete(albumId) {
  const input = $('#tag-input');
  const ac = $('#tag-ac');
  if (!input || !ac) return;
  const q = norm(input.value);
  if (!q) { ac.innerHTML = ''; return; }
  const set = S.albumTags.get(albumId) || new Set();
  const matches = allTagsOrdered().filter((t) => norm(t.name).includes(q) && !set.has(t.id)).slice(0, 6);
  const exact = S.tags.some((t) => norm(t.name) === q);
  ac.innerHTML = matches.map((t) => `<button data-a="ac-pick" data-id="${t.id}"><i style="background:${t.color}"></i>${esc(t.name)}</button>`).join('')
    + (exact ? '' : `<button data-a="ac-create" class="create">Créer « ${esc(input.value.trim())} »</button>`);
}

// --- Taguer en masse
function renderBulkSheet() {
  const ids = [...S.selection];
  openSheet(`
    <h2>Taguer ${ids.length} album(s)</h2>
    <p class="muted">Touchez un tag pour l’appliquer à toute la sélection ; touchez à nouveau pour le retirer.</p>
    <div class="addtag"><input id="bulk-new" type="text" placeholder="Nouveau tag…" enterkeyhint="done"></div>
    ${groupedTagsHtml((t) => {
      const n = ids.filter((id) => S.albumTags.get(id)?.has(t.id)).length;
      const state = n === 0 ? '' : n === ids.length ? 'on' : 'partial';
      return `<button class="chip ${state}" style="--c:${t.color}" data-a="bulk-toggle" data-id="${t.id}"><i></i>${esc(t.name)}${state === 'partial' ? `<small>${n}/${ids.length}</small>` : ''}</button>`;
    })}
    <button class="btn primary block-btn" data-a="bulk-done">Terminé</button>`);
}

function groupedTagsHtml(fn) {
  const groups = [...sortedCats().map((c) => [c.name, tagsOfCat(c.id)]), ['Sans catégorie', tagsOfCat(null)]].filter(([, ts]) => ts.length);
  if (!groups.length) return '<p class="muted">Aucun tag pour l’instant.</p>';
  return groups.map(([name, ts]) => `<div class="block"><h3>${esc(name)}</h3><div class="chips wrap">${ts.map(fn).join('')}</div></div>`).join('');
}

// --- Tags
function renderTags() {
  const edit = S.tagsEdit;
  setTop('Tags', `<button class="btn ghost" data-a="tags-edit">${edit ? 'OK' : 'Organiser'}</button>`);
  const cats = sortedCats();
  const section = (cat) => {
    const ts = tagsOfCat(cat ? cat.id : null);
    if (!cat && !ts.length && !edit) return '';
    const head = edit && cat
      ? `<div class="cathead edit"><input data-c="cat-name" data-id="${cat.id}" value="${esc(cat.name)}">
           <button class="icon" data-a="cat-up" data-id="${cat.id}">↑</button><button class="icon" data-a="cat-down" data-id="${cat.id}">↓</button>
           <button class="icon danger" data-a="cat-del" data-id="${cat.id}">🗑</button></div>`
      : `<h3 class="cathead">${esc(cat ? cat.name : 'Sans catégorie')}</h3>`;
    const rows = ts.map((t) => edit ? `
      <div class="tagrow edit">
        <button class="swatch" style="background:${t.color}" data-a="tag-color" data-id="${t.id}" aria-label="Couleur"></button>
        <input data-c="tag-name" data-id="${t.id}" value="${esc(t.name)}">
        <div class="ctrls">
          <select data-c="tag-cat" data-id="${t.id}" aria-label="Catégorie">
            <option value="">Sans catégorie</option>${cats.map((c) => `<option value="${c.id}" ${t.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
          <button class="icon" data-a="tag-up" data-id="${t.id}" aria-label="Monter">↑</button><button class="icon" data-a="tag-down" data-id="${t.id}" aria-label="Descendre">↓</button>
          <button class="icon" data-a="tag-merge" data-id="${t.id}" aria-label="Fusionner">⤵</button>
          <button class="icon danger" data-a="tag-del" data-id="${t.id}" aria-label="Supprimer">🗑</button>
        </div>
      </div>` : `
      <button class="tagrow" data-a="goto-tag" data-id="${t.id}">
        <i style="background:${t.color}"></i><span>${esc(t.name)}</span><small>${tagCount(t.id)}</small><span class="chev">›</span>
      </button>`).join('');
    return `<section class="tagsec">${head}${rows || (edit ? '<p class="muted small">Aucun tag ici.</p>' : '')}</section>`;
  };
  $('#view').innerHTML = `
    ${edit ? `<div class="newrow">
        <input id="new-tag" placeholder="Nouveau tag"><select id="new-tag-cat"><option value="">Sans catégorie</option>${cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
        <button class="btn primary" data-a="tag-add">Ajouter</button></div>
      <div class="newrow"><input id="new-cat" placeholder="Nouvelle catégorie (ex. Humeur, Moment…)"><button class="btn" data-a="cat-add">Ajouter</button></div>` : ''}
    ${!S.tags.length && !edit ? `<div class="empty"><h2>Aucun tag</h2><p>Crée tes tags ici (bouton « Organiser ») ou directement depuis la fiche d’un album.</p></div>` : ''}
    ${cats.map(section).join('')}${section(null)}
    ${!edit && S.tags.length ? `<p class="muted small center">Touchez un tag pour voir ses albums. « Organiser » pour renommer, regrouper, réordonner, fusionner.</p>` : ''}`;
}

async function moveItem(list, item, dir, store) {
  const i = list.indexOf(item), j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((x, k) => { x.order = k; });
  await db.putMany(store, list);
}

function renderMergeSheet(fromId) {
  const from = S.tagById.get(fromId);
  openSheet(`<h2>Fusionner « ${esc(from.name)} » dans…</h2>
    <p class="muted">Les ${tagCount(fromId)} album(s) recevront le tag choisi, puis « ${esc(from.name)} » sera supprimé.</p>
    ${groupedTagsHtml((t) => t.id === fromId ? '' : chip(t, { action: 'merge-into', extra: `data-from="${fromId}"` }))}
    <button class="btn block-btn" data-a="close-sheet">Annuler</button>`);
}

// --- Tri rapide (albums non tagués un par un)
function buildTriageQueue() {
  S.triage.queue = S.albums.filter((a) => !S.albumTags.get(a.id)?.size)
    .sort((a, b) => (b.added_at || '').localeCompare(a.added_at || '')).map((a) => a.id);
  S.triage.idx = 0;
}

function renderTriage() {
  setTop('Tri rapide', `<button class="btn ghost" data-a="triage-reset">Recommencer</button>`);
  const { queue } = S.triage;
  if (!queue.length) {
    $('#view').innerHTML = `<div class="empty"><h2>${S.albums.length ? 'Tous tes albums ont au moins un tag 🎉' : 'Aucun album'}</h2>
      <p>Le tri rapide fait défiler tes albums sans tag, un par un, avec des suggestions.</p>
      ${S.albums.length ? '<button class="btn" data-a="triage-reset">Recalculer la file</button>' : ''}</div>`;
    return;
  }
  S.triage.idx = Math.max(0, Math.min(S.triage.idx, queue.length - 1));
  const a = S.albumById.get(queue[S.triage.idx]);
  if (!a) { queue.splice(S.triage.idx, 1); return renderTriage(); }
  $('#view').innerHTML = `
    <div class="triage">
      <p class="count">${S.triage.idx + 1} / ${queue.length}</p>
      <div class="tcover">${a.imageLarge ? `<img src="${esc(a.imageLarge)}" alt="">` : ''}</div>
      <h2>${esc(a.name)}</h2>
      <p class="muted">${esc(artistNames(a))}${a.year ? ` · ${a.year}` : ''}</p>
      <div class="playrow"><button class="btn" data-a="open-spotify" data-id="${a.id}">▶ Écouter</button></div>
      ${tagEditorHtml(a, 'tr')}
      <div class="navrow">
        <button class="btn" data-a="triage-prev" ${S.triage.idx === 0 ? 'disabled' : ''}>← Précédent</button>
        <button class="btn primary" data-a="triage-next">Suivant →</button>
      </div>
    </div>`;
  loadLastfm(a, () => { const el = $('#sugg'); if (el && S.tab === 'triage') el.innerHTML = suggestionsHtml(a, 'tr'); });
}
const currentTriageAlbum = () => S.triage.queue[S.triage.idx];

// --- Réglages
function renderSettings() {
  setTop('Réglages');
  const logged = auth.isLoggedIn();
  const days = auth.daysBeforeReauth();
  $('#view').innerHTML = `
    <section class="card">
      <h3>1 · Compte Spotify</h3>
      <label>Client ID de ton app Spotify
        <input id="client-id" value="${esc(auth.getClientId())}" placeholder="32 caractères, ex. 3f8a…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      ${auth.getClientId() ? `<p class="small">${auth.isValidClientId(auth.getClientId()) ? '✅ Format du Client ID correct' : `⚠️ ${auth.getClientId().length} caractères enregistrés au lieu de 32`}</p>` : ''}
      <label>URI de redirection à déclarer dans le dashboard Spotify
        <div class="copyrow"><code id="redir">${esc(auth.redirectUri())}</code><button class="btn" data-a="copy-redir">Copier</button></div></label>
      <p>${logged ? `✅ Connecté${days !== null ? ` · reconnexion requise dans ~${days} j` : ''}` : '⚪ Non connecté'}</p>
      ${logged ? '<button class="btn" data-a="logout">Se déconnecter</button>' : '<button class="btn primary" data-a="login">Se connecter à Spotify</button>'}
    </section>
    <section class="card">
      <h3>2 · Bibliothèque</h3>
      <p>${S.albums.length} album(s)${S.demo ? ' (démo)' : ''}${S.lastSync ? ` · dernière synchro ${new Date(S.lastSync).toLocaleString('fr-FR')}` : ''}</p>
      <button class="btn primary" data-a="sync" ${logged && !S.busy ? '' : 'disabled'}>${S.busy ? esc(S.busy) : 'Synchroniser mes albums'}</button>
      <p class="muted small">Importe les albums enregistrés dans ta bibliothèque Spotify. Tes tags ne sont jamais écrasés.</p>
    </section>
    <section class="card">
      <h3>3 · Suggestions (optionnel)</h3>
      <label>Clé API Last.fm — enrichit les suggestions avec les tags de la communauté
        <input id="lastfm-key" value="${esc(S.lastfmKey)}" placeholder="clé gratuite sur last.fm/api" autocomplete="off" spellcheck="false"></label>
    </section>
    <section class="card">
      <h3>4 · Sauvegarde</h3>
      <p class="muted small">Les tags sont stockés sur cet appareil uniquement. Exporte-les régulièrement (Fichiers / iCloud Drive).</p>
      <div class="btnrow">
        <button class="btn" data-a="export">Exporter mes tags</button>
        <label class="btn">Importer<input id="import-file" type="file" accept="application/json,.json" hidden></label>
      </div>
    </section>
    <section class="card">
      <h3>Démo & réinitialisation</h3>
      <div class="btnrow">
        ${S.demo ? '<button class="btn" data-a="demo-clear">Quitter la démo</button>' : '<button class="btn" data-a="demo-load">Charger la démo</button>'}
        <button class="btn danger" data-a="reset">Tout effacer</button>
      </div>
    </section>
    <p class="muted small center">Crate · v1.0.1 · données locales, aucun serveur</p>`;
}

// ---------------------------------------------------------------------------------- actions
async function openInSpotify(a) {
  if (a.demo || !a.uri) return toast('Album de démo : pas de lien Spotify');
  // spotify:album:ID ouvre directement l'app Spotify (iPhone ou PC).
  window.location.href = a.uri;
}

async function playOnDevice(a) {
  if (a.demo || !a.uri) return toast('Album de démo : pas de lecture');
  try {
    const r = await sp.playOnDevice(a.uri);
    toast(r === 'ok' ? 'Lecture lancée ▶' : 'Aucun appareil Spotify disponible : ouvre Spotify sur un appareil.');
  } catch (e) {
    toast(e.status === 403 ? 'Lecture à distance refusée (Premium requis).' : e.message, 4000);
  }
}

async function syncLibrary() {
  if (S.demo && !confirm('Les données de démo (tags compris) vont être effacées. Continuer ?')) return;
  if (S.demo) await resetAll(false);
  const progress = (txt) => { S.busy = txt; const b = document.querySelector('[data-a="sync"]'); if (b) b.textContent = txt; };
  try {
    progress('Albums…');
    const albums = await sp.fetchSavedAlbums((n, t) => progress(`Albums ${n} / ${t}`));
    const artistIds = [...new Set(albums.flatMap((a) => a.artists.map((x) => x.id)))];
    const genres = await sp.fetchArtistGenres(artistIds, (n, t) => progress(`Genres ${n} / ${t}`));
    for (const a of albums) a.genres = [...new Set(a.artists.flatMap((x) => genres[x.id] || []))].slice(0, 6);
    await db.replaceAll('albums', albums);
    S.albums = albums;
    S.lastSync = Date.now();
    await db.setMeta('lastSync', S.lastSync);
    reindex();
    buildTriageQueue();
    toast(`${albums.length} albums synchronisés`);
  } catch (e) {
    toast(e.message, 5000);
    if (e instanceof auth.AuthError) render();
  } finally {
    S.busy = '';
    render();
  }
}

function exportData() {
  const data = {
    app: 'crate', version: 1, exported_at: new Date().toISOString(),
    categories: S.categories, tags: S.tags,
    albumTags: [...S.albumTags].map(([albumId, set]) => {
      const a = S.albumById.get(albumId);
      return { albumId, tagIds: [...set], album: a ? `${artistNames(a)} — ${a.name}` : undefined };
    }),
  };
  const name = `crate-tags-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data, null, 1)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file], title: name }).catch(() => {});
  } else {
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'crate' || !Array.isArray(data.tags)) throw new Error('Fichier non reconnu');
    if (!confirm(`Importer ${data.tags.length} tags et ${data.albumTags.length} albums tagués ? Les tags actuels seront remplacés.`)) return;
    S.categories = data.categories || [];
    S.tags = data.tags;
    S.albumTags = new Map(data.albumTags.map((r) => [r.albumId, new Set(r.tagIds)]));
    await db.replaceAll('categories', S.categories);
    await db.replaceAll('tags', S.tags);
    await db.replaceAll('albumTags', [...S.albumTags].map(([albumId, set]) => ({ albumId, tagIds: [...set] })));
    reindex();
    toast('Import terminé');
    render();
  } catch (e) {
    toast(`Import impossible : ${e.message}`, 4000);
  }
}

async function loadDemo() {
  await resetAll(false);
  S.albums = demoAlbums();
  const catIds = {};
  for (const [cat] of DEMO_TAGS) {
    if (!catIds[cat]) { catIds[cat] = uid(); S.categories.push({ id: catIds[cat], name: cat, order: S.categories.length }); }
  }
  reindex();
  for (const [cat, name, idxs] of DEMO_TAGS) {
    const t = await createTag(name, catIds[cat]);
    for (const i of idxs) {
      const id = `demo-${i}`;
      if (!S.albumTags.has(id)) S.albumTags.set(id, new Set());
      S.albumTags.get(id).add(t.id);
    }
  }
  await db.replaceAll('albums', S.albums);
  await db.replaceAll('categories', S.categories);
  await db.replaceAll('albumTags', [...S.albumTags].map(([albumId, set]) => ({ albumId, tagIds: [...set] })));
  await db.setMeta('demo', true);
  S.demo = true;
  reindex();
  buildTriageQueue();
  S.tab = 'library';
  toast('Démo chargée : 30 albums fictifs');
  render();
}

async function resetAll(rerender = true) {
  await Promise.all(['albums', 'tags', 'categories', 'albumTags', 'meta'].map(db.clear));
  Object.assign(S, { albums: [], tags: [], categories: [], albumTags: new Map(), demo: false, lastSync: null, selection: null });
  S.filter.tags.clear();
  reindex();
  buildTriageQueue();
  if (rerender) render();
}

// Ajout d'un tag (existant ou nouveau) à l'album courant de la fiche ou du tri.
async function addTagByName(albumId, name) {
  const t = await createTag(name);
  if (t) await toggleTag(albumId, t.id, true);
}
function refreshEditor(prefix) {
  if (prefix === 'al') renderAlbumSheet(S.sheetAlbum);
  else renderTriage();
}
const editorAlbumId = (prefix) => (prefix === 'al' ? S.sheetAlbum : currentTriageAlbum());

const actions = {
  'goto-settings': () => { S.tab = 'settings'; render(); },
  'close-sheet': closeSheet,
  // bibliothèque
  'f-tag': (el) => { const id = el.dataset.id; S.filter.tags.has(id) ? S.filter.tags.delete(id) : S.filter.tags.add(id); renderLibrary(); },
  'f-mode': () => { S.filter.mode = S.filter.mode === 'and' ? 'or' : 'and'; renderLibrary(); },
  'f-untagged': () => { S.filter.untagged = !S.filter.untagged; renderLibrary(); },
  'f-clear': () => { S.filter.tags.clear(); S.filter.untagged = false; S.filter.q = ''; renderLibrary(); },
  album: (el) => {
    const id = el.dataset.id;
    if (S.selection) { S.selection.has(id) ? S.selection.delete(id) : S.selection.add(id); renderLibrary(); }
    else renderAlbumSheet(id);
  },
  'sel-start': () => { S.selection = new Set(); renderLibrary(); },
  'sel-cancel': () => { S.selection = null; renderLibrary(); },
  'sel-all': () => { filteredAlbums().forEach((a) => S.selection.add(a.id)); renderLibrary(); },
  'bulk-tag': renderBulkSheet,
  'bulk-toggle': async (el) => {
    const ids = [...S.selection];
    const all = ids.every((id) => S.albumTags.get(id)?.has(el.dataset.id));
    for (const id of ids) await toggleTag(id, el.dataset.id, !all);
    renderBulkSheet();
  },
  'bulk-done': () => { S.selection = null; closeSheet(); },
  'open-spotify': (el) => openInSpotify(S.albumById.get(el.dataset.id)),
  'play-device': (el) => playOnDevice(S.albumById.get(el.dataset.id)),
  // tags
  'goto-tag': (el) => { S.filter.tags = new Set([el.dataset.id]); S.filter.untagged = false; S.filter.q = ''; S.tab = 'library'; render(); },
  'tags-edit': () => { S.tagsEdit = !S.tagsEdit; renderTags(); },
  'tag-add': async () => {
    const name = $('#new-tag').value;
    if (S.tags.some((t) => norm(t.name) === norm(name))) return toast('Ce tag existe déjà');
    await createTag(name, $('#new-tag-cat').value || null);
    renderTags();
  },
  'cat-add': async () => {
    const name = $('#new-cat').value.trim();
    if (!name) return;
    const c = { id: uid(), name, order: S.categories.length };
    S.categories.push(c); reindex(); await db.put('categories', c); renderTags();
  },
  'tag-color': async (el) => {
    const t = S.tagById.get(el.dataset.id);
    t.color = COLORS[(COLORS.indexOf(t.color) + 1) % COLORS.length];
    await db.put('tags', t); renderTags();
  },
  'tag-up': async (el) => { const t = S.tagById.get(el.dataset.id); await moveItem(tagsOfCat(t.categoryId || null), t, -1, 'tags'); renderTags(); },
  'tag-down': async (el) => { const t = S.tagById.get(el.dataset.id); await moveItem(tagsOfCat(t.categoryId || null), t, 1, 'tags'); renderTags(); },
  'tag-del': async (el) => {
    const t = S.tagById.get(el.dataset.id);
    if (!confirm(`Supprimer le tag « ${t.name} » (${tagCount(t.id)} album(s)) ?`)) return;
    await deleteTag(t.id); renderTags();
  },
  'tag-merge': (el) => renderMergeSheet(el.dataset.id),
  'merge-into': async (el) => {
    const from = S.tagById.get(el.dataset.from), into = S.tagById.get(el.dataset.id);
    await mergeTag(from.id, into.id);
    toast(`« ${from.name} » fusionné dans « ${into.name} »`);
    closeSheet();
  },
  'cat-up': async (el) => { await moveItem(sortedCats(), S.catById.get(el.dataset.id), -1, 'categories'); renderTags(); },
  'cat-down': async (el) => { await moveItem(sortedCats(), S.catById.get(el.dataset.id), 1, 'categories'); renderTags(); },
  'cat-del': async (el) => {
    const c = S.catById.get(el.dataset.id);
    if (!confirm(`Supprimer la catégorie « ${c.name} » ? Ses tags seront conservés (sans catégorie).`)) return;
    const moved = S.tags.filter((t) => t.categoryId === c.id);
    moved.forEach((t) => { t.categoryId = null; });
    await db.putMany('tags', moved);
    S.categories = S.categories.filter((x) => x.id !== c.id);
    reindex(); await db.del('categories', c.id); renderTags();
  },
  // tri rapide
  'triage-next': () => { S.triage.idx++; if (S.triage.idx >= S.triage.queue.length) { toast('Fin de la file 👍'); S.triage.idx = S.triage.queue.length - 1; } renderTriage(); window.scrollTo(0, 0); },
  'triage-prev': () => { S.triage.idx--; renderTriage(); window.scrollTo(0, 0); },
  'triage-reset': () => { buildTriageQueue(); renderTriage(); },
  // réglages
  login: async () => { try { await auth.login(); } catch (e) { toast(e.message, 4000); } },
  logout: () => { auth.logout(); renderSettings(); },
  sync: syncLibrary,
  'copy-redir': () => { navigator.clipboard?.writeText(auth.redirectUri()).then(() => toast('URI copiée')).catch(() => toast(auth.redirectUri(), 5000)); },
  export: exportData,
  'demo-load': loadDemo,
  'demo-clear': async () => { await resetAll(); toast('Démo effacée'); },
  reset: async () => { if (confirm('Effacer albums, tags et catégories de cet appareil ? (la connexion Spotify est conservée)')) { await resetAll(); toast('Données effacées'); } },
};

// Actions de l'éditeur de tags, partagées entre la fiche album (al-) et le tri rapide (tr-).
for (const p of ['al', 'tr']) {
  actions[`${p}-untag`] = async (el) => { await toggleTag(editorAlbumId(p), el.dataset.id, false); refreshEditor(p); };
  actions[`${p}-tag`] = async (el) => { await toggleTag(editorAlbumId(p), el.dataset.id, true); refreshEditor(p); };
  actions[`${p}-sugg`] = async (el) => { await addTagByName(editorAlbumId(p), el.dataset.name); refreshEditor(p); };
}
const editorPrefix = () => (S.sheetAlbum && !$('#sheet').classList.contains('hidden') ? 'al' : 'tr');
actions['ac-pick'] = async (el) => { const p = editorPrefix(); await toggleTag(editorAlbumId(p), el.dataset.id, true); refreshEditor(p); };
actions['ac-create'] = async () => { const p = editorPrefix(); await addTagByName(editorAlbumId(p), $('#tag-input').value); refreshEditor(p); };

// ---------------------------------------------------------------------------------- événements
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('#tabbar button');
  if (tab) {
    S.tab = tab.dataset.tab;
    if (S.tab === 'triage' && !S.triage.queue.length) buildTriageQueue();
    window.scrollTo(0, 0);
    return render();
  }
  if (e.target.id === 'sheet-backdrop') return S.selection ? actions['bulk-done']() : closeSheet();
  const el = e.target.closest('[data-a]');
  if (el && actions[el.dataset.a]) {
    e.preventDefault();
    try { await actions[el.dataset.a](el); } catch (err) { console.error(err); toast(err.message, 4000); }
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') { S.filter.q = t.value; renderGrid(); }
  if (t.id === 'tag-input') renderAutocomplete(editorAlbumId(editorPrefix()));
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'sort') { S.filter.sort = t.value; renderGrid(); }
  if (t.id === 'client-id') {
    const c = auth.setClientId(t.value);
    toast(auth.isValidClientId(c) ? 'Client ID enregistré ✅' : `Client ID incomplet : ${c.length} caractères au lieu de 32`, 3500);
    renderSettings();
  }
  if (t.id === 'lastfm-key') { S.lastfmKey = t.value.trim(); localStorage.setItem('crate_lastfm_key', S.lastfmKey); S.lastfmCache.clear(); toast('Clé Last.fm enregistrée'); }
  if (t.id === 'import-file' && t.files[0]) importData(t.files[0]);
  if (t.dataset.c === 'tag-name') {
    const tag = S.tagById.get(t.dataset.id), v = t.value.trim();
    if (!v) { t.value = tag.name; return; }
    const dup = S.tags.find((x) => x.id !== tag.id && norm(x.name) === norm(v));
    if (dup) { t.value = tag.name; return toast(`« ${dup.name} » existe déjà : utilise « Fusionner »`, 3500); }
    tag.name = v; await db.put('tags', tag);
  }
  if (t.dataset.c === 'tag-cat') {
    const tag = S.tagById.get(t.dataset.id);
    tag.categoryId = t.value || null; tag.order = tagsOfCat(tag.categoryId).length;
    await db.put('tags', tag); renderTags();
  }
  if (t.dataset.c === 'cat-name') { const c = S.catById.get(t.dataset.id); c.name = t.value.trim() || c.name; await db.put('categories', c); }
});

document.addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const t = e.target;
  if (t.id === 'tag-input' && t.value.trim()) { e.preventDefault(); const p = editorPrefix(); await addTagByName(editorAlbumId(p), t.value); refreshEditor(p); }
  if (t.id === 'bulk-new' && t.value.trim()) {
    e.preventDefault();
    const tag = await createTag(t.value);
    for (const id of S.selection) await toggleTag(id, tag.id, true);
    renderBulkSheet();
  }
  if (t.id === 'new-tag') actions['tag-add']();
  if (t.id === 'new-cat') actions['cat-add']();
  if (t.id === 'q') t.blur();
});

// ---------------------------------------------------------------------------------- démarrage
(async function init() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  db.requestPersistence();
  try {
    if (await auth.handleRedirect()) { S.tab = 'settings'; toast('Connecté à Spotify ✅ — lance la synchronisation'); }
  } catch (e) {
    S.tab = 'settings';
    toast(e.message, 5000);
  }
  await loadAll();
  if (!S.albums.length && !auth.isLoggedIn()) S.tab = 'settings';
  buildTriageQueue();
  render();
})();
