# Application mobile

## Build de développement iOS

Le projet inclut `expo-dev-client`. La version autonome « Projet Mew » utilise `dev.wdee.cartelites` et la variante « Mew Dev » utilise `dev.wdee.cartelites.dev` : les deux peuvent être installées ensemble.
Pour installer un build sur un iPhone connecté en USB :

1. Configurer un compte Apple et un certificat Apple Development dans Xcode, puis activer le mode développeur sur l’iPhone.
2. Depuis `apps/mobile`, lancer `pnpm ios --device` et sélectionner l’iPhone et l’équipe personnelle de signature.
3. Pour les sessions suivantes, lancer `pnpm start` et ouvrir le serveur de développement dans « Mew Dev ».

Pour construire la version autonome avec le JavaScript embarqué, utiliser `pnpm ios:release --device`. Ces scripts régénèrent le dossier natif pour la variante choisie avant compilation. `APP_VARIANT=development` sélectionne la variante Dev dans `app.config.js` ; la configuration par défaut correspond à la version autonome.

Le dossier natif `ios/` est généré par Expo et n’est pas versionné. Les modifications natives doivent passer par `app.json` ou un config plugin pour survivre à sa régénération.

L’application Expo utilise `EXPO_PUBLIC_API_URL` comme origine de l’API Hono, par exemple `http://127.0.0.1:3001` pour le simulateur local. Sur un iPhone physique, remplacer `127.0.0.1` par l’adresse réseau de la machine de développement. Copier `.env.example` vers `.env.local`, puis redémarrer Expo après tout changement d’environnement.

La session est conservée dans SecureStore (Keychain sur iOS). Les lectures et écritures métier passent par Hono et Convex ; une connexion est requise. Les brouillons et les créations de rachat disposent d’un stockage local isolé par compte et instance. Les autres opérations à vérifier restent en mémoire pendant la session.

### Navigation et composants

L’application est connectée à l’API choisie sur l’écran de connexion.
HeroUI Native fournit les primitives, Uniwind leur thème et React Navigation
les onglets et la pile native (retour Android, geste de retour iOS, liens directs).

- `src/navigation` : types, onglets, pile, liens directs et registre des pages.
- `src/layouts` : écran défilant, recherche fixe, clavier et pied du parcours rachat.
- `src/pages` : pages et écrans de détail séparés par domaine, reliés aux opérations métier.
- `src/components/workspace` : titres, cartes, recherches et actions du bandeau.
- `src/providers` : HeroUI, zones sûres, gestes et recherches conservées en mémoire.
- `@tcg-marge/navigation` : noms, destinations et hiérarchie partagés avec le web.
- `src/features` : formulaires et parcours métier par domaine.
- `src/auth` et `src/data` : session, transport, calculs, documents et reprise des opérations.

La navigation utilise les schémas `cartelites://admin/...` et
`cartelites-dev://admin/...`. Les cinq onglets deviennent une barre latérale sur
les écrans d’au moins 900 points. Les recherches restent en mémoire pendant la
navigation. Les résultats proviennent de l’instance active.

Les nouveaux modules natifs nécessitent une reconstruction du client de développement.
Un rechargement Metro d’un ancien binaire ne suffit pas. Les identifiants de bundle
et les données persistées sont conservés.

```sh
pnpm --filter @tcg-marge/mobile typecheck
pnpm --filter @tcg-marge/mobile exec expo export --platform android
```

## Vérification Android locale

L’instance peut être `http://127.0.0.1:3001` avec les redirections ADB des ports
3001 (API), 3210 (Convex local) et 8081 (Metro). Sans redirection, utiliser
une adresse accessible depuis l’appareil. Les exports mobiles utilisent CSV ;
le classeur Excel complet est disponible sur le web. Les PDF et dates natifs
nécessitent un nouveau build après installation des dépendances.

## Page scanner de cartes

La route `CardScanner` (`cartelites://admin/scanner`) est accessible depuis Plus,
Cartes et estimation d’un rachat, et Articles confiés d’un dépôt-vente. Elle utilise
la caméra photo, séparément du scanner QR de caisse. Les permissions refusées
permettent de revenir aux réglages ou de choisir une image existante. La caméra
est démontée lorsque la page perd le focus ou que l’application passe en arrière-plan.

La photo peut être reconnue localement après installation d’un pack compatible.
Les candidats sont affichés avec leur langue et l’état de vérification. La
confirmation explicite ajoute une ligne identifiée au rachat ou au dépôt-vente,
sans créer d’opération financière. L’identité CardCorpus, la langue imprimée et
la version du catalogue sont conservées dans le brouillon, l’API et les deux
backends. Aucun identifiant CardCorpus n’est placé dans un champ TCGdex.
Les sessions de retour sont consommées une seule fois et invalidées quand le
formulaire d’origine disparaît. Quitter la page annule le traitement entre deux
opérations natives et nettoie ses fichiers temporaires.

Les seize préférences de langue sont conservées dans SecureStore et masquent
l’index avant le classement. Les défauts sont français, anglais, japonais,
chinois simplifié et traditionnel (quatre langues métier). Les scripts chinois
restent distincts dans la référence ; le champ métier historique reste `zh`.
La langue est également détectée indépendamment du masque. Une langue inconnue,
non prise en charge, désactivée ou contradictoire empêche la confirmation.

Configurer `EXPO_PUBLIC_SCANNER_PACK_URL` avec un vrai manifeste HTTPS pour
proposer l’installation et les mises à jour. Aucun hébergement n’est activé par
ce changement. Le gestionnaire vérifie chaque fichier, active atomiquement le
pack, conserve la version précédente et protège le pack utilisé par un scan.
Voir [les packs](src/features/scanner/packs/README.md) pour leur génération.
Le pack de développement v4 conserve les seize langues mais seulement les
références d’images déjà disponibles ; il n’offre pas une vérification hors ligne
complète de toutes les impressions.

### Moteur photo CardCorpus

Le module local `modules/cardcorpus-runtime` est autolié par Expo et utilise
ONNX Runtime 1.32.0 sur Android (Java/Kotlin) et iOS (Swift/ObjC). Il prépare les
images, redresse les quadrilatères, exécute les six réseaux et parcourt les index
par blocs. L’orchestration partagée `recognizePhoto` traite orientation, recherche,
lecteurs, classement et vérification. Les métadonnées sont segmentées, avec un
cache limité à quatre blocs, pour éviter une grosse allocation Java.

Voir [les détails du pipeline et ses limites](modules/cardcorpus-runtime/PHOTO-PIPELINE.md).
Ce port ne revendique pas la parité complète PennySleeve : le vérificateur utilise
une autre extraction de caractéristiques et certaines corrections avancées et
lectures de finition restent absentes. Une vérification « complète » porte sur
les références soumises au vérificateur, pas sur une certitude d’édition.
La confirmation reste obligatoire et aucune confiance calibrée n’est annoncée.

Les contrôles incluent tests métier/packs/mathématiques, tests natifs et
exécution du moteur TypeScript avec l’adaptateur desktop sur des photos réelles.
Les mesures desktop et émulateur ne remplacent pas les essais caméra, précision,
mémoire et chauffe sur Android et iPhone physiques. Les résultats détaillés sont
conservés sous `output/cardcorpus-native` et dans les harnais `native-tests`.

La version 1.32.0 n’étant pas publiée sur CocoaPods, le plugin
`plugins/withCardCorpusRuntime.js` ajoute deux pods locaux au Podfile généré.
Lors de `pod install`, `modules/cardcorpus-runtime/prepare_ios_runtime.py`
prépare le framework iOS du paquet NuGet officiel Microsoft et les bindings
Objective-C du tag `v1.32.0`. Chaque fichier source et l’archive du framework
sont vérifiés avec les SHA-256 du retour validé. Le cache vérifié est conservé
hors Git dans `modules/cardcorpus-runtime/vendor`, avec les licences.
Python 3.9+ et un accès HTTPS sont nécessaires à la première préparation ; les
installations suivantes réutilisent le cache si ses empreintes correspondent.
Une préparation échouée conserve le cache précédent. Le plugin est réappliqué
par `expo prebuild --clean` ; aucune modification manuelle du Podfile n’est requise.
Voir `native-tests/ios/README.md` pour reproduire les tests.

Reproduction (depuis la racine du dépôt) :

```sh
python scripts/recognition/export_cardcorpus_onnx.py --source SOURCE_EPINGLEE --weights POIDS_EPINGLES --output output/cardcorpus-native/models
python scripts/recognition/make_native_fixtures.py --models output/cardcorpus-native/models --output output/cardcorpus-native/fixtures --source SOURCE_EPINGLEE --weights POIDS_EPINGLES --photo PHOTO_DE_REFERENCE
ANDROID_HOME=/chemin/vers/sdk apps/mobile/android/gradlew -p native-tests/android connectedDebugAndroidTest
```

Les deux scripts Python exigent l’environnement de recherche (PyTorch, timm,
ONNX Runtime et dépendances CardCorpus). Le test Android utilise le SDK 37 pour
compiler et s’exécute sur l’émulateur API 36. Les modèles et fixtures lourdes
restent dans `output/cardcorpus-native`, sans les incorporer au bundle produit.
Les manifestes d’export, rapports de parité et résultat JUnit sont conservés dans
ce même dossier. Les notices du code fournisseur sont dans le module local ;
les licences de modèles sont conservées avec les exports. Ce dossier n’est pas
un pack signé prêt à distribuer.
