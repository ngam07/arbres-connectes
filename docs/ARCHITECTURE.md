# Architecture

```
src/
  app/
    (public)/          Site public : accueil, carte, collège, arbre        → owner : public
    admin/             Console admin (login + modules)                      → owner : admin
    app/               PWA collégien (login, mes arbres, scan, arrosage)    → owner : pwa
    t/[token]/         Cible des QR codes → redirige vers la PWA            → owner : pwa
    api/               Routes HTTP (cron alertes, push, exports, QR PDF)
    photos/[...path]/  Service des photos
  db/                  Schéma Drizzle + connexion
  lib/
    auth/              Sessions en base, connexion, verrouillage, DAL (requireStaff / requireStudent)
    domain/            Règles pures testées : arrosage, saisons, placement carte
    i18n/              Dictionnaires FR/AR (un fichier par zone : admin, app, public, alerts)
    alerts/            Moteur d'alertes + canaux (WAHA, push, e-mail)
    trees.ts           getTreeStates() : état calculé de chaque arbre (source unique)
scripts/               seed, run-alerts (cron), sauvegarde
deploy/                Dockerfile, docker-compose (app + postgres + waha), cron, sauvegarde
```

## Flux principaux
1. **Création** (console) : collège → espèce → arbres (unitaire ou en lot) → QR PDF → collégiens + parrainages.
2. **Arrosage** : le collégien scanne le QR (`/t/<jeton secret>`) → fiche arbre dans la PWA → le serveur vérifie :
   session collégien, parrain actif de l'arbre, jeton QR, `canWater()` → enregistre avec l'heure serveur.
3. **Alertes** (`scripts/run-alerts.ts`, toutes les 10 min) : `getTreeStates()` → ouvre / ferme les alertes
   (index unique « une alerte ouverte par type et cible ») → envoie chaque étape une seule fois (table `deliveries`,
   clé unique) → un échec est journalisé et remonte dans la console.

## Choix techniques
- **Next.js + TypeScript** : un seul langage, une seule application à déployer, documentation abondante.
- **PostgreSQL + Drizzle** : SQL lisible, migrations versionnées.
- **Sessions en base** (cookie = jeton aléatoire, hash SHA-256 en base) : révocables à tout moment.
- **WAHA** (auto-hébergé) pour WhatsApp, **Web Push** (VAPID) pour l'application, **SMTP** pour le résumé hebdomadaire.
- **Duplicable** : villes et collèges en base, tous les seuils dans `settings`, aucun nom de lieu en dur.
