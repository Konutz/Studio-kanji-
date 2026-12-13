# Studio Kanji

Application web (PWA) pour apprendre les kanji en français, pensée pour l'iPad et le stylet.

- `public/` : l'application (un seul `index.html`, service worker, icônes).
- `api/` : serveur des comptes, de la synchronisation et des amis (Cloudflare Worker + KV).

## Mise en ligne

Chaque envoi sur la branche `main` est déployé automatiquement par Cloudflare (Workers Builds) :
- site : Worker `ipadkanji` (`wrangler.jsonc` à la racine) ;
- API : Worker `ipadkanji-api` (`api/wrangler.jsonc`, dossier racine `api`).
