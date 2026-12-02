# Arbres Connectés

Suivi des arbres plantés dans les collèges de Nouakchott (projet de l'AMEPE, Région de Nouakchott, YCAF 2.1).
Chaque arbre a un QR code et un ou plusieurs parrains (collégiens). Le système rappelle l'arrosage, suit la
croissance et prévient les bonnes personnes quand quelque chose ne va pas, en **arabe et en français**.

Une seule application Next.js :

| Partie | Adresse | Pour qui |
|---|---|---|
| Site public | `/` | Tout le monde : carte, indicateurs (arbres, arrosages, CO₂, survie) |
| Console | `/admin` | AMEPE / Région : collèges, espèces, arbres, parrains, alertes, exports |
| Application parrain (PWA) | `/app` | Collégiens : scan du QR code, arrosage, photo du mois |

Documentation : [cahier des charges](docs/CAHIER_DES_CHARGES.md) · [architecture](docs/ARCHITECTURE.md) ·
règles du dépôt : [CLAUDE.md](CLAUDE.md).

Pile : Next.js 16 + TypeScript, PostgreSQL + Drizzle ORM, Tailwind CSS 4, Leaflet, WhatsApp via
[WAHA](https://waha.devlike.pro), notifications Web Push, e-mail SMTP.

---

## 1. Installation locale (développement)

Prérequis : Node.js 22, PostgreSQL 16 (ou Docker), Git.

```bash
git clone <dépôt> arbres-connectes && cd arbres-connectes
npm ci
cp .env.example .env          # puis compléter (au minimum DATABASE_URL et SEED_ADMIN_*)
createdb arbres               # ou : docker run -d -p 5432:5432 -e POSTGRES_USER=arbres -e POSTGRES_PASSWORD=arbres -e POSTGRES_DB=arbres postgres:16
npm run db:migrate            # crée les tables
npm run db:seed               # compte principal, ville de Nouakchott, 3 espèces
npm run dev                   # http://localhost:3000
```

Commandes utiles :

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement |
| `npm run typecheck && npm run lint && npm test && npx next build` | vérifications avant chaque commit |
| `npm run db:generate` | génère une migration après modification de `src/db/schema.ts` |
| `npm run db:migrate` | applique les migrations (développement, drizzle-kit) |
| `npm run alerts:run` | lance une fois le moteur d'alertes (code de sortie ≠ 0 en cas d'erreur) |

**Tests du moteur d'alertes** (`tests/alerts.test.ts`) : ils utilisent une vraie base PostgreSQL et la **vident**.
Par sécurité, ils ne tournent que si le nom de la base contient `test` ou `alerts`
(variable `TEST_DATABASE_URL`, sinon `DATABASE_URL`) ; sinon ils sont ignorés.

```bash
createdb arbres_test && DATABASE_URL=postgres://…/arbres_test npm run db:migrate
TEST_DATABASE_URL=postgres://…/arbres_test npm test
```

---

## 2. Variables d'environnement

Développement : `.env` (modèle `.env.example`). Production Docker : `deploy/.env` (modèle `deploy/.env.example`).

| Variable | Obligatoire | Rôle |
|---|---|---|
| `DATABASE_URL` | oui (hors Docker) | connexion PostgreSQL. En Docker, construite à partir de `POSTGRES_*` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Docker | base du conteneur `db` |
| `APP_URL` | oui | adresse publique (`https://…`) : QR codes et liens des messages |
| `UPLOAD_DIR` | non | dossier des photos (`./storage/uploads` ; `/data/uploads` en Docker) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | 1er démarrage | compte principal créé s'il n'existe pas |
| `WAHA_URL` | pour WhatsApp | adresse de WAHA (`http://waha:3000` en Docker). Vide = WhatsApp désactivé |
| `WAHA_API_KEY` | pour WhatsApp | clé de l'API WAHA (en-tête `X-Api-Key`) |
| `WAHA_SESSION` | non | session WAHA (`default`) |
| `WAHA_DASHBOARD_USERNAME`, `WAHA_DASHBOARD_PASSWORD` | Docker | accès au tableau de bord WAHA |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | pour le push | clés Web Push : `npx web-push generate-vapid-keys` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | pour l'e-mail | envoi du résumé hebdomadaire |
| `CRON_SECRET` | oui (production) | secret (16 caractères min.) exigé par `POST /api/cron/alerts`. Vide = endpoint fermé |
| `ALERTS_EVERY_SECONDS` | non | fréquence du moteur d'alertes en Docker (600 = 10 min) |
| `BACKUP_TIME`, `BACKUP_KEEP_DAYS` | non | heure de la sauvegarde quotidienne (02:30) et durée de conservation (30 j) |
| `TZ` | non | fuseau des conteneurs (`Africa/Nouakchott`) |

Générer un secret : `openssl rand -hex 32`.

Les **seuils des alertes** (retards, heures calmes, plafond de messages, jours de rappel photo, numéros et
e-mails des admins…) ne sont pas des variables : ils se règlent dans la console (**Paramètres**).

---

## 3. Alertes : comment ça marche

Le moteur (`src/lib/alerts/engine.ts`) tourne toutes les 10 minutes. À chaque passage, il lit l'état de chaque
arbre (`getTreeStates()`), ouvre ou ferme les alertes, puis envoie ce qui doit l'être.

| Situation | Qui est prévenu | Canal |
|---|---|---|
| L'heure d'arroser est arrivée | parrains de l'arbre | WhatsApp + application |
| Arrosage en retard (orange) | parrains (relance) | WhatsApp + application |
| Retard prolongé (rouge) | admins + équipe du collège + numéros des paramètres | WhatsApp + console |
| Photo du mois manquante | parrains (rappel, puis relance), puis admins | WhatsApp + application |
| Arbre sans parrain | admins | console + résumé hebdomadaire |
| Parrain qui ne reçoit plus les WhatsApp | admins | WhatsApp + console |
| Chaque lundi | e-mails du résumé + admins | e-mail + WhatsApp court |

Garanties :
- **Jamais deux fois** : une alerte ouverte par situation ; chaque envoi est réservé dans la table `deliveries`
  avant l'appel réseau ; une seule exécution à la fois (verrou PostgreSQL).
- **Jamais en silence** : chaque échec est enregistré (`deliveries`, statut `failed` + erreur) et l'alerte reste
  ouverte dans la console. Un envoi reporté (heures calmes, plafond quotidien, WAHA injoignable) est retenté
  au passage suivant.
- Les messages WhatsApp sont en **français puis en arabe**, avec le prénom, le code de l'arbre, le collège et un
  lien direct. Les admins reçoivent un seul message regroupé par passage.
- Les alertes se résolvent seules : arrosage enregistré, photo reçue, parrain affecté, arbre déclaré mort, envoi
  WhatsApp réussi.

---

## 4. Déploiement sur un VPS (pas à pas)

Ce qu'il faut : un VPS Ubuntu 22.04/24.04 (2 Go de RAM minimum, 4 Go conseillés car WAHA lance un navigateur),
un nom de domaine, un téléphone avec un numéro WhatsApp **dédié** au projet.

### 4.1 DNS
Chez le fournisseur du domaine, créer un enregistrement **A** `arbres.mondomaine.org` → adresse IP du VPS
(et **AAAA** si IPv6). Attendre la propagation : `ping arbres.mondomaine.org` doit répondre avec l'IP du VPS.

### 4.2 Préparer le serveur
```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://get.docker.com | sudo sh          # Docker + docker compose
sudo usermod -aG docker $USER && newgrp docker
sudo apt install -y nginx certbot python3-certbot-nginx git
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

### 4.3 Récupérer le code et configurer
```bash
git clone <dépôt> /opt/arbres-connectes
cd /opt/arbres-connectes/deploy
cp .env.example .env
nano .env
```
Remplir au minimum : `POSTGRES_PASSWORD`, `APP_URL=https://arbres.mondomaine.org`, `SEED_ADMIN_EMAIL`,
`SEED_ADMIN_PASSWORD`, `WAHA_API_KEY`, `WAHA_DASHBOARD_PASSWORD`, `CRON_SECRET` (chacun : `openssl rand -hex 32`),
et si possible les clés VAPID et le SMTP. Protéger le fichier : `chmod 600 .env`.

### 4.4 Lancer
```bash
docker compose up -d --build
docker compose ps                 # db, app, waha, cron, backup : « running » / « healthy »
docker compose logs -f app        # « Migrations appliquées », « Compte principal créé », « Ready »
```
Au démarrage, l'application applique les migrations (`scripts/migrate.ts`) puis les données de départ
(idempotent : relancer ne crée pas de doublon). L'application n'écoute que sur `127.0.0.1:3000`.

### 4.5 HTTPS (Nginx + certbot)
```bash
sudo cp /opt/arbres-connectes/deploy/nginx.example.conf /etc/nginx/sites-available/arbres
sudo sed -i 's/arbres.example.org/arbres.mondomaine.org/g' /etc/nginx/sites-available/arbres
sudo ln -s /etc/nginx/sites-available/arbres /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
```
Pour obtenir le premier certificat, commenter temporairement le bloc `server { listen 443 … }`, puis :
```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d arbres.mondomaine.org      # e-mail, accepter les conditions
```
Décommenter le bloc 443, `sudo nginx -t && sudo systemctl reload nginx`. Le renouvellement est automatique
(`sudo certbot renew --dry-run` pour vérifier). Ouvrir `https://arbres.mondomaine.org` : le site doit s'afficher.

### 4.6 Connecter WhatsApp à WAHA (QR code)
Le tableau de bord WAHA n'est pas exposé sur Internet. Depuis **votre ordinateur**, ouvrir un tunnel SSH :
```bash
ssh -L 3001:127.0.0.1:3001 utilisateur@IP_DU_VPS
```
Puis, dans le navigateur de l'ordinateur : `http://localhost:3001/dashboard`
(identifiants `WAHA_DASHBOARD_USERNAME` / `WAHA_DASHBOARD_PASSWORD`, clé API `WAHA_API_KEY`).
1. Démarrer la session `default` (bouton *Start*, ou `POST /api/sessions/default/start` avec l'en-tête `X-Api-Key`).
2. Afficher le QR code (bouton *QR*, ou `GET /api/default/auth/qr`).
3. Sur le téléphone : WhatsApp → **Appareils connectés** → **Connecter un appareil** → scanner.
4. La session passe à `WORKING`. Elle est conservée dans le volume `waha_sessions` (redémarrages compris).

Test rapide depuis le VPS (remplacer le numéro par le vôtre, format international sans « + ») :
```bash
curl -X POST http://127.0.0.1:3001/api/sendText -H "Content-Type: application/json" \
  -H "X-Api-Key: $(grep ^WAHA_API_KEY .env | cut -d= -f2)" \
  -d '{"session":"default","chatId":"22200000000@c.us","text":"Test Arbres Connectés"}'
```
Conseils : utiliser un numéro dédié, garder le téléphone chargé et connecté, ne pas envoyer de messages en masse
(le moteur fait une pause d'environ 1 s entre deux messages et respecte un plafond quotidien par destinataire).

### 4.7 Compte principal
Se connecter sur `https://arbres.mondomaine.org/admin` avec `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`,
**changer le mot de passe**, renseigner son numéro WhatsApp (alertes admin), puis dans **Paramètres** :
numéros WhatsApp et e-mails des admins, heures calmes, seuils de retard. On peut ensuite retirer
`SEED_ADMIN_PASSWORD` de `deploy/.env`.

### 4.8 Vérifier le moteur d'alertes (cron)
```bash
docker compose logs --tail=20 cron       # une ligne JSON toutes les 10 min : {"ok":true,"opened":…}
# Appel manuel :
docker compose exec cron sh -c 'curl -s -X POST -H "Authorization: Bearer $CRON_SECRET" http://app:3000/api/cron/alerts'
```
Réponse `401` : `CRON_SECRET` vide, trop court ou différent. `"skipped":"locked"` : une exécution était déjà
en cours (normal). Les échecs d'envoi apparaissent dans la console (**Notifications**) et dans
`docker compose logs app` (lignes `"event":"whatsapp_failed"`). Nginx bloque `/api/cron/alerts` depuis
Internet : seul le service `cron` (réseau Docker interne) l'appelle.

### 4.9 Mettre à jour
```bash
cd /opt/arbres-connectes && git pull
cd deploy && docker compose up -d --build     # les migrations s'appliquent au redémarrage
```

---

## 5. Sauvegarde et restauration

Le service `backup` fait chaque jour à `BACKUP_TIME` (02:30, heure de Nouakchott) :
- `deploy/backups/db_AAAA-MM-JJ_HHMM.dump` : la base (pg_dump compressé, format custom) ;
- `deploy/backups/photos_AAAA-MM-JJ_HHMM.tar.gz` : toutes les photos ;
- suppression des fichiers de plus de `BACKUP_KEEP_DAYS` jours (30).

```bash
docker compose exec backup sh /backup.sh now      # sauvegarde immédiate
docker compose logs backup                        # « sauvegarde OK » ou « ÉCHEC »
ls -lh backups/
```
**Copier régulièrement `deploy/backups/` hors du VPS** (autre serveur, stockage objet, ordinateur) :
une sauvegarde restée sur le même disque ne protège pas d'une panne du VPS. Exemple :
`rsync -az utilisateur@IP_DU_VPS:/opt/arbres-connectes/deploy/backups/ ./sauvegardes-arbres/`.

**Restaurer la base** (écrase les données actuelles) :
```bash
cd /opt/arbres-connectes/deploy
docker compose stop app cron
docker compose exec -T db sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < backups/db_2027-01-15_0230.dump
docker compose start app cron
```
**Restaurer les photos** :
```bash
docker compose run --rm -v "$PWD/backups:/backups" --entrypoint sh -u root app \
  -c 'cd /data && tar -xzf /backups/photos_2027-01-15_0230.tar.gz && chown -R 1001:1001 /data/uploads'
```

---

## 6. Dupliquer pour une autre ville

Rien n'est écrit en dur : villes, collèges, espèces, seuils et numéros sont en base.

- **Même serveur, nouvelle ville** : dans la console, créer la ville puis ses collèges (coordonnées GPS),
  ses arbres et ses parrains. Le site public et les alertes l'intègrent automatiquement.
- **Instance séparée** (autre région, autre pays, autre organisation) :
  1. nouveau domaine (DNS) et nouveau VPS, ou un second dossier sur le même VPS ;
  2. `git clone` dans un autre dossier, `deploy/.env` propre (autre `APP_URL`, autres mots de passe/secrets,
     autres ports si même VPS : `APP_PORT=3010`, `WAHA_PORT=3011`) et un autre nom de projet Docker :
     `docker compose -p arbres-ville2 up -d --build` ;
  3. un second numéro WhatsApp, connecté à son propre WAHA (étape 4.6) ;
  4. dans la console : ville, espèces locales (eau, fréquence saison chaude/fraîche, CO₂), puis **Paramètres** :
     fuseau horaire (`timezone`), mois de saison chaude, heures calmes, admins.
  Pour un autre pays, l'indicatif par défaut des numéros à 8 chiffres est `222` (Mauritanie) : saisir les
  numéros au format international.
