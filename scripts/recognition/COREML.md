# Modèles Core ML du scanner (iOS)

Les six réseaux existent en ML Program Core ML compilé (`.mlmodelc`), en plus des
ONNX. Sur iPhone, ils doivent passer par Core ML (CPU, GPU ou Neural Engine choisis
par Core ML) au lieu du fournisseur CoreML d'ONNX Runtime, qui partitionne les
graphes, retombe sur le CPU et compile au premier usage. Les ONNX et les clés
`models`/`inputs` de `runtime.json` ne changent pas : Android et les anciennes
versions de l'app les utilisent toujours.

## Régénérer

Il faut macOS, Xcode (`xcrun coremlcompiler`) et Python 3.11 :

```sh
python3.11 -m venv output/coreml/venv
output/coreml/venv/bin/pip install coremltools==9.0 torch==2.7.0 onnx onnx2torch onnxslim onnxruntime numpy pillow
# PACK = dossier contenant runtime.json, number-reader.json, corner-reader.json et models/*.onnx
output/coreml/venv/bin/python scripts/recognition/export_coreml.py --pack PACK --output output/coreml
# Hors sandbox : Core ML écrit dans ~/Library/Caches.
output/coreml/venv/bin/python scripts/recognition/coreml_parity.py --pack PACK --coreml output/coreml \
  --references PACK/references --output output/coreml/parity.json --write-fixtures output/coreml/fixtures
python3 scripts/recognition/add_coreml_to_pack.py --pack PACK_COMPLET --coreml output/coreml \
  --output output/mobile/NOUVEL_ID --id NOUVEL_ID [--link]
```

Le chemin de conversion est : ONNX → onnxslim (formes statiques, pour les deux ViT)
→ onnx2torch → `torch.jit.trace` → coremltools (`mlprogram`, iOS 17). Pour les
lecteurs, le script ajoute deux étapes :

- un convertisseur `LSTM` vers `torch.nn.LSTM` (avec réordonnancement des portes
  ONNX iofc vers PyTorch ifgo), car onnx2torch ne gère pas `LSTM` ;
- une réécriture du `Reshape` calculé par `Shape` en `[0, 0, -1]`, sinon le trace
  fige le batch.

Chaque graphe tracé est comparé à ONNX Runtime CPU à toutes ses formes avant la
conversion. Un écart arrête l'export.

| Réseau | Fichier(s) compilé(s) | Formes | Précision | Taille |
|---|---|---|---|---|
| detector | `detector-1280x960`, `detector-960x1280`, `detector-1280x1280` | une forme statique par fichier | fp16 | 3 × 2,9 Mo |
| matcher | `matcher` | 1×3×224×224 | **fp32** | 87,5 Mo |
| picker | `picker` | 1×3×448×320 | fp16 | 47,8 Mo |
| languageClassifier | `languageClassifier` (entrée `image`, sortie `logits`) | 1×3×336×448 | fp16 | 4,0 Mo |
| numberReader | `numberReader` | 180 et 36 ×1×48×384 (formes énumérées) | **fp32** | 4,2 Mo |
| cornerReader | `cornerReader` | 90×1×48×384 | **fp32** | 4,3 Mo |

Ces choix s'expliquent ainsi :

- **Détecteur en trois fichiers statiques.** La version à formes énumérées
  interrompt le processus (SIGTRAP) quand Core ML l'exécute sur CPU. Or `.all`
  peut choisir le CPU sur un téléphone.
- **Batchs des lecteurs.** Ils sont dérivés de `number-reader.json` et
  `corner-reader.json`, avec les formules de `numberRegions` (grilles rapide et
  complète) et `cornerRegions`.
- **Matcher en fp32.** En fp16, ses embeddings s'effondrent sur le Neural Engine
  (cosinus 0,54 à 0,89), alors qu'ils sont corrects sur GPU et CPU.
- **Lecteurs en fp32.** En fp16, 2 à 6 % des bandes changent de lecture CTC
  gloutonne.
- **Pourquoi le fp32 règle les deux cas.** Core ML ne place pas un programme fp32
  sur l'ANE, et la parité redevient exacte. `--fp32 ""` reconvertit tout en fp16
  pour une évaluation.

## Parité et temps (macOS)

Conditions de mesure : Apple M2 Pro, macOS 26.7.2, Xcode 27.2, coremltools 9.0,
ONNX Runtime 1.32 CPU avec 4 threads. Les entrées sont construites à partir des
scans de référence du pack avec le prétraitement de `CardCorpusPhotoGeometry` :

- détecteur : scènes de 3 ou 4 cartes, pour les trois canevas ;
- autres réseaux : recadrages redressés et grilles de bandes de production.

Les temps sont des médianes de `predict` en ms. Ils indiquent un ordre de
grandeur relatif, **pas une latence iPhone**.

| Réseau, forme | ORT CPU | Core ML ALL | CPU+NE | CPU+GPU | CPU seul | Pire cosinus (4 unités) | Contrôle métier |
|---|---|---|---|---|---|---|---|
| detector 1280×960 | 98,9 | 6,6 | 6,5 | 7,8 | 35,4 | 0,99994 | mêmes pics (3/3, 3/3, 4/4), Δscore ≤ 0,005 |
| detector 960×1280 | 99,3 | 6,4 | 6,4 | 8,1 | 33,8 | 0,99995 | idem |
| detector 1280×1280 | 134,6 | 13,3 | 8,6 | 10,2 | 45,9 | 0,99994 | idem |
| matcher (fp32) | 34,7 | 6,2 | 14,8 | 5,4 | 14,4 | 1,000000 | embedding normalisé 1,0000 |
| picker (fp16) | 119,7 | 11,7 | 11,8 | 10,6 | 28,6 | 0,99959 | embedding normalisé ≥ 0,9996 |
| languageClassifier (fp16) | 10,9 | 0,5 | 0,6 | 2,4 | 5,9 | 0,99904 | argmax identique 12/12 |
| numberReader ×180 (fp32) | 374,8 | 81,1 | 200,7 | 75,8 | 193,4 | 1,000000 | CTC identique 100 % |
| numberReader ×36 (fp32) | 83,5 | 19,0 | 38,8 | 18,7 | 38,5 | 1,000000 | CTC identique 100 % |
| cornerReader ×90 (fp32) | 186,5 | 40,4 | 93,5 | 41,5 | 99,0 | 1,000000 | CTC identique 100 % |

Pour comparaison, les versions fp16 rejetées, en Core ML ALL : matcher 3,9 ms,
numberReader ×180 35,9 ms, cornerReader 18,0 ms.

Le runner Swift réel (`CardCorpusCoreMLRunner`), compilé pour macOS avec un
substitut de `local()`, a aussi été validé. Il reproduit ces cosinus sur les
fixtures, temps de lecture et d'écriture des fichiers compris (détecteur
1280×960 : 12,9 ms en `.all`). Il rejette une forme non compilée avec le code 12.
Le premier chargement compile le modèle pour l'ANE : `warm` a mesuré 0,5 s par
détecteur et 4,0 s pour le picker à froid, puis le système le met en cache.

Résultats bruts dans `output/coreml/` :

- `parity.json` : configuration livrée ;
- `parity-fp16.json` : tout en fp16 ;
- `parity-fp32.json` : matcher et lecteurs en fp32 ;
- `swift-runner-all.json`, `swift-runner-cpuOnly.json` : runner Swift ;
- `fixtures/` : une entrée et les sorties ORT CPU par forme, au format
  `native-tests`, avec un champ `coremlModel` en plus ;
- `export.log`.

## Pack

`add_coreml_to_pack.py` crée un **nouveau** pack et ne modifie jamais la source.
Il fonctionne ainsi :

- **Assets.** Il recopie (ou lie, avec `--link`) les assets existants, puis
  ajoute chaque fichier des `.mlmodelc` sous `coreml/` avec le rôle `model`.
  Cela représente 40 fichiers et 156 Mo.
- **`runtime.json`.** Il ajoute une seule clé, optionnelle :

  ```json
  "coremlModels": {
    "detector": {"1x3x1280x960": "coreml/detector-1280x960.mlmodelc",
                 "1x3x960x1280": "coreml/detector-960x1280.mlmodelc",
                 "1x3x1280x1280": "coreml/detector-1280x1280.mlmodelc"},
    "matcher": {"1x3x224x224": "coreml/matcher.mlmodelc"},
    "picker": {"1x3x448x320": "coreml/picker.mlmodelc"},
    "languageClassifier": {"1x3x336x448": "coreml/languageClassifier.mlmodelc"},
    "numberReader": {"180x1x48x384": "coreml/numberReader.mlmodelc", "36x1x48x384": "coreml/numberReader.mlmodelc"},
    "cornerReader": {"90x1x48x384": "coreml/cornerReader.mlmodelc"}
  }
  ```

- **Contrôles.** Le script refuse une conversion qui ne provient pas de l'ONNX du
  pack (vérification SHA-256) ainsi qu'un nom d'entrée différent de
  `runtime.json`.

Un essai sur le sous-ensemble modèles et configs du pack public est dans
`output/coreml/pack-subset-coreml`. Tests : `python3 -m unittest test_add_coreml_to_pack`.

Limite actuelle : le manifeste n'a pas de filtre par plateforme, donc Android
téléchargerait aussi ces 156 Mo. Deux pistes :

- un champ de plateforme par asset, qui demande une évolution du client ;
- une quantification des poids du matcher (int8, calcul fp32), qui n'a pas été
  évaluée.

## Intégration (à faire par le parent)

1. **Module Expo (`CardCorpusRuntimeModule.swift`).** Ajouter les fonctions
   suivantes sur `Self.worker` :

   ```swift
   AsyncFunction("runCoreMLTensor") { (modelPath: String, inputPath: String, shape: [Int], inputName: String) -> [[String: Any]] in
     try Self.timed("modelTensor") { try CardCorpusCoreMLRunner.runTensor(modelPath: modelPath, inputPath: inputPath, shape: shape, inputName: inputName) }
   }.runOnQueue(Self.worker)
   AsyncFunction("warmCoreMLModel") { (modelPath: String, shape: [Int], inputName: String) -> [String: Any] in
     try Self.timed("modelWarmup") { try CardCorpusCoreMLRunner.warm(modelPath: modelPath, shape: shape, inputName: inputName) }
   }.runOnQueue(Self.worker)
   AsyncFunction("configureCoreML") { (units: String) in try CardCorpusCoreMLRunner.configureComputeUnits(units) }.runOnQueue(Self.worker)
   AsyncFunction("getCoreMLDiagnostics") { () -> [String: Any] in CardCorpusCoreMLRunner.getDiagnostics() }
   Constants(["coreMLAvailable": CardCorpusCoreMLRunner.isAvailable])
   ```

   Ajouter aussi `CardCorpusCoreMLRunner.releaseMemory()` dans `releaseAll()`.
   Le podspec inclut déjà `**/*.swift`. CoreML et Accelerate sont liés
   automatiquement par l'import Swift ; `s.frameworks = 'CoreML', 'Accelerate'`
   reste possible pour être explicite. Le fichier compile pour iOS 16.4 (cible du
   podspec) ; avant iOS 17, le runner renvoie le code 13.
2. **`index.ts`.** Déclarer `runCoreMLTensor?` et `warmCoreMLModel?`, avec les
   mêmes signatures que `runTensor` et `warmModel`. Ils restent absents sur
   Android.
3. **`recognitionEngine.ts`.**
   - Ajouter `coremlModels?: Record<string, Record<string, string>>` à `RuntimePack`.
   - Dans `infer(name, tensor)`, calculer
     `const cm = pack.coremlModels?.[name]?.[tensor.shape.join('x')]`. Si `cm` et
     `io.native.runCoreMLTensor` existent et que le modèle n'est pas désactivé
     pour la session, appeler `runCoreMLTensor(path(packRootUri, cm), tensor.uri,
     tensor.shape, inputName(pack, name))`.
   - En cas d'erreur (code 12 pour une forme absente, 13 pour iOS < 17, ou
     autre), mémoriser le modèle comme désactivé pour la session, relancer en ONNX
     et exposer la raison dans les diagnostics.
   - Les sorties ont les mêmes noms, formes et ordre que l'ONNX. Le décodage ne
     change pas.
   - Faire la même chose dans `warmModel`. Préchauffer aussi les variantes
     manquantes en arrière-plan : détecteur 960×1280 et 1280×1280, lecteur rapide
     ×36.
   - Choix par modèle : utiliser Core ML dès que la forme est déclarée, pour les
     six réseaux. Garder un interrupteur de debug (« forcer ONNX ») pour la
     comparaison A/B. Une forme non déclarée retombe toujours sur ONNX
     automatiquement.
4. **Validation sur l'iPhone 18 Pro Max avant d'activer par défaut.** Ajouter un
   test natif qui exécute `CardCorpusCoreMLRunner` sur `output/coreml/fixtures`
   (même logique que `ParityTests`). Seuils : cosinus ≥ 0,999, plus argmax et CTC
   identiques. Puis comparer un scan photo complet ONNX et Core ML. L'ANE de
   l'iPhone n'est pas celui du Mac : les trois modèles fp16 (détecteur, picker,
   langue) doivent y être revérifiés.
5. **Publication.** Construire le pack dérivé avec un nouvel id à partir du pack
   complet, puis le publier par la procédure R2 habituelle. Cette publication n'a
   pas été faite ici.
