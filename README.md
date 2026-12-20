# Crate — tes albums Spotify, organisés par tags

Web app installable (PWA) : tu développes sur PC, tu l'installes sur l'iPhone depuis Safari. Pas d'App Store, pas de Mac, pas de serveur.

## Ce que fait l'app

| Onglet | Fonctions |
|---|---|
| **Albums** | Grille de ta bibliothèque Spotify · recherche (titre, artiste, année, tag) · tri · filtre par tags (ET / OU) · filtre « Non tagués » · sélection multiple pour taguer en masse |
| **Fiche album** | Ajouter / retirer des tags · créer un tag à la volée · suggestions en un geste · **▶ Ouvrir dans Spotify** · lecture sur un appareil Spotify Connect |
| **Tags** | Tags groupés par catégorie, avec le nombre d'albums · bouton « Organiser » : renommer, couleur, changer de catégorie, réordonner, fusionner, supprimer |
| **Trier** | Fait défiler les albums sans tag, un par un, avec des suggestions : idéal pour le premier tri |
| **Réglages** | Connexion Spotify · synchronisation · clé Last.fm · export / import JSON · mode démo |

**Suggestions** = tags déjà posés sur d'autres albums du même artiste + tags souvent associés + genres Spotify des artistes + tags Last.fm (si tu ajoutes une clé) + décennie.

---

## Étape 0 : prérequis

- **Spotify Premium** sur ton compte : obligatoire depuis 2026 pour créer une app développeur.
- Un compte **GitHub** (gratuit) pour héberger l'app en HTTPS.
- Sur PC : **Python 3** (pour le serveur local) ou n'importe quel serveur statique, et **Git**.

## Étape 1 : tester tout de suite sur PC (sans Spotify)

```bash
cd crate
python -m http.server 8000 --bind 127.0.0.1
```
Ouvre **http://127.0.0.1:8000/** (et non `localhost`, que Spotify refuse) → Réglages → **Charger la démo**.

## Étape 2 : créer l'app Spotify (5 min)

1. Va sur https://developer.spotify.com/dashboard → **Create app**.
2. Nom : `Crate` · API : coche **Web API**.
3. **Redirect URIs** : ajoute les deux adresses, *avec le slash final* :
   - `http://127.0.0.1:8000/` (développement sur PC)
   - `https://TON-PSEUDO.github.io/crate/` (iPhone)
4. Enregistre, puis copie le **Client ID**. Le Client Secret ne sert à rien ici : ne le mets jamais dans l'app.
5. Si la connexion est refusée, ajoute ton e-mail Spotify dans **User Management**.

Sur PC : Réglages → colle le Client ID → **Se connecter à Spotify** → **Synchroniser mes albums**.

## Étape 3 : mettre en ligne (GitHub Pages)

```bash
cd crate
git init && git add . && git commit -m "Crate v1"
git branch -M main
git remote add origin https://github.com/TON-PSEUDO/crate.git
git push -u origin main
```
Sur GitHub, dans le dépôt : **Settings → Pages → Source : Deploy from a branch → main / (root)**. Au bout d'une minute environ, l'app est servie à `https://TON-PSEUDO.github.io/crate/`.

> Le Client ID n'est pas un secret : le dépôt peut rester public. Il n'est d'ailleurs pas dans le code, tu le saisis dans l'app.

## Étape 4 : installer sur l'iPhone 15

1. Ouvre `https://TON-PSEUDO.github.io/crate/` dans **Safari**.
2. Bouton **Partager** → **Sur l'écran d'accueil** → Ajouter.
3. Lance **Crate** depuis l'icône, **puis seulement** saisis le Client ID, connecte-toi et synchronise.
   ⚠️ Sur iOS, l'app installée et Safari ont des stockages séparés : ce que tu fais dans Safari n'apparaît pas dans l'app.
4. « Ouvrir dans Spotify » bascule directement dans l'app Spotify (iOS peut demander une confirmation la première fois).

## Utilisation au quotidien

- **Après avoir ajouté des albums dans Spotify** : Réglages → Synchroniser. Tes tags ne sont jamais touchés.
- **Sauvegarde** : Réglages → Exporter → enregistre dans Fichiers / iCloud Drive. Pour passer des tags du PC à l'iPhone (ou l'inverse), exporte d'un côté et importe de l'autre.
- **Reconnexion** : Spotify impose une nouvelle connexion tous les 6 mois. L'app affiche le délai restant et te redemande de te connecter quand il le faut.

## Mettre à jour l'app

Modifie le code sur PC, teste sur `127.0.0.1:8000`, puis `git push`. Incrémente `VERSION` dans `sw.js` pour forcer la mise à jour sur l'iPhone. La nouvelle version arrive à l'ouverture suivante de l'app (parfois la deuxième).

## Structure

```
index.html            coquille de l'app
css/app.css           styles (mobile d'abord, mode sombre)
js/app.js             interface, état, actions
js/auth.js            connexion Spotify (OAuth PKCE)
js/api.js             appels Spotify + Last.fm
js/db.js              stockage local IndexedDB
js/suggest.js         moteur de suggestions
js/demo.js            données de démo
sw.js                 service worker (hors ligne)
manifest.webmanifest  installation PWA
docs/CONCEPTION.md    choix d'architecture et feuille de route
```

## Dépannage

| Symptôme | Cause probable |
|---|---|
| `INVALID_CLIENT: Invalid redirect URI` | L'URI déclarée dans le dashboard ne correspond pas exactement (slash final, `localhost` au lieu de `127.0.0.1`, http/https) |
| « Connexion refusée » / 403 | Compte non Premium, ou e-mail absent de User Management |
| Aucun genre suggéré | Spotify ne renvoie pas de genre pour tous les artistes : ajoute une clé Last.fm |
| « Aucun appareil disponible » | Ouvre Spotify sur un appareil, ou utilise « Ouvrir dans Spotify » |
| Les tags ont disparu sur iPhone | Données effacées par iOS (rare pour une app installée) : réimporte ta dernière sauvegarde |
