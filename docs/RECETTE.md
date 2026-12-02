# Recette fonctionnelle indépendante — Arbres Connectés

- **Date** : 2 décembre 2026 (soir, heure de Nouakchott = UTC).
- **Version testée** : branche `audit/recette` = `main` avec les 5 parties fusionnées (`8617a62`), puis le correctif `238dc56` (voir REC-01).
- **Méthode** : tout a été **exécuté**, rien n'a été validé par simple lecture du code. Le parcours terrain du cahier des charges est
  rejoué dans un vrai Chrome (Playwright, mobile 390×844 pour la PWA, 1360×900 pour la console), contre une base **vide**
  (`arbres_recette`), un serveur de production (`next build && next start -p 3300`) et un **faux WAHA** (port 3301) qui enregistre
  chaque `POST /api/sendText` et répond 500 aux numéros choisis.
- **Script** : `tests/e2e/recette.e2e.ts` (phases 0 à 13, relançable : la phase 0 vide la base).
  `npx tsx tests/e2e/recette.e2e.ts` · `PHASES=7,8 npx tsx tests/e2e/recette.e2e.ts`.
- **Faire avancer le temps** : le moteur est lancé par `npm run alerts:run` avec une horloge simulée
  (`FAKE_NOW=<date> NODE_OPTIONS=--import /tmp/fakeclock/fake.mjs`, 10 lignes qui décalent `Date`). Avantage sur le recul des dates en
  base : l'échéance d'un arbre ne change pas, on observe donc la vraie progression vert → orange → rouge d'une même alerte.
  Le recul des dates en base est utilisé pour l'état « réel » (tableau de bord, photo du mois).
- **Preuves** : résultat de chaque contrôle (commande, lignes en base, textes WhatsApp) dans `docs/recette-resultats.json` ;
  captures dans `/tmp/shots-recette/` (examinées une à une) ; messages WhatsApp bruts dans `/tmp/fakewaha/messages.json`.
- **Bilan final** : 68 contrôles exécutés (plus 1 ligne d'information). 64 conformes, 4 non conformes : 10.2 (REC-02), 12.6 (REC-03), 13.1 (REC-04) et 11.1 « arabe partout » (REC-07, REC-08).
  REC-01 était bloquant pour l'arrosage par l'équipe : je l'ai corrigé (1 ligne), puis vérifié en relançant toute la recette.
  Vérifications du dépôt : `typecheck` OK, `lint` 0 erreur, `npm test` 35 réussis (21 ignorés : ils demandent une base `*test*`), `next build` OK.

Légende : **C** = Conforme · **P** = Partiel · **NC** = Non conforme · **NT** = Non testé (impossible dans cet environnement).

---

## 1. Tableau de conformité (cahier des charges → preuve)

### Partie 1 — Console admin

| Exigence | Verdict | Preuve (contrôle · résultat observé) |
|---|---|---|
| Collège : nom FR/AR + GPS obligatoires | C | 2.2 : lat 95 → « Certaines valeurs sont invalides » ; GPS vide → refus ; `schools` = 0 |
| GPS incohérent refusé | C | 2.1 : Paris → « Position incohérente : le collège est à 3799 km du centre de Nouakchott (maximum 60 km) » ; `schools` = 0 |
| Collège rattaché à une ville | C | 2.3 : sélecteur `cityId` ; `schools.city_id` → Nouakchott |
| Fiche espèce : eau, fréquences chaude/fraîche, CO₂ | C | 2.4 : Acacia affichée 8 L / 3 j / 5 j / 15 kg ; modifiée (fraîche 5→4, chaude 3→2) en base ; `audit_log` species/update |
| Valeurs de l'espèce préremplies dans chaque nouvel arbre | C | 3.1 : après modification de l'espèce, le formulaire propose eau 8, chaude 2, fraîche 4 |
| Arbre : collège en liste, ID et date automatiques, arrosage modifiable | C | 3.1 : liste des 2 collèges ; eau passée à 9 → `trees.water_liters=9` ; `planted_at` = heure de création ; aucun champ ID/date à saisir |
| Champs obligatoires (collège, espèce, arrosage) | C | 3.2 : eau vide (attribut `required` retiré) → refus serveur, aucun arbre créé |
| QR code imprimable par arbre (jeton secret) | C | 3.5 : PDF unitaire rasterisé (pdftoppm) puis **décodé** (zxing) = `http://localhost:3300/t/<jeton de 32 caractères>` ; PDF refusé sans session (307) |
| Création en lot + planche de QR | C | 3.3 / 3.4 : lot de 10 → 10 jetons distincts ; planche PDF de 1 page, **10/10 QR décodés**, tous = `/t/<jeton>` du bon arbre ; ouvert sans session → connexion puis retour sur `/t/<jeton>` |
| Arbre mort (avec photo) / remplacé : parrains repris, historique conservé | C | 8.4 : sans photo → reste `alive` ; avec photo → `dead`, puis remplacement : nouvel arbre #13 `replaces_tree_id=2`, parrains 1 et 2 repris, anciens parrainages clos, historique de l'ancien conservé (1 arrosage, 2 photos) |
| Parrain : l'admin crée le compte puis choisit l'arbre ; plusieurs parrains par arbre | C | 4.2 / 4.4 : 4 collégiens ; S1 et S2 sur le même arbre AC-0002 ; un arbre d'un autre collège n'est pas proposé |
| Numéro WhatsApp obligatoire, invalide et doublon refusés | C | 4.1 : « 12ab5678 » et « 123 » → « Numéro WhatsApp invalide » ; champ vide bloqué. 4.3 : « +222-3600-0011 » (même numéro écrit autrement) → « déjà utilisé » |
| Code envoyé par WhatsApp (FR + AR) | C | 4.2 : faux WAHA, `chatId=22236000011@c.us`, en-tête `X-Api-Key: test`, code présent, français puis arabe (arabe en premier pour un collégien arabophone) ; `deliveries` = sent |
| Alerte « arbre sans parrain » | C | 7.0 : 8 alertes `no_sponsor` = 8 arbres vivants sans parrain (SQL), aucun WhatsApp ; 8.10 : liste visible dans la console |
| Code perdu : réinitialisation en un clic | C | 8.6 : nouveau code reçu par WhatsApp ; l'ancienne session du téléphone est renvoyée vers `/app/login` ; le nouveau code fonctionne |
| Vacances : affectation temporaire à un autre parrain **ou à un membre de l'équipe** | P | 8.5 : parrainage temporaire vers S1 (du 2 au 12 déc. inclus), visible dans sa PWA avec la mention « temporaire ». **On ne peut pas choisir un membre de l'équipe** : seuls des collégiens sont proposés. L'équipe peut seulement arroser depuis la fiche (8.3) ; elle ne reçoit pas les rappels (REC-05) |
| Suivi : historique des arrosages et des photos, croissance, alertes en cours | C | 8.2 : fiche avec parrains, historique, photos, courbe (svg) 35 → 48 cm ; page Alertes |
| Liste des collégiens qui ne reçoivent pas les notifications | C | 8.10 (`/admin/deliveries`) : « Fatou Ba — WhatsApp en échec depuis le 7 déc. 2026 (3 échecs) » + « Application non activée » pour les autres |
| Résumé hebdomadaire à l'admin | P | 7.7 : un seul WhatsApp le lundi (`weekly:2026-W50`), malgré plusieurs exécutions ce jour-là : « 0 rouge, 0 orange, 1 photos manquantes, 8 sans parrain, 2 envois échoués ». **E-mail non testé** (pas de SMTP) |
| Exports Excel et PDF | C | 8.9 : 4 fichiers xlsx ouverts avec ExcelJS, nombre de lignes = base (arbres 13/13, arrosages, photos, parrains), ni code ni hash ; rapport PDF converti en texte : chiffres clés cohérents |
| Compte principal + sous-utilisateurs | C | 2.5 : membre « team » créé dans la console, limité au collège A (`staff_schools=[1]`) |
| Mots de passe chiffrés | C | 1.1 / 2.5 : bcrypt `$2b$12$` |
| Blocage après plusieurs échecs | C | 8.11 : 5 essais → « Compte bloqué 15 minutes » ; le bon mot de passe est refusé pendant le blocage |
| Journal (qui a créé / modifié / supprimé quoi) | C | 8.8 : `audit_log` contient school, species, tree (create, create_batch, declare_dead, replace), student, sponsorship, settings, watering, staff… Lisible dans la console (codes bruts : REC-07) |
| Sauvegarde quotidienne de la base | P | `deploy/backup.sh now` lancé à la main : `db_….dump` + `photos_….tar.gz`, restauration dans une base vierge = mêmes nombres de lignes (13 arbres, 7 arrosages, 71 lignes d'audit). La planification Docker (cron 02:30) n'a pas été testée |
| Membre « team » : uniquement ses collèges | C | 9.1 : aucune trace du collège B sur 7 écrans ; 9.2 : URL forgées (fiche arbre/collège/collégien B, QR PDF B, exports) → 404 ou redirection ; 9.3 : actions serveur forgées (arrosage d'un arbre B, collégien créé dans B, parrainage d'un arbre B) → refusées, 0 ligne en base |

### Partie 2 — Application parrain (PWA)

| Exigence | Verdict | Preuve |
|---|---|---|
| Connexion avec le code, voit ses arbres | C | 5.1 : mauvais code → « Numéro ou code incorrect » ; numéro à 8 chiffres + code → 1 arbre affiché, couleur = calcul SQL indépendant (vert) |
| Avant d'arroser : dernier arrosage, quand, par qui | C | 5.3 / 5.4 : « Dernier arrosage : aujourd'hui à 21 h 38 par Aminata D. » |
| Calcul à chaque scan (anti-surarrosage) | C | 5.3 : le 2ᵉ parrain est bloqué : « Déjà arrosé aujourd'hui à 21 h 38 par Aminata D. — Prochain arrosage possible : le 6 déc. 2026 à 15 h 38 » ; API forcée → 409 `too_soon` ; 1 seul arrosage en base |
| Arrosage enregistré, photo facultative | C | 5.2 : arrosage avec photo → `data-state=ok`, ligne `waterings` |
| Seuls les parrains, scan obligatoire | C | 5.5 : non-parrain → « Cet arbre n'est pas le vôtre » ; API → 403 `not_sponsor`. 5.4 : fiche ouverte sans scan → aucun bouton « J'ai arrosé » |
| Heure du serveur | C | 5.2 : `watered_at` = heure serveur. 12.7 : heure du téléphone dans 5 jours → ignorée (heure serveur) ; heure −2 h (hors-ligne) → retenue et marquée `offline=true` |
| Hors-ligne : gardé, envoyé au retour, sans doublon | C | 5.6 : réseau coupé → « Pas de réseau : l'arrosage est gardé dans le téléphone » (`queued`), 0 ligne en base ; réseau rétabli → **1 seule** ligne. 12.1 : double-clic → 1 arrosage. 12.2 : 5 requêtes simultanées → 1 × 200 et 4 × 409, 1 ligne |
| Photo mensuelle + hauteur ; doublon refusé | C | 6.1 : 5 cm → « Hauteur entre 10 et 1500 cm » ; 48 cm → `monthly_photos 2026-12`. 6.2 : « La photo de ce mois est déjà faite pour cet arbre », toujours 1 ligne |
| Rappel en début de mois, relance si manquante | C | 7.4 / 7.5 : rappel (jour 1), relance (jour 7), puis admin (jour réglé dans les paramètres) pour AC-0003 |
| Photos compressées automatiquement | C | 5.2 / 6.1 : JPEG 3000×4000 avec EXIF (marque, modèle, auteur) → WebP 960×1280, **sans EXIF** |
| Quantité d'eau préremplie acceptée | NC | 12.6 : un arbre réglé à 60 L dans la console ne peut pas être arrosé depuis la PWA sans changer la quantité (REC-03) |
| Reçoit les notifications de l'application (push) | NT | Clés VAPID configurées, bouton « Activer les notifications » présent ; aucun service push dans Chrome sans interface graphique. Le moteur saute le push des collégiens non abonnés : vérifié dans le code, pas à l'exécution |

### Partie 3 — Site public

| Exigence | Verdict | Preuve |
|---|---|---|
| Carte de Nouakchott avec les collèges ; arbres autour | P | 10.2 : 2 collèges ; en zoomant sur le collège A, 12 points pour 12 arbres. **Les points sont bleus** (couleur par défaut de Leaflet `#3388ff`) au lieu de vert/orange/rouge (REC-02). Fond OpenStreetMap non chargé ici (pas d'accès Internet), ce n'est pas un défaut de l'application |
| Indicateurs : arbres, croissance, arrosages, CO₂, survie | C | 10.3 : SQL indépendant = 13 plantés, 12 vivants, survie 92 %, 7 arrosages, 67 L, CO₂ 3,9 kg ; les mêmes valeurs (arrondies) sont sur l'accueil |
| Couleur d'état identique partout | P | 10.4 : fiche publique = SQL pour 5 arbres (vert/rouge) ; 5.1 : PWA = SQL ; 8.7 : console et site changent ensemble quand le réglage change. **Sauf les points de la carte** (REC-02) |
| Jamais le nom complet des collégiens, jamais de numéro | C | 10.1 : 6 pages × FR/AR × mobile/ordinateur, HTML brut contrôlé : aucun nom de famille, aucun numéro (8 ou 11 chiffres). 12.3 : collégienne au nom arabe → « عائشة ب. » seulement |
| FR et AR (dir=rtl), mobile et ordinateur | C | 10.1 : `dir` correct partout, aucun débordement horizontal (0 px) ; captures examinées |

### Système d'alertes (exécuté avec l'horloge simulée)

| Exigence | Verdict | Preuve |
|---|---|---|
| L'heure d'arroser → parrains, WhatsApp | C | 7.2 : 7 déc. 07:08 → 1 message à S1 et 1 à S2 ; **3 exécutions → toujours 1** (`deliveries alert:11:step:1:student:1/2`) |
| Retard → relance aux parrains | C | 7.3 : 7 déc. 10:08 (13 h de retard) → 1 relance chacun, 1 seule après 2 exécutions |
| Retard prolongé → admin | C | 7.5 : 9 déc. → un message groupé à l'admin et un au membre de l'équipe du collège A ; 1 seul après 2 exécutions. Le collège B n'est pas envoyé à l'équipe A |
| Photo manquante → parrains puis admin | C | 7.4 / 7.5 : rappel, relance puis ligne « Photo du mois manquante : arbre AC-0003 » dans le message admin |
| Arbre sans parrain → console | C | 7.0 / 8.10 |
| Parrain qui ne reçoit plus → console (+ admin) | C | 7.4 : faux WAHA en 500 pour S3 → 3 échecs enregistrés (`http_500`), `whatsapp_fail_count=3`, alerte `delivery_failed` ; l'admin reçoit « Fatou B. … ne reçoit plus les messages WhatsApp (3 échecs) » |
| Jamais envoyé deux fois | C | 7.2 / 7.3 / 7.5 / 7.7 : chaque envoi est réservé dans `deliveries` (clé unique) ; aucune exécution répétée ne crée de doublon |
| Une alerte reste ouverte jusqu'à résolution | C | 7.6 : après un arrosage, `watering_due/late/critical` → `resolved` (« watered »), aucun nouveau message |
| Échec d'envoi enregistré et visible dans la console | C | 7.4 / 8.10 : `deliveries` en « Échec » avec l'erreur, page Notifications |
| Délais réglables dans la console | C | 8.7 : `lateAfterHours` 12 → 4 dans Paramètres → l'arbre passe de « En bonne santé » à « Arrosage en retard » (console et site) ; 7.1 : heures calmes ; 7.5 : jour d'alerte photo admin |
| Heures calmes | C | 7.1 : pendant les heures calmes → alerte ouverte, `postponed=6`, 0 message aux parrains ; envoyé au passage suivant hors heures calmes (7.2) |
| FR + AR, prénom seulement, aucun numéro d'autrui | C | 7.8 : 20 messages contrôlés : arabe présent, aucun « prénom nom », aucun numéro d'un autre collégien. Les messages admin utilisent « Fatou B. » |

### Langue arabe (point 11 du scénario)

| Exigence | Verdict | Preuve |
|---|---|---|
| Arabe partout, de droite à gauche | P | 11.1 : 34 écrans (21 console, 6 PWA, 7 public), tous en `dir=rtl`, aucune clé brute dans l'interface, aucune classe `ml-/mr-/left-/right-` (11.2). Restent en français ou en anglais : le **Journal** (codes `login`, `staff`, `export`, clés `waterLiters`, `lateAfterHours`… — REC-07), et la **page 404** en anglais (« This page could not be found » — REC-08). « Français » (bouton de langue), noms propres et noms d'espèces sont normaux |

---

## 2. Anomalies

| ID | Gravité | Titre |
|---|---|---|
| REC-01 | **Bloquante** (corrigée, commit `238dc56`) | Arrosage par l'équipe impossible depuis la fiche arbre |
| REC-02 | **Majeure** | Points des arbres en bleu sur la carte publique (pas de couleur d'état) |
| REC-03 | Mineure | PWA : quantité préremplie refusée si l'arbre est réglé au-delà de 50 L |
| REC-04 | Mineure | Limite de connexion par IP contournable avec l'en-tête X-Forwarded-For |
| REC-05 | Mineure | Vacances : pas d'affectation temporaire à un membre de l'équipe |
| REC-06 | Mineure | Ordre des mots arabe/latin cassé : « !Fatou مرحبا », « Fatou » / « B. » sur deux lignes |
| REC-07 | Mineure | Journal d'audit en codes bruts (non traduits, illisibles en arabe) |
| REC-08 | Mineure | Page 404 en anglais, dans les deux langues |
| REC-09 | Mineure | Petites imperfections de texte et de mise en page |

### REC-01 — Arrosage par l'équipe impossible (Bloquante, corrigée)
- **Étapes** : console → fiche d'un arbre vivant → « Enregistrer un arrosage (équipe) » avec la quantité préremplie (10 L).
- **Attendu** : arrosage enregistré.
- **Observé (avant correctif)** : rien ne se passe, aucune requête envoyée. Le navigateur refuse la valeur :
  `validity.stepMismatch=true`, « The two nearest valid values are 9.6 and 10.1 ». Avec `min="0.1" step="0.5"`, seules
  0,1 / 0,6 / … / 10,1 sont acceptées, donc **aucune quantité entière**. Preuve : contrôles 8.3, 9.3 et 12.6 KO
  (`/tmp/recette-results-avant-correctif.json`), 0 ligne `waterings` avec `staff_id`.
- **Fichier** : `src/components/admin/StaffWateringForm.tsx`.
- **Correction appliquée** (1 ligne, commit séparé `238dc56`) : `step="any"`, comme les autres champs de litres de la console.
  Après relance : 8.3 « Arrosage enregistré », `waterings.staff_id=1` ; 9.3 : un arbre B forgé est bien refusé (« Élément introuvable »).

### REC-02 — Arbres en bleu sur la carte publique (Majeure)
- **Étapes** : `/carte` → « Collège affiché : Collège Recette A ».
- **Attendu** : points vert / orange / rouge / gris, comme la légende et comme partout ailleurs (« identique partout » dans le cahier des charges).
- **Observé** : les 12 points sont bleus (fond et contour `rgb(51,136,255)`, couleur par défaut de Leaflet). Un arbre rouge (AC-0007)
  est aussi bleu. Capture `10-public-carte-college-A.png`, contrôle 10.2. Les classes `tree-dot tree-<état>` ne sont pas posées sur les
  `<path>` (l'attribut `class` ne contient que `leaflet-interactive`), donc les règles `.pub .tree-green { fill: … }` ne s'appliquent jamais.
  La carte de l'accueil est concernée aussi.
- **Fichier** : `src/components/public/PublicMap.tsx` (l. 112-113), `src/app/(public)/public.css` (l. 45-48).
- **Correction proposée** : donner les couleurs directement à Leaflet, par exemple
  `pathOptions={{ color: "#fff", weight: 1.5, fillColor: HEX[t.health], fillOpacity: 1 }}` avec une table des 4 couleurs de
  `globals.css`. Les variables CSS ne marchent pas dans les attributs SVG, il faut donc partager une constante, pas `var(--green)`.

### REC-03 — PWA : arbre réglé au-delà de 50 L (Mineure)
- **Étapes** : console → arbre réglé à 60 L (la console accepte jusqu'à 1000 L) → le parrain scanne → « J'ai arrosé ».
- **Observé** : « Quantité entre 0,5 et 50 litres », il faut corriger la quantité à la main ; 0 arrosage (12.6). Le serveur refuse lui aussi plus de 50 L.
  Pour 7,3 L, le champ est marqué invalide par le navigateur mais l'envoi passe (`noValidate`) : sans conséquence.
- **Fichiers** : `src/components/app/WaterForm.tsx` (l. 79 et 150), `src/lib/watering-service.ts` (`max(50)`), limite de la console dans `trees/actions.ts`.
- **Correction proposée** : une seule borne partagée (dans les paramètres ou une constante) utilisée par la console, la PWA et le service, et `step="any"`.

### REC-04 — Limite de connexion par IP contournable (Mineure, sécurité)
- **Étapes** : 25 essais de connexion en changeant l'en-tête `X-Forwarded-For` à chaque fois (13.1).
- **Observé** : aucun refus (la limite est de 20 par 15 min et par IP), une clé `rate_limits` par fausse IP. `clientIp()` prend la
  **première** valeur de l'en-tête, celle que choisit le client, et Nginx (`deploy/nginx.example.conf`) ajoute l'IP réelle à la fin
  avec `$proxy_add_x_forwarded_for`. Le blocage par compte (5 essais → 15 min) reste efficace (8.11).
- **Fichiers** : `src/lib/auth/rate-limit.ts`, `deploy/nginx.example.conf` (l. 51).
- **Correction proposée** : lire `X-Real-IP` (posé par Nginx avec `$remote_addr`), ou la **dernière** valeur de `X-Forwarded-For`.

### REC-05 — Vacances : pas d'affectation à un membre de l'équipe (Mineure)
- **Attendu** (cahier des charges) : « affectation temporaire d'un arbre à un autre parrain **ou à un membre de l'équipe** ».
- **Observé** : la liste des remplaçants ne contient que des collégiens (8.5). L'équipe peut arroser depuis la fiche, mais ne reçoit ni
  « heure d'arroser » ni relance pendant les vacances (elle n'est prévenue qu'au rouge).
- **Fichiers** : `src/app/admin/(console)/students/[id]/page.tsx` (formulaire `temp-form`), `students/actions.ts`, moteur d'alertes.
- **Correction proposée** : à décider avec l'AMEPE. Soit un parrainage temporaire `staff_id`, soit écrire dans le cahier des charges que
  l'équipe intervient seulement par l'arrosage depuis la console.

### REC-06 — Ordre des mots dans les textes arabes contenant un prénom latin (Mineure)
- **Observé** (capture `11-ar-pwa_app.png`) : accueil PWA « !Fatou مرحبا » (point d'exclamation du mauvais côté) ; sur la fiche,
  « … بواسطة Fatou » puis « B. » seul à la ligne suivante.
- **Fichiers** : `src/app/app/(espace)/page.tsx`, `src/components/app/format.ts` (`bidi`).
- **Correction proposée** : entourer le nom d'un isolement bidi (`<bdi>` ou U+2068/U+2069) **à l'intérieur** de la phrase traduite, y compris la ponctuation.

### REC-07 — Journal d'audit non traduit (Mineure)
- **Observé** (`11-ar-console_admin_audit.png`) : colonnes « opération / élément » en codes (`login`, `login_failed`, `create_temporary`,
  `staff #2`, `export report`), détails en JSON (`{"lateAfterHours":{"to":4,"from":12}}`), en français comme en arabe. Les actions
  `login_failed` sont attribuées à « النظام » (le système).
- **Fichier** : `src/app/admin/(console)/audit/page.tsx`.
- **Correction proposée** : libellés FR/AR des actions et des entités dans `admin-*.ts`, et clés des détails traduites.

### REC-08 — Page 404 en anglais (Mineure)
- **Observé** : `/n-existe-pas` → « 404 — This page could not be found. », en FR comme en AR.
- **Correction proposée** : ajouter `src/app/not-found.tsx` qui utilise les dictionnaires.

### REC-09 — Imperfections de texte et de mise en page (Mineure)
- Résumé hebdomadaire : « 1 photos manquantes » (accord).
- Page Notifications : un admin destinataire est étiqueté « Équipe : Compte principal ».
- Message admin groupé : avec plus de 8 alertes, les suivantes sont résumées par « … et 4 autres alertes », mais leurs lignes
  `deliveries` sont notées « Envoyé ». C'est acceptable (lien vers la console), mais le journal ne le dit pas.
- Planche de QR : le nom du collège en français et en arabe se touchent presque (`03-planche-qr-1.png`).
- Texte de 500 caractères dans un nom de collège : coupé sans prévenir à 160 (`maxLength`), pareil pour un prénom de 300 → 80. Aucune erreur, aucun blocage.

---

## 3. Points vérifiés sans anomalie (à retenir)
- Le moteur ne renvoie jamais deux fois le même message, même lancé 3 fois de suite ou plusieurs fois le même jour (résumé du lundi).
- Les messages reportés (heures calmes) partent au passage suivant ; WAHA en 500 → échec enregistré, collégien signalé, admin prévenu.
- Hors-ligne, double-clic, 5 requêtes simultanées : un seul arrosage à chaque fois (verrou de ligne + `client_uuid`).
- Vie privée : aucun nom de famille ni numéro dans le HTML public ni dans les WhatsApp ; photos sans EXIF.
- Périmètre « team » : tient aussi contre les URL et les actions serveur forgées.
- Robustesse : ids inconnus, jetons bizarres, `../../etc/passwd` → 404, jamais d'erreur 500 (12.4) ; aucune erreur JavaScript pendant la recette finale.

## 4. Limites de cette recette
- Notifications push et e-mail (SMTP) : non testés de bout en bout (pas de service push ni de serveur SMTP ici).
- Fond de carte OpenStreetMap : non chargé (pas d'accès Internet).
- Sauvegarde : script et restauration testés à la main, pas la planification Docker.
- Le temps a été avancé dans le moteur d'alertes seulement. Après la phase 7, la console montre donc des alertes datées du 6 au 9 décembre
  (dates simulées) : c'est un effet du test. La prochaine exécution réelle les ferme (« condition_cleared »).
