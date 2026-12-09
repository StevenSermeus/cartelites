# Parité native iOS CardCorpus

Ce harnais compile le même `CardCorpusTensorRunner.swift` que le module Expo.
Les six cas comparent les huit sorties aux fixtures ONNX desktop : noms,
dimensions, valeurs finies et cosine > 0.9999 ou erreur absolue < 1e-5.
Le prétraitement des fixtures est réalisé en Python ; ce test ne valide pas
le scanner complet, son interface, ni les performances sur un iPhone physique.

## Reproduction sur Mac

Prérequis : Xcode avec un simulateur iOS, Python 3.9+, CocoaPods et la gem
`xcodeproj` dans l’environnement Ruby courant. Générer d’abord les modèles et
fixtures dans `output/cardcorpus-native` (voir le README mobile).

Depuis la racine du dépôt :

```sh
python3 apps/mobile/modules/cardcorpus-runtime/prepare_ios_runtime.py
cd native-tests/ios
ruby create.rb
pod install
xcodebuild test -workspace Parity.xcworkspace -scheme ParityTests \
  -destination 'platform=iOS Simulator,id=SIMULATOR_UUID' \
  -derivedDataPath DerivedData -resultBundlePath Parity.xcresult CODE_SIGNING_ALLOWED=NO
```

Remplacer `SIMULATOR_UUID` par le simulateur disponible. Pour une session pilotée
par agent, découvrir/ouvrir le simulateur avec les outils Device avant les tests.
Les sources de test et le runner sont ceux validés sur Kirby ; seuls les chemins
du harnais ont été adaptés à ce dépôt.

`validation/test-summary.json` et `validation/metrics.json` sont les résultats
originaux du 9 décembre 2026. `validation/KIRBY-REPORT.md` est le rapport original
(non réécrit) : ses chemins `/private/tmp` désignent Kirby et ses instructions
concernent l’archive de retour, pas l’arborescence actuelle. Les gros fichiers
xcresult et objets compilés restent sur Kirby. La compilation complète de l’app
avec le nouveau plugin Expo doit encore être exécutée sur Mac.

Les dépendances sont les archives officielles Microsoft, avec versions et
SHA-256 épinglés dans le module. La préparation conserve les licences et notices
dans son cache `vendor` ignoré par Git. Une première préparation nécessite le
réseau ; le cache intact permet les suivantes hors ligne. Pour utiliser un
paquet NuGet officiel déjà téléchargé : `prepare_ios_runtime.py --nuget CHEMIN`.
