# Cardmarket : déploiement Docker Compose / Coolify

Le worker et le planificateur font partie de `docker-compose.yml` et de `docker-compose.coolify.yml`. Le déploiement habituel du dépôt les construit et les démarre après `convex-deploy`, indépendamment de l’API. Aucun cron à installer sur les hôtes : `cardmarket-scheduler` lance la planification chaque minute et la purge quotidienne.

## Variables de déploiement

Sans activation, les deux services restent en veille et le déploiement existant ne demande aucun identifiant Cardmarket. Pour activer la collecte, configurer dans Coolify :

```dotenv
CARDMARKET_WORKER_ENABLED=true
CARDMARKET_API_SERVICE_SECRET=<secret aléatoire dédié, au moins 32 caractères>
CARDMARKET_WORKER_SERVICE_SECRET=<autre secret aléatoire dédié, au moins 32 caractères>
CARDMARKET_CREDENTIALS_KEY=<clé base64 de 32 octets aléatoires, facultative sans comptes>
```

Les valeurs existantes `CONVEX_URL` et `CONVEX_DEPLOY_KEY` restent nécessaires. Le service de déploiement synchronise les secrets de service avec Convex. Choisir le `DATA_MODEL` correspondant au backend déployé ; le pipeline Docker actuel déploie le modèle legacy. Les secrets ne doivent jamais être commités ou fournis en arguments de commande.

Les comptes sont facultatifs. Sans pool chiffré configuré, les workers naviguent anonymement. Une fois les comptes enregistrés, Convex ne conserve que leur pool chiffré avec AES-256-GCM et la révision du pool. La clé est fournie à l’API pour chiffrer les saisies web et aux workers pour les utiliser ; elle n’est transmise ni au navigateur, ni au planificateur, ni au processus de déploiement Convex. L’API reçoit la saisie par HTTPS, chiffre avant l’envoi à Convex et ne renvoie jamais les mots de passe.

Créer une clé partagée sur un terminal de confiance, puis copier sa sortie dans le secret Coolify `CARDMARKET_CREDENTIALS_KEY` sur **les deux hôtes** :

```sh
openssl rand -base64 32
```

Ne placez jamais cette clé dans Convex, un argument de commande, un fichier du dépôt ou les journaux. Elle ne contient pas les comptes : elle doit rester dans le gestionnaire de secrets runtime et identique sur les API et workers des deux serveurs. Une clé absente ou incorrecte ne déclenche aucun repli vers des variables d’environnement ; si la base contient un pool chiffré, le déchiffrement échoue fermé. Changer la clé sans rechiffrer le pool rend les comptes illisibles. Sans l’ancienne clé, il faut ressaisir les comptes.

## Configuration depuis le web

Ouvrir **Réglages → Cardmarket** (`/admin/settings/cardmarket`). La page permet d’enregistrer au plus deux comptes, de remplacer leurs identifiants, de supprimer un compte et de régler la cadence partagée. Les champs laissés inchangés conservent les valeurs chiffrées existantes. Supprimer tous les comptes rétablit le mode anonyme. Les modifications concurrentes du pool sont refusées : actualiser avant de ressaisir une modification en cas de conflit.

Ces réglages sont globaux et accessibles aux comptes connectés. Les routes conservent l’authentification de session et la protection CSRF pour les écritures. Le secret de service worker reste côté API pour ces opérations protégées.

Le terminal reste une alternative pour importer les comptes :

Pour saisir au plus deux comptes sans écrire les valeurs dans l’historique shell, créer un fichier privé hors du dépôt avec un éditeur :

```sh
umask 077
install -m 600 /dev/null /absolute/private/cardmarket-accounts.json
${EDITOR:-vi} /absolute/private/cardmarket-accounts.json
```

Contenu du fichier (remplacer les champs dans l’éditeur, jamais dans la ligne de commande) :

```json
[
  { "username": "<compte 1>", "password": "<mot de passe 1>" },
  { "username": "<compte 2 facultatif>", "password": "<mot de passe 2>" }
]
```

Envoyer le fichier en entrée standard au worker via une session privée :

```sh
docker compose exec -T cardmarket-worker pnpm --dir apps/api market-worker:accounts --stdin < /absolute/private/cardmarket-accounts.json
```

Ou, depuis un terminal déjà dans le worker, utiliser `market-worker:accounts --file /absolute/private/cardmarket-accounts.json` si le fichier est présent dans le conteneur avec les permissions privées requises. Le mode `--stdin` convient aussi à une entrée directe depuis un gestionnaire de secrets. La commande affiche uniquement des métadonnées de compte, jamais les noms d’utilisateur ni les mots de passe. Après confirmation d’un import réussi, supprimer le fichier temporaire contenant les comptes en clair.

- `market-worker:accounts` liste uniquement les métadonnées du pool.
- `market-worker:accounts --clear` efface le pool et revient à la navigation anonyme.
- `market-worker:accounts --import-env` est une migration explicite d’anciennes variables chargées manuellement ; il n’existe aucun repli automatique sur ces variables.
- Le worker surveille la révision toutes les 30 secondes : il ferme son navigateur puis quitte ; la politique Compose `restart: unless-stopped` le relance avec le nouveau pool, sans redéployer la stack. Un worker lancé manuellement hors supervision doit être relancé après sa sortie.

Un pool vide signifie navigation anonyme et couverture parfois partielle. Un compte invalide, un pool illisible ou une clé incorrecte ne déclenche pas l’essai d’un autre jeu de secrets.

La connexion utilise le formulaire POST normal de Cardmarket et ses champs CSRF, avec une seule soumission par tentative. Une session encore valide est réutilisée. Une session expirée peut être reconnectée ; des échecs répétés, un CAPTCHA ou une validation supplémentaire mettent le compte en pause. Le worker ne change pas de compte pour contourner cette pause.

## Deux serveurs avec les mêmes variables

Déployer la même stack sur chacun des deux serveurs avec la même URL Convex. Chaque volume local conserve un identifiant de worker généré automatiquement, l’attribution de son compte et un profil Chrome privé par compte. Aucun `CARDMARKET_WORKER_ID` distinct à renseigner. Ne pas copier ou partager ces volumes entre serveurs : les cookies et les identifiants de worker doivent rester propres à chaque hôte.

Le bail de compte expire après 180 secondes sans renouvellement ; le worker le renouvelle toutes les 20 secondes et s’arrête s’il le perd. Les jobs et requêtes possèdent également leurs propres verrous. Le budget Cardmarket reste commun aux deux comptes et aux deux serveurs, et un `429` impose une pause commune.

Coolify conserve les volumes sur le serveur qui exécute la stack. Le déploiement Compose sur deux hôtes correspond à deux ressources/stacks ; son écran natif de réplication multi-serveurs ne prend pas en charge les applications Compose. Voir la documentation [stockage persistant](https://coolify.io/docs/applications/configuration/persistent-storage) et [déploiements multi-serveurs](https://coolify.io/docs/core/infrastructure/scaling/multi-server-deployments).

## Intervalle et priorité : réglages en base

L’intervalle et le mode de planification sont stockés dans `marketProviderControl`, document de clé `cardmarket`. Ils sont lus à chaque attribution de job et de requête. Les anciennes variables `CARDMARKET_REQUEST_INTERVAL_MS` et `CARDMARKET_SCHEDULING_MODE` ne les pilotent plus. Un redéploiement ne réinitialise pas ces réglages.

Depuis **Réglages → Cardmarket**, modifier l’intervalle et le mode puis enregistrer. L’alternative terminal, dans le service `cardmarket-scheduler` de Coolify :

```sh
# Lire la configuration partagée.
pnpm --dir apps/api market-worker:configure

# Exemple de réglage, à adapter après mesure réelle du débit accepté.
pnpm --dir apps/api market-worker:configure --interval-ms 5000 --mode convention

# Revenir au mode équilibré sans modifier l’intervalle.
pnpm --dir apps/api market-worker:configure --mode balanced

# Voir le budget, la file et l’avancement du stock.
pnpm --dir apps/api market-worker:status
```

Sans réglage préalable : 30 000 ms et mode `balanced`. L’intervalle accepte des entiers entre 1 000 et 300 000 ms. `balanced` vise une répartition approximative 80 % fond / 20 % interactif selon le coût en requêtes ; `convention` prend les recherches interactives en priorité. Une modification s’applique aux nouvelles autorisations sans redémarrage, tout en conservant la prochaine échéance déjà réservée et les pauses `429`.

Les chiffres configurés sont nos limites internes, pas un quota confirmé par Cardmarket. Compter la navigation produit, le POST de filtrage et les chargements suivants séparément. Lire un résultat frais dans notre base ne déclenche pas de requête externe. La garde HTTP par utilisateur et le quota de création de nouvelles cibles restent distincts de ce budget.

## Diagnostic anonyme et connecté

Sur **Réglages → Cardmarket**, lancer le diagnostic anonyme puis le diagnostic connecté. Chaque lancement demande cinq chargements de la fiche Psyduck (`idProduct=869837`) à la cadence commune configurée. Le mode connecté exige un compte enregistré et un worker disposant de sa session ; l’autre test utilise un contexte navigateur neuf sans cookies de compte. Les connexions préalables du worker et les ressources secondaires de la page ne sont pas incluses dans ce compteur de chargements.

La page affiche les chargements réussis, le dernier statut HTTP, la durée et l’intervalle moyen réellement observé, ainsi que l’éventuelle pause demandée. Elle conserve le dernier résultat de chaque mode pour les comparer. « Limite non atteinte » signifie uniquement que cet échantillon a réussi : il ne prouve ni un quota journalier ni un plafond durable plus élevé. Aucun débit maximal n’est recherché automatiquement.

Un seul diagnostic peut être actif pour toute la base. Il utilise les mêmes autorisations de requête et pauses que la collecte, avec au plus vingt chargements via le contrat serveur et dix minutes d’exécution. Le premier refus, challenge ou problème de session arrête l’essai ; un `429` applique la pause commune. Un worker interrompu n’est pas remplacé pour rejouer automatiquement l’échantillon. Une file sans worker disponible expire après dix minutes ; vérifier l’activation du worker et l’état de sa connexion avant de relancer. Aucun HTML, cookie ou mot de passe n’est conservé avec ces résultats.

## Navigateur et reprise manuelle

L’image du worker lance Chrome en mode visible sous Xvfb et conserve le sandbox Chrome activé. Elle cible actuellement Linux amd64. Xvfb fournit un écran virtuel, pas un bureau distant accessible à l’opérateur. Un hôte compatible avec le sandbox Chrome reste nécessaire.

Si Cardmarket réclame une intervention, arrêter le worker concerné avant d’ouvrir son profil avec la commande suivante sous un affichage contrôlé par l’opérateur :

```sh
pnpm --dir apps/api market-worker:session
```

Cette commande explicite récupère le bail du compte si aucun autre worker ne le détient, réinitialise son blocage et laisse l’opérateur valider la session. Elle ne supprime jamais une pause globale `429`. Ne pas ouvrir simultanément le même profil Chrome depuis deux processus. Les mots de passe sont chiffrés avant stockage par l’API ou la commande worker ; les cookies restent dans le volume privé. Ni l’un ni l’autre ne sont enregistrés avec les annonces en base.

Un proxy fixe est facultatif (`CARDMARKET_PROXY_SERVER`, `CARDMARKET_PROXY_USERNAME`, `CARDMARKET_PROXY_PASSWORD`). Il est utilisé aussi bien pour la connexion que pour les annonces ; il n’augmente pas automatiquement le budget et ne tourne pas lors d’un blocage.

## Collecte et conservation

La planification avance un lot de rapprochement du stock avant de mettre les cibles dues en file. Les deux planificateurs partagent le curseur et dédupliquent les jobs dans Convex. L’arrivée d’une nouvelle carte dans le cycle dépend de ce passage ; une recherche explicite crée sa cible immédiatement. L’objectif de renouvellement complet en 48 heures dépend de la taille du stock, de la couverture et du coût réel de collecte.

Seules les offres courantes conservent le vendeur, son nombre de ventes, sa localisation, le commentaire et la quantité. L’historique conserve un prix par cible et par jour avec ses indicateurs de qualité. Les cartes françaises acceptent uniquement les localisations FR/BE ; les autres langues acceptent toutes les localisations.

Une suite de prix croissants ne prouve pas que toutes les offres suivantes sont plus chères. Il faut un tri par prix explicitement validé ou l’épuisement démontré de tous les résultats. Le DOM Psyduck observé auparavant ne présentait pas de contrôle explicite du tri : un échantillon plafonné reste donc partiel et son minimum ne remplit pas automatiquement le prix de rachat.

## Limites de validation

Les tests locaux couvrent la configuration, les baux concurrents, les sessions anonymes, les contrats de connexion et le cache. Aucune connexion avec les identifiants réels de l’utilisateur, aucun déploiement de production et aucun pilote de débit connecté n’ont été réalisés. Le parcours de connexion peut nécessiter une adaptation si Cardmarket change son formulaire ou impose une validation supplémentaire.

Le chiffrement utilise l’API standard [Node.js Crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html#ciphersetaadbuffer-options) : AES-256-GCM, IV aléatoire de 12 octets, tag de 16 octets et métadonnées de compte authentifiées. La clé reste hors de la base ; elle doit être sauvegardée séparément.
