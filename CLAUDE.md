@AGENTS.md

# Arbres Connectés — règles du dépôt

Projet de l'AMEPE (Région de Nouakchott, YCAF 2.1) : suivi des arbres plantés dans les collèges.
Cahier des charges : `docs/CAHIER_DES_CHARGES.md`. Architecture : `docs/ARCHITECTURE.md`.

## Pile technique (ne pas changer sans décision)
- Next.js 16 (App Router, TypeScript strict) — UNE application : console `/admin`, PWA `/app`, site public `/`.
- PostgreSQL + Drizzle ORM (`src/db/schema.ts`). Migrations : `npm run db:generate` puis `npm run db:migrate`.
- Tailwind CSS 4. Polices auto-hébergées : Poppins (latin) + Tajawal (arabe).
- Cartes : Leaflet / react-leaflet (fond OpenStreetMap).
- Alertes : `scripts/run-alerts.ts` (cron toutes les 10 min) → WhatsApp (WAHA), push web, e-mail.

## Règles impératives
1. **Arabe ET français partout.** Aucun texte en dur dans les composants : tout passe par un dictionnaire
   `src/lib/i18n/dict/<zone>.ts` déclaré avec `defineDict` (clés identiques FR/AR, vérifiées à la compilation).
   L'arabe s'affiche en RTL (`dir` posé dans `src/app/layout.tsx`) : utiliser les classes logiques
   Tailwind (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) et jamais `ml-/mr-/left-/right-`.
2. **Sécurité.** Chaque page, action serveur (`"use server"`) et route de la console commence par
   `requireStaff(rôle)` ; chaque action collégien par `requireStudent()`. Un membre « team » ne voit et ne modifie
   que ses collèges (`canAccessSchool` / `schoolFilter`). Valider toutes les entrées avec `zod`.
   Toute création/modification/suppression appelle `audit()`.
3. **Une seule source de vérité pour l'état d'un arbre** : `getTreeStates()` (`src/lib/trees.ts`) et les règles pures
   de `src/lib/domain/watering.ts`. Ne jamais recalculer « en retard / à arroser » ailleurs.
4. **Vie privée des collégiens** : hors console, n'afficher que `publicName()` (prénom + initiale). Jamais de numéro.
5. **Heure serveur** pour les arrosages (`acceptedWateringTime` pour le hors-ligne).
6. **Photos** : toujours via `savePhoto()` (compression + suppression des métadonnées).
7. Les paramètres réglables passent par `getSettings()` — pas de seuil en dur.
8. Simplicité : pas de dépendance nouvelle sans nécessité claire. Code commenté en français.

## Vérifications avant chaque commit
`npm run typecheck && npm run lint && npm test && npx next build`
