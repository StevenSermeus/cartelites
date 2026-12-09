import { atRecognitionStage } from './pipelineErrors';
import { prepareCtcProbabilities, createCtcTargetScorer } from './ctcScoring';
import type { CatalogueCard } from '@tcg-marge/domain';
import type { CardCorpusRuntime, ImageTensor, ImageTensorOptions, TensorOutput } from './index';
import {
  area,
  decodeCTC,
  decodeDetector,
  dot,
  intersection,
  languageCode,
  normalize,
  orderCorners,
  printKey,
  softmax,
  suppressContained,
  upright,
  voteNumber,
  type IndexRow,
  type Match,
} from './recognitionCore';
export type RuntimePack = {
  catalogueVersion: string;
  models: Record<string, string>;
  inputs?: Record<string, string>;
  index: {
    rowShards: string[];
    rowsPerShard: number;
    count: number;
    languageCodes: string;
    languages: string[];
    embeddings: string;
    dimensions: number;
  };
  pickerIndex?: { rows: string; embeddings: string; dimensions: number };
  heads: string;
  numberReader: string;
  cornerReader: string;
  references?: Record<string, string>;
};
export type ScanCandidate = {
  card: CatalogueCard;
  similarity: number;
  score: number;
  finish?: string;
};
export type RecognizedCard = {
  candidates: ScanCandidate[];
  languageGuess?: { language: string; confidence: number };
  verification: 'complete' | 'incomplete';
  warnings: string[];
  quality: 'sure' | 'unsure' | 'back';
  corners: number[][];
};
export type PhotoRecognition = { cards: RecognizedCard[]; width: number; height: number };
export type PhotoInput = {
  photoUri: string;
  packRootUri: string;
  languages: string[];
  signal?: AbortSignal;
};
export type RecognitionDependencies = {
  native: CardCorpusRuntime;
  readJson: <T>(uri: string) => Promise<T>;
  readBytes: (uri: string) => Promise<Uint8Array>;
  readFloats: (uri: string) => Promise<Float32Array>;
  writeBytes: (values: Uint8Array) => Promise<string>;
  writeFloats: (values: Float32Array) => Promise<string>;
  remove: (uri: string) => Promise<void>;
  verify: (input: {
    cropUri: string;
    candidates: Array<{ handle: string; referenceUri?: string; holo?: boolean }>;
  }) => Promise<{ scores: Record<string, number>; complete: boolean; warnings: string[] }>;
};
type ReaderConfig = {
  charset: string;
  strip: number[];
  slots: Array<{ cx: number; cy: number; w: number; h: number }>;
  denominators?: number[];
  codes?: Record<string, string>;
  marks?: Record<string, string>;
  joined_marks?: Record<string, string>;
  dx?: number[];
  dy?: number[];
  widths?: number[];
  height?: number;
};
const MEAN = [0.485, 0.456, 0.406],
  STD = [0.229, 0.224, 0.225];
const CLASSIFIER_LANGUAGES = [
  'en',
  'fr',
  'de',
  'es',
  'it',
  'pt',
  'ja',
  'ko',
  'zh-Hans',
  'zh-Hant',
  'th',
  'id',
];
function path(root: string, relative: string): string {
  if (
    !relative ||
    relative.startsWith('/') ||
    relative.includes('\\') ||
    relative.split('/').some((s) => s === '..' || s === '.') ||
    relative.includes(':')
  )
    throw Error('Chemin du pack invalide');
  return `${root.replace(/\/$/, '')}/${relative}`;
}
function numberOf(text: string) {
  const m = text.match(/^(\d+)\/(\d+)$/);
  return m ? `${+m[1]}/${+m[2]}` : undefined;
}
function clampRegion(cx: number, cy: number, w: number, h: number): number[] {
  const left = Math.max(0, cx - w / 2),
    top = Math.max(0, cy - h / 2);
  return [left, top, Math.min(1, cx + w / 2) - left, Math.min(1, cy + h / 2) - top];
}
function numberRegions(config: ReaderConfig): number[][] {
  const result: number[][] = [];
  for (const slot of config.slots)
    for (const dy of [-0.025, -0.012, 0, 0.012, 0.025])
      for (const dx of [-0.04, 0, 0.04])
        for (const scale of [0.92, 1.12])
          result.push(
            clampRegion(slot.cx + dx, slot.cy + dy, slot.w * 1.55 * scale, slot.h * 2.1 * scale),
          );
  return result;
}
function cornerRegions(config: ReaderConfig): number[][] {
  const result: number[][] = [];
  for (const slot of config.slots)
    for (const dy of config.dy ?? [-0.008, 0, 0.008])
      for (const dx of config.dx ?? [-0.03, -0.015, 0, 0.015, 0.03])
        for (const width of config.widths ?? [0.11, 0.14])
          result.push(
            clampRegion(slot.cx + dx, slot.cy + dy, width, slot.h * (config.height ?? 1.5)),
          );
  return result;
}
export function createPhotoRecognizer(
  io: RecognitionDependencies,
): (input: PhotoInput) => Promise<PhotoRecognition> {
  let busy = false;
  return async ({ photoUri, packRootUri, languages, signal }) => {
    if (busy) throw Error('Une reconnaissance est déjà en cours');
    if (!languages.length) throw Error('Sélectionnez au moins une langue');
    busy = true;
    const temporary = new Set<string>();
    const check = () => {
      if (signal?.aborted) throw Error('Reconnaissance annulée');
    };
    const remember = <T extends { uri: string }>(value: T) => {
      temporary.add(value.uri);
      return value;
    };
    async function prepare(uri: string, options: ImageTensorOptions, stage: string) {
      check();
      return remember(
        await atRecognitionStage(`${stage}.prepare`, () =>
          io.native.prepareImageTensor(uri, options),
        ),
      );
    }
    try {
      check();
      const pack = await io.readJson<RuntimePack>(path(packRootUri, 'runtime.json'));
      if (pack.index.dimensions !== 512 || !pack.catalogueVersion)
        throw Error('Pack de reconnaissance incompatible');
      if (
        !Array.isArray(pack.index.rowShards) ||
        !Number.isSafeInteger(pack.index.rowsPerShard) ||
        pack.index.rowsPerShard < 1 ||
        pack.index.rowsPerShard > 2048 ||
        !Number.isSafeInteger(pack.index.count) ||
        pack.index.count < 1 ||
        pack.index.rowShards.length !== Math.ceil(pack.index.count / pack.index.rowsPerShard)
      )
        throw Error('Ce pack utilise un ancien index. Installez la version mobile segmentée.');
      const [codes, heads, numberConfig, cornerConfig] = await Promise.all([
        io.readBytes(path(packRootUri, pack.index.languageCodes)),
        io.readJson<Record<string, number[] | number[][]>>(path(packRootUri, pack.heads)),
        io.readJson<ReaderConfig>(path(packRootUri, pack.numberReader)),
        io.readJson<ReaderConfig>(path(packRootUri, pack.cornerReader)),
      ]);
      if (codes.length !== pack.index.count) throw Error('Masque de langue incompatible');
      const allowed = new Set(languages.map(languageCode));
      const mask = Uint8Array.from(codes, (code) =>
        code !== 255 && allowed.has(languageCode(pack.index.languages[code] ?? '')) ? 1 : 0,
      );
      // Only metadata for returned neighbours is loaded; four bounded shards at most.
      const shards = new Map<number, IndexRow[]>();
      async function rowAt(index: number): Promise<IndexRow> {
        if (!Number.isSafeInteger(index) || index < 0 || index >= pack.index.count)
          throw Error('Ligne hors index');
        const shard = Math.floor(index / pack.index.rowsPerShard);
        let values = shards.get(shard);
        if (values) shards.delete(shard);
        else values = await io.readJson<IndexRow[]>(path(packRootUri, pack.index.rowShards[shard]));
        shards.set(shard, values);
        if (shards.size > 4) shards.delete(shards.keys().next().value!);
        const row = values[index % pack.index.rowsPerShard];
        if (!row) throw Error('Métadonnées de catalogue incomplètes');
        return row;
      }
      const maskUri = await io.writeBytes(mask);
      temporary.add(maskUri);
      async function search(feature: Float32Array): Promise<Match[]> {
        check();
        const nearest = await io.native.searchIndex(
          path(packRootUri, pack.index.embeddings),
          Array.from(feature),
          maskUri,
          20,
        );
        const found: Match[] = [],
          seen = new Set<string>();
        for (const hit of nearest) {
          const row = await rowAt(hit.index);
          if (
            !row.card ||
            !row.set ||
            !allowed.has(languageCode(row.language ?? row.catalog ?? ''))
          )
            continue;
          const key = printKey(row);
          if (seen.has(key)) continue;
          seen.add(key);
          const similarity = Math.round(hit.similarity * 1e4) / 1e4;
          found.push({ row, similarity, score: similarity, rowIndex: hit.index });
          if (found.length >= 10) return found;
        }
        return found;
      }
      async function infer(
        name: string,
        tensor: ImageTensor,
      ): Promise<Array<TensorOutput & { values: Float32Array }>> {
        check();
        const model = pack.models[name];
        if (!model) throw Error(`Modèle manquant : ${name}`);
        const outputs = await atRecognitionStage(
          `${name}.inference [${tensor.shape.join('x')}]`,
          () =>
            io.native.runTensor(
              path(packRootUri, model),
              tensor.uri,
              tensor.shape,
              pack.inputs?.[name] ?? (name === 'languageClassifier' ? 'image' : 'x'),
            ),
        );
        const values = [];
        for (const output of outputs) {
          remember(output);
          values.push({ ...output, values: await io.readFloats(output.uri) });
        }
        return values;
      }
      const detection = await prepare(photoUri, { detector: true }, 'detector');
      const detector = await infer('detector', detection);
      const heat = detector.find((x) => x.name === 'out0'),
        reg = detector.find((x) => x.name === 'out1'),
        corners = detector.find((x) => x.name === 'out2');
      if (!heat || !reg || !corners || !detection.gainX || !detection.gainY)
        throw Error('Sortie du détecteur invalide');
      const boxes = suppressContained(
        decodeDetector(
          heat.values,
          reg.values,
          corners.values,
          heat.shape[3],
          heat.shape[2],
          detection.gainX,
          detection.gainY,
        ),
      );
      // A bounded photo operation avoids an accidental 300-card inference queue. No silent truncation.
      if (boxes.filter((b) => b.score >= 0.2).length > 24)
        throw Error('Photographiez au maximum 24 cartes à la fois');
      const edge = (points: number[][]) =>
        points.some(
          (p) =>
            p[0] < 0.005 * Math.max(detection.width, detection.height) ||
            p[1] < 0.005 * Math.max(detection.width, detection.height) ||
            p[0] > detection.width - 0.005 * Math.max(detection.width, detection.height) ||
            p[1] > detection.height - 0.005 * Math.max(detection.width, detection.height),
        );
      const secure = boxes.filter((b) => b.score >= 0.2),
        clear = secure.filter((b) => !edge(b.points));
      const areas = (clear.length ? clear : secure)
        .map((b) => area(b.points))
        .sort((a, b) => a - b);
      const median = areas.length ? areas[Math.floor(areas.length / 2)] : 0;
      const work: Array<{
        box: (typeof boxes)[number];
        points: number[][];
        feature: Float32Array;
        matches: Match[];
        back: number;
      }> = [];
      for (const box of boxes) {
        if (edge(box.points) && area(box.points) < 0.6 * median) continue;
        const ordered = orderCorners(box.points),
          rolls: Array<{
            points: number[][];
            feature: Float32Array;
            matches: Match[];
            up: number;
          }> = [];
        for (let roll = 0; roll < 4; roll++) {
          const points = [...ordered.slice(roll), ...ordered.slice(0, roll)];
          const crop = remember(await io.native.warpImage(photoUri, points, 384, 536));
          const tensor = await prepare(
            crop.uri,
            {
              width: 224,
              height: 224,
              centerCrop: true,
              mean: MEAN,
              std: STD,
            },
            'matcher',
          );
          const output = (await infer('matcher', tensor))[0];
          const feature = normalize(output.values);
          if (feature.length !== 512) throw Error('Empreinte incompatible');
          rolls.push({
            points,
            feature,
            matches: await search(feature),
            up: upright(feature, heads),
          });
        }
        let selected = rolls.reduce((a, b) => (a.up >= b.up ? a : b));
        const visual = rolls.reduce((a, b) =>
          (a.matches[0]?.similarity ?? -2) >= (b.matches[0]?.similarity ?? -2) ? a : b,
        );
        if (
          (visual.matches[0]?.similarity ?? -2) >= (selected.matches[0]?.similarity ?? -2) + 0.08 &&
          (visual.matches[0]?.similarity ?? -2) >= 0.9
        )
          selected = visual;
        else if (!edge(box.points)) {
          const opposite = rolls[(rolls.indexOf(selected) + 2) % 4];
          if (
            opposite.matches[0]?.row.name === selected.matches[0]?.row.name &&
            (opposite.matches[0]?.similarity ?? -2) >=
              (selected.matches[0]?.similarity ?? -2) + 0.02 &&
            (opposite.matches[0]?.similarity ?? -2) >= 0.8
          )
            selected = opposite;
        }
        const back = dot(selected.feature, heads.back_prototype as number[]),
          similarity = selected.matches[0]?.similarity ?? -2;
        if (box.score >= 0.2 && box.score < 0.35 && similarity < 0.7 && back < 0.6) continue;
        if (
          box.score < 0.2 &&
          (similarity < 0.8 ||
            work.some(
              (w) =>
                area(intersection(box.points, w.points)) /
                  Math.min(area(box.points), area(w.points)) >=
                0.5,
            ))
        )
          continue;
        work.push({ box, ...selected, back });
      }
      const releases = new Map<string, number>();
      for (const w of work) {
        const r = w.matches[0]?.row.release;
        if (r) releases.set(r, (releases.get(r) ?? 0) + 1);
      }
      let pickerRows: Array<{ print: string; group: string }> | undefined;
      const cards: RecognizedCard[] = [];
      for (const w of work) {
        const crop = remember(await io.native.warpImage(photoUri, w.points, 960, 1340));
        const warnings: string[] = [];
        const languageParts = [];
        for (const [region, height] of [
          [[0, 0.02, 0.75, 0.09], 80],
          [[0, 0.88, 0.75, 0.11], 80],
          [[0.04, 0.58, 0.92, 0.26], 176],
        ] as [number[], number][]) {
          const t = await prepare(
            crop.uri,
            {
              width: 448,
              height,
              regions: [region],
              mean: MEAN,
              std: STD,
            },
            'languageClassifier',
          );
          languageParts.push(await io.readFloats(t.uri));
        }
        const languageValues = new Float32Array(3 * 336 * 448);
        let offset = 0;
        for (let p = 0; p < 3; p++) {
          const size = languageParts[p].length / 3;
          for (let c = 0; c < 3; c++)
            languageValues.set(
              languageParts[p].subarray(c * size, (c + 1) * size),
              c * 336 * 448 + offset,
            );
          offset += size;
        }
        const languageUri = await io.writeFloats(languageValues);
        temporary.add(languageUri);
        const logits = (
          await infer('languageClassifier', {
            uri: languageUri,
            shape: [1, 3, 336, 448],
            width: 448,
            height: 336,
          })
        )[0].values;
        const probabilities = softmax(logits),
          best = probabilities.indexOf(Math.max(...probabilities));
        let languageGuess =
          probabilities[best] >= 0.94
            ? { language: CLASSIFIER_LANGUAGES[best], confidence: probabilities[best] }
            : undefined;
        const numberTensor = await prepare(
          crop.uri,
          {
            width: 384,
            height: 48,
            gray: true,
            preserveAspect: true,
            regions: numberRegions(numberConfig),
          },
          'numberReader',
        );
        const numberOutput = (await infer('numberReader', numberTensor))[0];
        const reading = voteNumber(
          decodeCTC(numberOutput.values, numberOutput.shape, numberConfig.charset),
          numberConfig.denominators ?? [],
        );
        const fits = new Map<string, number>();
        const unique = [
          ...new Set(
            w.matches.map((m) => numberOf(m.row.number ?? '')).filter((v): v is string => !!v),
          ),
        ];
        if (unique.length >= 2) {
          const probabilities = prepareCtcProbabilities(numberOutput.values, numberOutput.shape);
          for (const num of [
            ...unique,
            ...(reading?.n && reading.d ? [`${reading.n}/${reading.d}`] : []),
          ]) {
            if (fits.has(num)) continue;
            const [n, d] = num.split('/'),
              spellings = new Set([
                num,
                `${n.padStart(d.length, '0')}/${d}`,
                ...w.matches
                  .filter((m) => numberOf(m.row.number ?? '') === num)
                  .map((m) => m.row.number!),
              ]);
            let ll = -Infinity;
            const scorers = [...spellings].map((text) =>
              createCtcTargetScorer(probabilities, text, numberConfig.charset),
            );
            for (let b = 0; b < numberOutput.shape[0]; b++) {
              for (const score of scorers) ll = Math.max(ll, score(b));
              if (b % 32 === 31) {
                check();
                await new Promise<void>((resolve) => setTimeout(resolve, 0));
              }
            }
            fits.set(num, Math.round(ll * 1000) / 1000);
          }
        }
        const fitBest = Math.max(-Infinity, ...unique.map((n) => fits.get(n) ?? -Infinity));
        const abstain =
          !!reading?.d &&
          reading.votes >= 10 &&
          !unique.includes(reading.text) &&
          (fits.get(reading.text) ?? -Infinity) >= fitBest + 1;
        const pickScores = new Map<string, number>();
        if (pack.pickerIndex && w.matches.length > 1) {
          if (!pickerRows)
            pickerRows = await io.readJson<Array<{ print: string; group: string }>>(
              path(packRootUri, pack.pickerIndex.rows),
            );
          const group = pickerRows.find((row) => row.print === printKey(w.matches[0].row))?.group;
          if (group) {
            const tensor = await prepare(
              crop.uri,
              {
                width: 320,
                height: 448,
                mean: [0.5, 0.5, 0.5],
                std: [0.5, 0.5, 0.5],
              },
              'picker',
            );
            const f = normalize((await infer('picker', tensor))[0].values);
            const pickMask = await io.writeBytes(
              Uint8Array.from(pickerRows, (row) => (row.group === group ? 1 : 0)),
            );
            temporary.add(pickMask);
            const nearest = await io.native.searchIndex(
              path(packRootUri, pack.pickerIndex.embeddings),
              Array.from(f),
              pickMask,
              100,
            );
            for (const hit of nearest) {
              const key = pickerRows[hit.index].print;
              pickScores.set(key, Math.max(hit.similarity, pickScores.get(key) ?? -2));
            }
          }
        }
        const pickBest = Math.max(-Infinity, ...pickScores.values());
        for (const m of w.matches) {
          let score = m.similarity;
          const num = numberOf(m.row.number ?? '');
          if (reading && reading.votes >= 5) {
            if (reading.d && num === reading.text) score += 0.2;
            else if (
              !reading.d &&
              reading.code &&
              (m.row.number ?? '').replace(/[^A-Z0-9]/gi, '').toUpperCase() ===
                reading.code.replace(/[^A-Z0-9]/gi, '').toUpperCase()
            )
              score += 0.04;
          }
          if (
            m.row.release &&
            (releases.get(m.row.release) ?? 0) >
              (w.matches[0]?.row.release === m.row.release ? 1 : 0)
          )
            score += 0.03;
          const twins = w.matches.filter(
            (other) =>
              m.row.artwork_group &&
              other.row.artwork_group === m.row.artwork_group &&
              other.similarity >=
                Math.max(
                  ...w.matches
                    .filter((x) => x.row.artwork_group === m.row.artwork_group)
                    .map((x) => x.similarity),
                ) -
                  0.02,
          );
          if (
            twins.length > 1 &&
            m ===
              twins.reduce((a, b) =>
                (a.row.release_date ?? '9999') <= (b.row.release_date ?? '9999') ? a : b,
              )
          )
            score += 0.008;
          if (pickScores.has(printKey(m.row)))
            score += 0.1 * (pickScores.get(printKey(m.row))! - pickBest);
          if (fitBest >= -5 && !abstain)
            score += 0.2 * (num ? Math.max(-1, ((fits.get(num) ?? -Infinity) - fitBest) / 5) : -1);
          score += 0.02 * (m.row.scan_prior ?? 0);
          m.score = score;
        }
        w.matches.sort((a, b) => b.score - a.score);
        // Corner evidence differentiates Chinese scripts and Spanish variants without collapsing their identities.
        const cornerTensor = await prepare(
          crop.uri,
          {
            width: 384,
            height: 48,
            gray: true,
            preserveAspect: true,
            regions: cornerRegions(cornerConfig),
          },
          'cornerReader',
        );
        const cornerOutput = (await infer('cornerReader', cornerTensor))[0];
        const cornerReads = decodeCTC(
          cornerOutput.values,
          cornerOutput.shape,
          cornerConfig.charset,
        );
        const counts = new Map<string, number>();
        for (const r of cornerReads)
          if (/[A-Z]/.test(r.text) && !r.text.includes('/'))
            counts.set(r.text, (counts.get(r.text) ?? 0) + 1);
        const cornerRead = [...counts].sort((a, b) => b[1] - a[1])[0];
        if (cornerRead && cornerRead[1] >= 5) {
          const printedMark = cornerRead[0].match(/\s([A-Z]+)$/)?.[1];
          const markedLanguage = printedMark
            ? cornerConfig.marks?.[printedMark]
            : Object.entries(cornerConfig.joined_marks ?? {}).find(([mark]) =>
                cornerRead[0].endsWith(mark),
              )?.[1];
          const languagesFound = new Set(
            w.matches
              .filter(
                (m) =>
                  cornerConfig.codes?.[m.row.set ?? ''] === cornerRead[0] &&
                  languageCode(m.row.language ?? m.row.catalog ?? '') === markedLanguage,
              )
              .map((m) => languageCode(m.row.language ?? m.row.catalog ?? '')),
          );
          if (languagesFound.size === 1) {
            const language = [...languagesFound][0];
            const candidate = w.matches.find(
              (m) => languageCode(m.row.language ?? m.row.catalog ?? '') === language,
            );
            if (candidate && candidate.similarity >= (w.matches[0]?.similarity ?? 0) - 0.06) {
              if (!languageGuess || languageGuess.language === language)
                languageGuess = { language, confidence: 1 };
              else {
                languageGuess = undefined;
                warnings.push('La lecture du code et la langue détectée divergent.');
              }
            }
          }
        }
        if (languageGuess) {
          const top = w.matches[0],
            linked = w.matches.find(
              (m) =>
                languageCode(m.row.language ?? m.row.catalog ?? '') === languageGuess!.language &&
                m.row.same_card &&
                m.row.same_card === top?.row.same_card &&
                m.similarity >= (top?.similarity ?? 0) - 0.03,
            );
          if (linked) {
            w.matches.splice(w.matches.indexOf(linked), 1);
            w.matches.unshift(linked);
          }
        }
        const top = w.matches[0];
        const siblings = w.matches
          .filter(
            (m) =>
              m === top ||
              (top?.row.artwork_group && m.row.artwork_group === top.row.artwork_group) ||
              m.row.name?.toLowerCase() === top?.row.name?.toLowerCase(),
          )
          .slice(0, 5);
        const verified = await io.verify({
          cropUri: crop.uri,
          candidates: siblings.map((m) => {
            const relative = pack.references?.[m.row.handle] ?? pack.references?.[printKey(m.row)];
            return {
              handle: m.row.handle,
              referenceUri: relative ? path(packRootUri, relative) : undefined,
              holo:
                /holo/i.test(m.row.default_finish ?? m.row.rarity ?? '') &&
                !/reverse/i.test(m.row.default_finish ?? ''),
            };
          }),
        });
        if (Object.keys(verified.scores).length >= 2) {
          const maximum = Math.max(...Object.values(verified.scores));
          for (const m of w.matches)
            if (verified.scores[m.row.handle] !== undefined)
              m.score += 0.1 * (verified.scores[m.row.handle] - maximum);
          w.matches.sort((a, b) => b.score - a.score);
        }
        warnings.push(...verified.warnings);
        if (!pack.pickerIndex) warnings.push('Galerie des variantes absente.');
        const candidateCards = w.matches.map((m) => ({
          card: {
            reference: {
              provider: 'cardcorpus' as const,
              setId: m.row.set!,
              cardId: m.row.card!,
              printedLanguage: languageCode(m.row.language ?? m.row.catalog ?? ''),
              catalogueVersion: pack.catalogueVersion,
              ...(m.row.variant ? { variantId: m.row.variant } : {}),
            },
            name: m.row.name ?? m.row.card!,
            setName: m.row.set_name ?? m.row.set!,
            printedNumber: m.row.number ?? '',
            image:
              pack.references?.[m.row.handle] || pack.references?.[printKey(m.row)]
                ? path(
                    packRootUri,
                    (pack.references?.[m.row.handle] ?? pack.references?.[printKey(m.row)])!,
                  )
                : m.row.picture
                  ? `https://img.cardcorpus.com/s1/960/${encodeURIComponent(m.row.picture)}.avif`
                  : undefined,
          },
          finish: m.row.default_finish,
          similarity: m.similarity,
          score: m.score,
        }));
        // No automatic confirmation: even a strong retrieval needs the user's exact-print check.
        // Until phone-level calibration and upstream correction parity are validated,
        // never advertise an autonomous certainty level from similarity alone.
        const quality = w.back >= 0.6 ? 'back' : 'unsure';
        cards.push({
          candidates: candidateCards,
          languageGuess,
          verification: verified.complete ? 'complete' : 'incomplete',
          warnings: [...new Set(warnings)],
          quality,
          corners: w.points,
        });
      }
      check();
      return { cards, width: detection.width, height: detection.height };
    } finally {
      for (const uri of temporary) await io.remove(uri).catch(() => {});
      busy = false;
    }
  };
}
