# Scanner photo — état du 9 décembre 2026

La page scanner appelle maintenant le moteur photo local : détection, suppression
des boîtes contenues, redressement et orientation, recherche masquée, lecteurs,
classement et vérification des références disponibles. Les modèles et recherches
d’index s’exécutent en natif ; l’orchestration et une partie du traitement des
scores restent en TypeScript. Les résultats nécessitent une confirmation.

Les rachats et dépôts-ventes conservent une référence fournisseur explicite,
avec la langue imprimée et la version du catalogue. Les anciennes références
TCGdex sont préservées. Les seize langues restent sélectionnables ; seuls français,
anglais, japonais et chinois sont admis dans les dossiers. Les deux écritures
chinoises restent distinctes, avec `zh` dans le champ métier historique.

## Packs

Le pack de développement v4 utilise l’index de version 2 : 251 blocs de
métadonnées (au maximum 503 860 octets chacun), un masque de langue compact,
et les index binaires lus par blocs en natif. L’ancien JSON monolithique
dépassait la mémoire Java disponible sur l’émulateur et a été supprimé.

Le pack représente 1 143 431 413 octets d’assets et contient 114 images de
référence PNG. Les 214 066 références manquantes sont explicitement inventoriées ;
le vérificateur signale les cas incomplets. L’installation vérifie les empreintes,
active une version atomiquement, conserve la précédente et protège les fichiers
utilisés par un scan.

La publication R2 et la mise à jour depuis la page scanner sont implémentées :
pointeur public stable, fichiers versionnés immuables, contrôle SHA-256 avant
activation et retour à la version précédente. Le bucket séparé
`cartelites-scanner-public` a été créé sur Kirby ; `cartelites` reste privé.
L’accès public et la publication sont maintenant actifs : 390 fichiers,
1 143 489 087 octets, vérifiés après téléchargement public. Le pointeur est
`https://pub-3f7daa9efd61470c8ca1079db8f08695.r2.dev/scanner/packs/latest.json` ;
le manifeste de `cardcorpus-2026-11-27-v4` a l’empreinte SHA-256
`e069c77db94f0191a80a0275171e98fd8dadfc433cc340bb5729fc807c578624`.
Cette adresse est la source mobile par défaut, surchargeable par configuration.
La configuration réelle et les secrets restent sur le Mac. Les exemples
`.env` et les deux configurations Docker exposent les paramètres scanner
optionnels, sans aucune clé dans le mobile.

## Résultats effectivement obtenus

- 39 tests ciblés TypeScript/métier passent, ainsi que 3 tests Python du constructeur
  de packs et le typage mobile.
- 3 tests instrumentés Android passent : six réseaux/huit sorties, préparation
  du détecteur, recherche masquée à travers plusieurs blocs.
- L’app Android complète compile en Debug et Release. L’APK autonome est dans
  `output/mobile/cartelite-scanner-android.apk`, avec son empreinte SHA-256.
- L’orchestration desktop et la première exécution réelle via le pont Expo Android
  retrouvent les 9 références attendues sur `mixed-languages.jpg`.
- L’essai Android initial, en mode développement sur émulateur, prend 409,109 s
  pour neuf cartes. Après optimisation, une autre scène d’une seule carte prend
  24,780 s, avec 4,026 s supplémentaires pour l’installation locale du pack.
  Ces scènes ne permettent pas de calculer un facteur d’accélération.
- Les optimisations CTC, convolution et cache conservent exactement les candidats,
  leur ordre et leurs scores dans la régression desktop à neuf cartes et le cas
  allemand. Le test allemand détecte `de` malgré un index limité aux langues
  métier ; le test traditionnel chinois conserve `zh-Hant`.

Les rapports bruts et journaux sont dans `output/cardcorpus-native`, notamment
`android-photo-result.json`, `android-photo-single-optimized.json`,
`photo-engine-optimization-comparison.json` et `photo-tests.log`.
Les échantillons mémoire conservés ne couvrent pas toute l’exécution et ne sont
pas une mesure garantie du pic. Aucun budget sur téléphone physique n’est annoncé.

## Incident iPhone et correctif

Le premier essai utilisateur sur iPhone a signalé « invalid tensor ». La cause
identifiée dans les sources du pont Expo 58 est la conversion des nombres JS en
`Double` dans les dictionnaires `[String: Any]`. Le préparateur Swift utilisait
`as? Int` pour les dimensions : les dimensions calculées par le détecteur passaient,
mais la première préparation de tenseur avec des dimensions fournies par JS
échouait. Les anciens tests natifs passaient des littéraux Swift `Int` et ne
reproduisaient pas cette frontière. `CardCorpusImageOptions.swift` décode désormais
explicitement les nombres du pont ; cinq tests Swift couvrent cette conversion,
les formes de tenseurs utilisées et les champs invalides. Les seize tests natifs passent sur Kirby, y compris ces régressions.
Un appel réel via le pont Expo produit le tenseur 224×224 attendu ; le parcours
photo complet sur simulateur retrouve Mantyke, Paradox Rift anglais 189/182,
avec vérification complète. Cela ne constitue pas un test caméra physique. La copie des pixels ne retourne plus les lignes.

La compilation/installation iOS a été interrompue à la demande de l’utilisateur
jusqu’à correction. Les seize tests natifs et les builds Release rapportés par
Kirby avant cet incident ne valident pas une reconnaissance complète via le pont
Expo sur iPhone. Un test de couleurs sur Kirby a également identifié une inversion
verticale lors de la copie des pixels ; sa correction est intégrée aux sources locales.

Les mises à jour de modèles/catalogue/index seront distribuées séparément du
binaire. Une correction du moteur Swift nécessite une nouvelle compilation de
l’app ; télécharger un nouveau pack ne corrige pas un moteur déjà installé.

## Limites conservées

Ce port ne revendique pas la parité complète PennySleeve : les filtres d’image
diffèrent, le vérificateur utilise des gradients locaux/RANSAC au lieu de
SIFT/MAGSAC, et certaines corrections avancées, le repli OCR et la lecture des
finitions ne sont pas portés. Une vérification complète concerne seulement les
références soumises, pas une certitude d’édition. Voir
`apps/mobile/modules/cardcorpus-runtime/PHOTO-PIPELINE.md`.

À la demande de l’utilisateur, les essais caméra et terrain sur téléphone lui
sont laissés. L’entrée `native-validation.tsx` est réservée au développement ;
l’entrée normale et celle des builds installables restent `index.ts`.

## Accélération matérielle — validation en cours

Android propose désormais CPU, NNAPI avec repli CPU, et des diagnostics de
fournisseur exécuté. Le cache de sessions est borné. Quatre tests instrumentés
passent, avec comparaison des six réseaux entre CPU et NNAPI, et le module Kotlin
compile. Sur l’émulateur, NNAPI est plus lent ; CPU reste le mode par défaut.
L’exécution de nœuds NNAPI ne prouve pas une exécution GPU/NPU physique.

Rapport : `output/cardcorpus-native/android-execution-provider-parity.json`.
Ce sont des tests de tenseurs de référence (batch 3 pour les lecteurs), pas une
mesure de scan photo complet. Le Samsung Galaxy A50 (SM-A505FN, Android 10/API 29) est autorisé sur mew.
L’app Release normale avec le pack public par défaut et le sélecteur de langues
a été installée avec succès, sans lancement automatique. La première suite
NNAPI a été tuée par le gestionnaire mémoire Android avant d’écrire son rapport ;
les tests physiques sont repris modèle par modèle. Aucune parité ni accélération
matérielle physique n’est validée par cet essai interrompu. Le port Core ML et ses
mesures sont en cours sur Kirby. Aucun gain matériel sur téléphone n’est encore
annoncé. Le protocole est dans `native-tests/ACCELERATION.md`.


## Mise à jour du 9 décembre — téléchargements et contour

La suite physique Android est désormais terminée : 6/6 modèles CPU et 5/6
modèles NNAPI passent la parité. Le détecteur NNAPI a provoqué un arrêt système
sur le Galaxy A50 ; un garde ciblé utilise CPU pour ce cas. Les mesures ne
justifient pas de changer le défaut CPU. Rapport consolidé :
`output/cardcorpus-native/android-physical-execution-provider-parity.json`.

Le téléchargement utilise des requêtes Range de 4 Mio, un fichier partiel
persistant et un staging identifié par SHA-256 du manifeste. À la réouverture,
les fichiers complets sont revérifiés et les portions déjà écrites sont réutilisées.
Une barre affiche les octets reçus puis les phases de vérification/installation.
Le palier ancien à environ 12 Mio précédait un index de 524 730 368 octets dont
la progression n'était auparavant comptée qu'à la fin. Les tests de reprise,
intégrité, activation atomique et réponses HTTP Range passent ; le test de
fermeture forcée avec l'adaptateur natif reste distinct de ces tests unitaires.

Le contour orange affiche les quatre coins détectés dans l'aperçu natif, avec
interpolation sur le thread UI et effacement sur perte de détection. Android
utilise CameraX/OpenCV ; compilation Kotlin et trois tests de géométrie passent.
Ce contour détecte une forme rectangulaire, pas l'identité de la carte. La
compilation Release Android réussit et cette version est installée en place sur
le Samsung, sans remise à zéro. La validation caméra physique et la nouvelle
installation iOS sont en cours.


### Installations finales caméra / reprise

La Release iOS avec caméra native et reprise des packs est installée en place sur
l'iPhone 18 Pro Max, sans réinitialisation. Les quatre sources Swift ont été
rapatriées et vérifiées par SHA-256, puis intégrées au dépôt Linux. Cinq tests
simulateur passent. L'adaptateur Expo a repris un fichier R2 après relance à
4 Mio et validé taille/SHA final ; ce test n'interrompt pas une requête en vol.
Le lancement via Device reste indisponible pour cet iPhone : suivi caméra et FPS
réels restent à tester manuellement. Rapport :
`output/cardcorpus-native/ios-camera-final-report.json`.

Sur le Samsung, le dimensionnement natif a corrigé l'aperçu noir (surface devenue
1440 × 1080 et flux STREAMING). Une capture a ensuite révélé un crash JNI ONNX
propre à la Release minifiée : TensorInfo avait été renommée. Des règles consumer
ProGuard préservent maintenant les 85 classes originales ONNX, vérifiées dans
le mapping Release. Cette nouvelle Release est installée ; le nouveau scan
complet doit encore être confirmé sur le téléphone déverrouillé.
