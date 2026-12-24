# Studio Kanji (projet `ipadkanji`)

PWA pour apprendre les kanji sur iPad/iPhone, en français. Version actuelle : **v2.29** (affichée « v2.9 » dans l’app, `APP_VERSION`).
Hébergement : Cloudflare Worker `ipadkanji` (fichiers statiques du dossier `public/`, adresse `https://ipadkanji.konutzdev.workers.dev`) + Cloudflare Worker `ipadkanji-api` (dossier `api/`, KV pour comptes, synchro, amis).
**Déploiement automatique (Workers Builds)** : chaque envoi sur la branche `main` de GitHub redéploie les deux Workers (`wrangler.jsonc` à la racine pour le site, `api/wrangler.jsonc` pour l'API, dossier racine « api » côté Cloudflare). Plus de zip à envoyer à la main.
Adresse du Worker utilisée par le client : `https://ipadkanji-api.konutzdev.workers.dev`.

## Arborescence
- `public/index.html` : TOUT le client (≈5 Mo : CSS, JS, données `DATA` de 2211 kanji avec tracés SVG, police et images en base64). Cinq-six lignes énormes contiennent les données : ne jamais ouvrir le fichier en entier, utiliser `grep -n` et `sed -n 'A,Bp'`. Le code est dans des blocs `/* ---------- titre ---------- */` (≈49), repérables avec `grep -n "^/\* ----------" public/index.html`.
- `public/sw.js` : service worker. **Changer le nom du cache `studio-kanji-vX.Y` à chaque livraison**, sinon l'iPad garde l'ancienne version.
- `public/manifest.webmanifest`, `public/icon*.png` (icône tanuki, aussi en base64 dans les balises `<link>` lignes 8-9 de index.html).
- `public/img/tanuki-{bienvenue,courage,victoire}.webp` : mascotte, bandes de 3 images (animation CSS `.tnk`, `tanuki(k,cls)` ; en fin de série un MutationObserver ajoute victoire si sans-faute, sinon courage). Listées dans `ASSETS` de `sw.js`.
- `api/worker.js` : Worker (routes : /register, /login, /data (synchro), /delete, /profile, /friends…). Inchangé = pas à redéployer ; modifié = coller le contenu dans Cloudflare (Edit code > Deploy).
- `LISEZMOI.txt` : instructions de déploiement pour l'utilisateur.

## Principes de l'app (dans index.html)
- État : `store` (+ `save()`, `bump()` pour objectif du jour/série). Compte : `acct`, `accSave()`, `apiCall(path,method,body,auth)`, `cloudSync()` (fusion par horodatages `t`).
- Routeur par hash dans `route()` : `#accueil`, `#grammaire`, `#trous`, `#composer`, `#lecon`, `#amis`, `#compte`… `setBar(barMain('x'))` pour la barre du haut.
- `focusify(exit)` : enveloppe les écrans d'exercice pour passer en plein écran (`.rev.fit`) avec bouton X.
- Données kanji : `DATA.kanji[]` (`c`, `l` niveau, `ex` exemples `[mot, lecture, français]`, `cp` composants, tracés). Alias `K`, `KL`.
- Grammaire : `GRAM` (leçons), `GEX` (exercices), `gmQ/gmTiles/gmCheck/gmEnd/gmExplain` (blocs façon Duolingo, panneau `fbShow`, animation `gmFlip`).
- Écriture : `judge()` → `score()` (points alignés, forme décalée, puis `chamfer()` ; sens vérifié ; tolérance `tolK()` selon `store.set.tol` 0 souple / 1 normale / 2 exigeante).
- Mots-clés uniques : `kwOf(k)` (premier sens de `k.fr`, sauf exceptions dans la table `KWO`, ~576 entrées ; chaque mot-clé est unique sur les 2211 kanji — vérifier l’unicité si on en modifie). Rappel mot-clé → kanji : quiz `qz.type==='rappel'` (route `#rappel`), file de répétition séparée `store.rp` (`rpSrs`, `rpPool` = kanji déjà rencontrés dans `store.prog`), fusionnée à la synchro.
- Associer (route `#associer`) : mot français sur une carte, 4 tuiles japonaises qui se renouvellent (`asWords`, `asStart`, `asTap`, état `as`, clics via `data-as`), séries de 12 mots par niveau ou « Mes kanji ».
- Leçon de 5 min : `lsMakeSteps()` génère 12 étapes (types `kr`, `img`, `mp` paires emoji, `bd`, `pt`, `fm`, `rd`), rendu dans `lsDraw()`, clics via `data-ls`.
- Amis : `amisPage()`, `friendsPush()`, `mySum()`, clics via `data-fr` ; lien d'invitation `#ami=CODE`.
- Thèmes clair/sombre via variables CSS (`--green-soft`, `--red-soft`, `--surface`, `--line`, `--accent`…). Respecter `prefers-reduced-motion`.
- iPad : pas de zoom (viewport verrouillé), pas de sélection de texte, priorité au stylet (zones de dessin), pas de débordement horizontal (`min-width:0` sur les grilles).

## Vérifications avant livraison
1. Syntaxe : extraire le plus gros `<script>` de `index.html` dans un fichier et lancer `node --check`.
2. Tester avec Playwright/Chromium (iPad 1180×820 et iPhone 390×780). Au premier lancement une fenêtre d'accueil `.wl` bloque les clics : la retirer dans les tests (`document.querySelectorAll('.wl').forEach(e=>e.remove())`).
3. Worker : tester avec un KV simulé (Map) ; les appels réseau du client peuvent être interceptés avec `page.route(API+'/**')`.
4. Incrémenter le cache dans `sw.js`, puis envoyer sur `main` (avec l'accord de l'utilisateur) : Cloudflare déploie tout seul. Vérifier ensuite le statut du déploiement (check run GitHub) et la date de modification des Workers.
5. `wrangler deploy --dry-run` (dans la racine et dans `api/`) valide les configurations sans rien déployer.

## Contexte
Application personnelle, développée avec Claude ; l'utilisateur parle français, les messages et textes de l'app sont en français. Le réseau (pip/npm) peut être coupé dans l'environnement de travail.
