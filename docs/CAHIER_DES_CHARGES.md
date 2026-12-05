# Cahier des charges — Application Arbres Connectés (validé le 02/12/2026)

Projet de l'AMEPE, soutenu par la Région de Nouakchott (YCAF 2.1).

## Objectif
Un système simple, non surchargé, évolutif et duplicable (tout le pays, l'international).
Parcours : **admin crée les collèges → crée les arbres → crée les parrains (collégiens) → le parrain scanne → arrose →
on suit la croissance**, avec des alertes bien réglées, sans oubli ni silence.

**Langues** : arabe et français obligatoires partout ; l'arabe s'affiche de droite à gauche.

## Partie 1 — Console admin
### Collèges
- Création : nom (FR/AR) + coordonnées GPS (obligatoires, incohérentes refusées).
- Chaque collège est rattaché à une ville (duplication vers d'autres villes sans changer le système).
### Espèces
- Fiche par espèce : quantité d'eau, fréquence d'arrosage (saison chaude / saison fraîche), coefficient CO₂.
- Ces valeurs préremplissent chaque nouvel arbre de l'espèce.
### Arbres
- Création : collège (liste déroulante), ID automatique (base de données), espèce, date automatique,
  informations d'arrosage préremplies depuis l'espèce et modifiables pour l'arbre.
- Les alertes sont calculées à partir de ces informations.
- Champs obligatoires : collège, espèce, informations d'arrosage.
- QR code imprimable par arbre (identifiant secret).
- **Création en lot** (ex. 50 arbres pour un collège) + impression directe de la planche de QR codes.
- **Arbre mort ou remplacé** : déclaré avec photo ; le nouvel arbre reprend les parrains, l'historique est conservé.
### Parrains (collégiens)
- L'admin crée le compte puis sélectionne l'arbre parrainé ; un arbre peut avoir plusieurs parrains.
- Numéro WhatsApp obligatoire (canal des alertes).
- Alerte « arbre sans parrain ».
- Code perdu / nouveau téléphone : réinitialisation en un clic.
- Vacances scolaires : affectation temporaire d'un arbre à un autre parrain ou à un membre de l'équipe.
### Suivi
- Historique des arrosages et des photos, croissance, alertes en cours.
- Liste des collégiens qui ne reçoivent pas les notifications (push désactivé / WhatsApp en échec).
- Résumé hebdomadaire à l'admin (arbres en alerte, photos manquantes, collèges les moins actifs).
- Exports Excel et PDF pour la Région.
### Sécurité de la console
- Compte principal + sous-utilisateurs ; mots de passe chiffrés ; blocage après plusieurs échecs.
- Journal (qui a créé, modifié, supprimé quoi) ; sauvegarde quotidienne de la base.

## Partie 2 — Application parrain (PWA)
- Connexion du collégien sur son propre téléphone avec son code ; il voit ses arbres et reçoit les notifications.
- Avant d'arroser : scan ou fiche → dernier arrosage, quand et par qui.
- À chaque scan, le système calcule s'il faut arroser (anti-surarrosage entre plusieurs parrains).
- Enregistrement de l'arrosage ; photo facultative.
- Arrosage bloqué s'il a déjà eu lieu dans le délai, avec message (« déjà arrosé aujourd'hui à 9 h par Aminata »).
- Seuls les parrains de l'arbre peuvent enregistrer un arrosage ; **scan du QR code obligatoire** pour enregistrer.
- Heure du serveur, pas du téléphone. Hors-ligne : gardé dans le téléphone, envoyé au retour du réseau, sans doublon.
- Photo mensuelle + **hauteur mesurée** (courbe de croissance) ; rappel en début de mois, relance si manquante.
- Photos compressées automatiquement.

### Score des parrains (ajout du 05/12/2026)
- Le score récompense la **régularité**, pas la quantité d'eau : arrosage à temps (arbre encore au vert),
  en retard (orange), très en retard (rouge), photo du mois — points réglables dans les paramètres.
- Le collégien voit ses points, sa régularité et son rang dans son collège ; la console affiche le classement
  (« Classement des parrains ») et l'exporte en Excel pour désigner les gagnants des prix en fin de projet.
- Un arrosage envoyé hors-ligne est compté à l'heure de réception pour les points (pas d'antidatage).

## Partie 3 — Site public
- Carte dynamique de Nouakchott avec les collèges ; les arbres de chaque collège s'affichent autour de celui-ci.
- Données et indicateurs : arbres, croissance, arrosages, CO₂ estimé (espèce × âge), taux de survie.
- Couleur d'état : vert (OK), orange (arrosage en retard), rouge (retard prolongé) — identique partout.
- Design clair, Poppins, indicateurs style CATAL1.5°T. Jamais le nom complet des collégiens.

## Système d'alertes
| Situation | Qui est prévenu | Canal |
|---|---|---|
| L'heure de l'arrosage est arrivée | Parrains de l'arbre | WhatsApp + application |
| Arrosage en retard | Parrains (relance) | WhatsApp + application |
| Retard prolongé | Admin | WhatsApp + console |
| Photo mensuelle manquante | Parrains, puis admin | WhatsApp + application |
| Arbre sans parrain | Admin | Console |
| Parrain qui ne reçoit plus les messages | Admin | Console |

- Alertes WhatsApp via **WAHA**, en plus des notifications de l'application (elles arrivent même si l'application est
  supprimée ou le téléphone changé), en arabe et en français.
- Une alerte reste ouverte jusqu'à résolution ; jamais envoyée deux fois ; un échec d'envoi est enregistré et remonte
  dans la console ; les délais se règlent dans la console.
