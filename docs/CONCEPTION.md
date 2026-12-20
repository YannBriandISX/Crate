# Crate : document de conception

## 1. Besoin

| # | Exigence | Réponse v1 |
|---|---|---|
| B1 | Taguer ses albums avec des tags personnels | Tags libres, création à la volée, tagging unitaire et en masse |
| B2 | Accepter des tags suggérés | Moteur de suggestions multi-sources, ajout en un geste |
| B3 | Visualiser les albums par tags | Vue Tags (compteurs) → filtre ; filtres combinables ET / OU |
| B4 | Réorganiser les tags | Catégories, renommage, couleur, ordre, fusion, suppression |
| B5 | Explorer et lancer la lecture dans Spotify | Grille, recherche, tri ; lien profond `spotify:album:` ; Spotify Connect |
| C1 | Développer sur PC | Stack web sans compilation : un éditeur et un serveur statique suffisent |
| C2 | Utiliser sur iPhone 15 | PWA installée depuis Safari (écran d'accueil, plein écran, hors ligne) |

## 2. Options étudiées

| Option | + | − | Verdict |
|---|---|---|---|
| **PWA statique (retenue)** | Développement 100 % PC, pas d'App Store, déploiement gratuit (GitHub Pages), un seul code PC + iPhone | Stockage local par appareil, pas de lecture intégrée sur iOS | ✅ |
| App native iOS (Swift) | Intégration iOS maximale, SDK Spotify iOS | Mac + Xcode obligatoires, compte Apple Developer (99 €/an) ou réinstallation tous les 7 jours | ❌ incompatible avec C1 |
| React Native / Flutter | Code multiplateforme | Compiler pour iOS exige quand même un Mac ou un service de build cloud ; signature Apple | ❌ trop lourd pour un usage perso |
| Raccourcis iOS / Notion | Rien à développer | UX pauvre, pas de vraie navigation par tags | ❌ |

## 3. Architecture

```
iPhone (PWA installée)                         Spotify
┌───────────────────────────┐   OAuth PKCE   ┌──────────────────────┐
│ UI (vanilla JS, modules)   │ ─────────────▶ │ accounts.spotify.com │
│ État en mémoire            │   Web API      ├──────────────────────┤
│ IndexedDB : albums, tags,  │ ─────────────▶ │ api.spotify.com      │
│   catégories, liens        │                │  /me/albums          │
│ Service worker (offline)   │                │  /artists (genres)   │
└──────────┬────────────────┘                │  /me/player/play     │
           │ spotify:album:ID                 └──────────────────────┘
           ▼                                  Last.fm (optionnel)
     App Spotify iOS                          album.getTopTags
```

- **Aucun backend** : le flux Authorization Code + PKCE se passe de Client Secret, l'app est un simple site statique.
- **Séparation des données** : les albums (miroir Spotify, remplacés à chaque synchro) sont stockés à part des tags (`tags`, `categories`, `albumTags`). Une resynchronisation n'écrase jamais un tag, et un album retiré puis réajouté retrouve les siens.
- **Lecture** : (1) lien profond `spotify:album:ID`, qui marche partout ; (2) Spotify Connect `PUT /me/player/play`, qui demande Premium et un appareil actif. Le Web Playback SDK n'est pas utilisable dans Safari sur iOS.

## 4. Modèle de données

```
Album     { id, name, uri, artists[{id,name}], image, imageLarge, year, total_tracks, album_type, genres[], added_at }
Tag       { id, name, color, categoryId|null, order }
Category  { id, name, order }
AlbumTags { albumId, tagIds[] }
```

## 5. Contraintes Spotify (état décembre 2026)

- Tier **Personal** (anciennement Development Mode) : **Premium obligatoire**, 5 utilisateurs autorisés au maximum par app, quota partagé par compte développeur.
- Endpoints utilisés, tous disponibles en Personal : `GET /me/albums`, `GET /artists?ids=` (rétabli en déc. 2026), `GET /me/player/devices`, `PUT /me/player/play`.
- Champs retirés depuis février 2026 : `popularity` des artistes et des albums. Le `label` n'est renvoyé que sur un album complet, donc il est souvent absent de `/me/albums`. L'app tolère ces absences.
- URI de redirection : HTTPS obligatoire, sauf boucle locale `http://127.0.0.1:PORT` ; `localhost` est interdit.
- **Refresh tokens** : usage unique en PKCE (rotation) et expiration 6 mois après l'autorisation (`invalid_grant`, ce qui déclenche une reconnexion).

## 6. Suggestions : pondération

| Source | Poids | Justification |
|---|---|---|
| Tags d'autres albums du même artiste | 3 / occurrence | Reflète tes propres choix |
| Genres Spotify des artistes | 2 | Fiable mais parfois vide |
| Tags Last.fm (top 6, nombre ≥ 10) | 2 → 0,8 | Riche (humeur, époque, style), filtré pour retirer les tags parasites |
| Co-occurrence avec les tags déjà posés | 0,6 × n (n ≥ 2) | Apprend tes associations habituelles |
| Décennie, type (compilation, EP) | 1 | Toujours disponible |
| Bonus « tag déjà existant » | +1 | Limite la multiplication des tags |

## 7. Feuille de route

| Version | Contenu |
|---|---|
| v1.0 (livrée) | Tout le périmètre B1 à B5, démo, export / import |
| v1.1 | Synchronisation PC ↔ iPhone automatique (GitHub Gist privé ou Supabase) au lieu de l'export / import manuel |
| v1.2 | Tags « intelligents » (règles : décennie = 1970s ET genre contient « jazz »), vues sauvegardées |
| v1.3 | Glisser-déposer pour réordonner, renommage en masse, statistiques (répartition par tag, albums oubliés) |
| v1.4 | Créer une playlist Spotify à partir d'un filtre (`POST /me/playlists` + `/items`) |
