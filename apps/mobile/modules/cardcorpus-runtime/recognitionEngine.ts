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
  /** iOS: compiled Core ML models by network and exact input shape ("1x3x224x224"). */
  coremlModels?: Record<string, Record<string, string>>;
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
export type RecognitionTimings = {
  totalMs: number;
  warmup: 'ready' | 'running' | 'cold';
  stages: Array<{ stage: string; ms: number; count: number }>;
};
export type PhotoRecognition = {
  cards: RecognizedCard[];
  width: number;
  height: number;
  /** Present only for debug scans. */
  timings?: RecognitionTimings;
};
export type PhotoInput = {
  photoUri: string;
  packRootUri: string;
  languages: string[];
  signal?: AbortSignal;
  debug?: boolean;
  /** Prefer the pack's Core ML models; any missing or failing shape runs on ONNX. */
  coreml?: boolean;
};
const STAGE_LABELS: Record<string, string> = {
  detector: 'détecteur',
  matcher: 'empreinte visuelle',
  languageClassifier: 'langue',
  numberReader: 'lecture du numéro',
  cornerReader: 'lecture du coin',
  picker: 'variantes',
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
    candidates: Array<{
      handle: string;
      referenceUri?: string;
      holo?: boolean;
    }>;
  }) => Promise<{
    scores: Record<string, number>;
    complete: boolean;
    warnings: string[];
  }>;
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
/** Six central crops per slot are read first; the remaining crops only when those disagree.
 * Both passes together cover exactly the original grid. */
function taggedNumberRegions(config: ReaderConfig) {
  const result: Array<{ region: number[]; quick: boolean }> = [];
  for (const slot of config.slots)
    for (const dy of [-0.025, -0.012, 0, 0.012, 0.025])
      for (const dx of [-0.04, 0, 0.04])
        for (const scale of [0.92, 1.12])
          result.push({
            region: clampRegion(
              slot.cx + dx,
              slot.cy + dy,
              slot.w * 1.55 * scale,
              slot.h * 2.1 * scale,
            ),
            quick: dx === 0 && Math.abs(dy) <= 0.012,
          });
  return result;
}
function taggedCornerRegions(config: ReaderConfig) {
  const dys = config.dy ?? [-0.008, 0, 0.008],
    dxs = config.dx ?? [-0.03, -0.015, 0, 0.015, 0.03];
  const middle = (values: number[], keep: number) => {
    const start = Math.max(0, Math.floor((values.length - keep) / 2));
    return new Set(values.slice(start, start + keep));
  };
  const quickDy = middle(dys, 1),
    quickDx = middle(dxs, 3);
  const result: Array<{ region: number[]; quick: boolean }> = [];
  for (const slot of config.slots)
    for (const dy of dys)
      for (const dx of dxs)
        for (const width of config.widths ?? [0.11, 0.14])
          result.push({
            region: clampRegion(slot.cx + dx, slot.cy + dy, width, slot.h * (config.height ?? 1.5)),
            quick: quickDy.has(dy) && quickDx.has(dx),
          });
  return result;
}
const splitRegions = (tagged: Array<{ region: number[]; quick: boolean }>) => ({
  quick: tagged.filter((item) => item.quick).map((item) => item.region),
  rest: tagged.filter((item) => !item.quick).map((item) => item.region),
  total: tagged.length,
});
type PackContext = {
  root: string;
  pack: RuntimePack;
  codes: Uint8Array;
  heads: Record<string, number[] | number[][]>;
  numberConfig: ReaderConfig;
  cornerConfig: ReaderConfig;
  // Metadata for returned neighbours only; a bounded LRU of shards survives between scans.
  shards: Map<number, IndexRow[]>;
  // Rows returned by the native shard reader.
  rows: Map<number, IndexRow>;
  pickerRows?: Promise<Array<{ print: string; group: string }>>;
  // Per language selection; a few are kept so a background warm-up never deletes a scan's mask.
  masks: Map<string, Promise<string>>;
};
export type PhotoRecognizer = ((input: PhotoInput) => Promise<PhotoRecognition>) & {
  /** Loads pack metadata, the language mask, every network session and the index ahead of a scan. */
  warm(input: { packRootUri: string; languages: string[]; coreml?: boolean }): Promise<void>;
};
export function createPhotoRecognizer(io: RecognitionDependencies): PhotoRecognizer {
  let busy = false;
  let context: { root: string; value: Promise<PackContext> } | undefined;
  const warming = new Map<string, Promise<void>>();
  const warmed = new Set<string>();
  const warmKey = (root: string, languages: string[]) =>
    `${root}|${[...new Set(languages.map(languageCode))].sort().join(',')}`;
  async function readContext(root: string): Promise<PackContext> {
    const pack = await io.readJson<RuntimePack>(path(root, 'runtime.json'));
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
      io.readBytes(path(root, pack.index.languageCodes)),
      io.readJson<Record<string, number[] | number[][]>>(path(root, pack.heads)),
      io.readJson<ReaderConfig>(path(root, pack.numberReader)),
      io.readJson<ReaderConfig>(path(root, pack.cornerReader)),
    ]);
    if (codes.length !== pack.index.count) throw Error('Masque de langue incompatible');
    return {
      root,
      pack,
      codes,
      heads,
      numberConfig,
      cornerConfig,
      shards: new Map(),
      rows: new Map(),
      masks: new Map(),
    };
  }
  function contextFor(root: string): Promise<PackContext> {
    if (context?.root === root) return context.value;
    const previous = context?.value;
    const value = readContext(root);
    context = { root, value };
    // A failed read must not poison later scans; an abandoned pack's mask is cache garbage.
    value.catch(() => {
      if (context?.value === value) context = undefined;
    });
    void previous
      ?.then((old) => Promise.all([...old.masks.values()].map((uri) => uri.then(io.remove))))
      .catch(() => {});
    return value;
  }
  function maskFor(ctx: PackContext, languages: string[]): Promise<string> {
    const allowed = new Set(languages.map(languageCode));
    const key = [...allowed].sort().join(',');
    const existing = ctx.masks.get(key);
    if (existing) {
      ctx.masks.delete(key);
      ctx.masks.set(key, existing);
      return existing;
    }
    const uri = io.writeBytes(
      Uint8Array.from(ctx.codes, (code) =>
        code !== 255 && allowed.has(languageCode(ctx.pack.index.languages[code] ?? '')) ? 1 : 0,
      ),
    );
    ctx.masks.set(key, uri);
    uri.catch(() => {
      if (ctx.masks.get(key) === uri) ctx.masks.delete(key);
    });
    if (ctx.masks.size > 4) {
      const [oldest, old] = ctx.masks.entries().next().value!;
      ctx.masks.delete(oldest);
      void old.then(io.remove).catch(() => {});
    }
    return uri;
  }
  function pickerRowsFor(ctx: PackContext) {
    if (!ctx.pack.pickerIndex) return undefined;
    ctx.pickerRows ??= io.readJson<Array<{ print: string; group: string }>>(
      path(ctx.root, ctx.pack.pickerIndex.rows),
    );
    ctx.pickerRows.catch(() => (ctx.pickerRows = undefined));
    return ctx.pickerRows;
  }
  const inputName = (pack: RuntimePack, name: string) =>
    pack.inputs?.[name] ?? (name === 'languageClassifier' ? 'image' : 'x');
  // A Core ML shape that failed once (absent shape, older iOS, runtime error) stays on ONNX.
  const coremlFailures = new Map<string, string>();
  function coremlModel(
    pack: RuntimePack,
    root: string,
    name: string,
    shape: number[],
    enabled: boolean,
  ) {
    if (!enabled || !io.native.runCoreMLTensor) return undefined;
    const key = `${root}|${name}|${shape.join('x')}`;
    const relative = pack.coremlModels?.[name]?.[shape.join('x')];
    return relative && !coremlFailures.has(key) ? { key, uri: path(root, relative) } : undefined;
  }
  async function warmNow(packRootUri: string, languages: string[], coreml: boolean) {
    const ctx = await contextFor(packRootUri);
    const { pack } = ctx;
    if (languages.length) await maskFor(ctx, languages);
    await pickerRowsFor(ctx);
    const native = io.native;
    const warmModel = async (name: string, shape: number[]) => {
      const cm = coremlModel(pack, packRootUri, name, shape, coreml);
      if (cm && native.warmCoreMLModel) {
        try {
          await native.warmCoreMLModel(cm.uri, shape, inputName(pack, name));
          return;
        } catch (e) {
          coremlFailures.set(cm.key, e instanceof Error ? e.message : String(e));
        }
      }
      if (native.warmModel && pack.models[name])
        await native.warmModel(path(packRootUri, pack.models[name]), shape, inputName(pack, name));
    };
    // Scan order: a portrait camera photo first needs the detector, matcher and index.
    await warmModel('detector', [1, 3, 1280, 960]);
    await warmModel('matcher', [1, 3, 224, 224]);
    await native.preloadIndex?.(path(packRootUri, pack.index.embeddings), pack.index.dimensions);
    await warmModel('languageClassifier', [1, 3, 336, 448]);
    for (const [name, tagged] of [
      ['numberReader', taggedNumberRegions(ctx.numberConfig)],
      ['cornerReader', taggedCornerRegions(ctx.cornerConfig)],
    ] as const) {
      const { quick, rest } = splitRegions(tagged);
      await warmModel(name, [quick.length, 1, 48, 384]);
      if (rest.length) await warmModel(name, [rest.length, 1, 48, 384]);
    }
    if (pack.pickerIndex) {
      await warmModel('picker', [1, 3, 448, 320]);
      await native.preloadIndex?.(
        path(packRootUri, pack.pickerIndex.embeddings),
        pack.pickerIndex.dimensions,
      );
    }
  }
  function warm({
    packRootUri,
    languages,
    coreml = false,
  }: {
    packRootUri: string;
    languages: string[];
    coreml?: boolean;
  }) {
    const key = `${warmKey(packRootUri, languages)}|${coreml}`;
    let pending = warming.get(key);
    if (!pending) {
      pending = warmNow(packRootUri, languages, coreml)
        .then(() => void warmed.add(key))
        .finally(() => warming.delete(key));
      warming.set(key, pending);
    }
    return pending;
  }
  const recognize = async ({
    photoUri,
    packRootUri,
    languages,
    signal,
    debug,
    coreml = false,
  }: PhotoInput) => {
    if (busy) throw Error('Une reconnaissance est déjà en cours');
    if (!languages.length) throw Error('Sélectionnez au moins une langue');
    busy = true;
    const startedAt = Date.now();
    const key = `${warmKey(packRootUri, languages)}|${coreml}`;
    const warmup = warming.has(key) ? 'running' : warmed.has(key) ? 'ready' : 'cold';
    const stages = new Map<string, { ms: number; count: number }>();
    async function timed<T>(stage: string, work: () => Promise<T>): Promise<T> {
      const start = Date.now();
      try {
        return await work();
      } finally {
        const entry = stages.get(stage) ?? { ms: 0, count: 0 };
        entry.ms += Date.now() - start;
        entry.count++;
        stages.set(stage, entry);
      }
    }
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
        await timed(`Préparation · ${STAGE_LABELS[stage] ?? stage}`, () =>
          atRecognitionStage(`${stage}.prepare`, () => io.native.prepareImageTensor(uri, options)),
        ),
      );
    }
    try {
      check();
      const ctx = await timed('Pack et masque de langue', () => contextFor(packRootUri));
      const { pack, heads, numberConfig, cornerConfig, shards } = ctx;
      const allowed = new Set(languages.map(languageCode));
      // Native readers parse a shard off the JS thread and return only the requested rows.
      async function loadRows(indices: number[]) {
        const missing = indices.filter((index) => !ctx.rows.has(index));
        if (!missing.length || !io.native.readIndexRows) return;
        const byShard = new Map<number, number[]>();
        for (const index of missing) {
          if (!Number.isSafeInteger(index) || index < 0 || index >= pack.index.count)
            throw Error('Ligne hors index');
          const shard = Math.floor(index / pack.index.rowsPerShard);
          byShard.set(shard, [...(byShard.get(shard) ?? []), index]);
        }
        await Promise.all(
          [...byShard].map(async ([shard, members]) => {
            const rows = await io.native.readIndexRows!(
              path(packRootUri, pack.index.rowShards[shard]),
              members.map((index) => index % pack.index.rowsPerShard),
            );
            members.forEach((index, position) => {
              const row = rows[position] as IndexRow | undefined;
              if (row?.handle) ctx.rows.set(index, row);
            });
          }),
        );
        while (ctx.rows.size > 20000) ctx.rows.delete(ctx.rows.keys().next().value!);
      }
      async function rowAt(index: number): Promise<IndexRow> {
        if (!Number.isSafeInteger(index) || index < 0 || index >= pack.index.count)
          throw Error('Ligne hors index');
        if (io.native.readIndexRows) {
          await loadRows([index]);
          const row = ctx.rows.get(index);
          if (!row) throw Error('Métadonnées de catalogue incomplètes');
          return row;
        }
        const shard = Math.floor(index / pack.index.rowsPerShard);
        let values = shards.get(shard);
        if (values) shards.delete(shard);
        else values = await io.readJson<IndexRow[]>(path(packRootUri, pack.index.rowShards[shard]));
        shards.set(shard, values);
        if (shards.size > 16) shards.delete(shards.keys().next().value!);
        const row = values[index % pack.index.rowsPerShard];
        if (!row) throw Error('Métadonnées de catalogue incomplètes');
        return row;
      }
      const maskUri = await timed('Pack et masque de langue', () => maskFor(ctx, languages));
      type Hits = Array<{ index: number; similarity: number }>;
      async function searchMany(features: Float32Array[]): Promise<Hits[]> {
        check();
        const embeddings = path(packRootUri, pack.index.embeddings);
        const batches = await timed('Recherche dans l’index', async () =>
          io.native.searchIndexBatch
            ? await io.native.searchIndexBatch(
                embeddings,
                features.map((feature) => Array.from(feature)),
                maskUri,
                20,
              )
            : await Promise.all(
                features.map((feature) =>
                  io.native.searchIndex(embeddings, Array.from(feature), maskUri, 20),
                ),
              ),
        );
        return batches;
      }
      /** `limit` 1 is enough to choose an orientation or reject a box; same first match as the full list. */
      async function matchesOf(nearest: Hits, limit = 10) {
        const found: Match[] = [],
          seen = new Set<string>();
        if (limit > 1) await loadRows(nearest.map((hit) => hit.index));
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
          found.push({
            row,
            similarity,
            score: similarity,
            rowIndex: hit.index,
          });
          if (found.length >= limit) return found;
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
        const cm = coremlModel(pack, packRootUri, name, tensor.shape, coreml);
        const label = `Inférence · ${STAGE_LABELS[name] ?? name}${cm ? ' · Core ML' : ''}`;
        return timed(label, async () => {
          let outputs: TensorOutput[] | undefined;
          if (cm)
            try {
              outputs = await io.native.runCoreMLTensor!(
                cm.uri,
                tensor.uri,
                tensor.shape,
                inputName(pack, name),
              );
            } catch (e) {
              coremlFailures.set(cm.key, e instanceof Error ? e.message : String(e));
            }
          outputs ??= await atRecognitionStage(
            `${name}.inference [${tensor.shape.join('x')}]`,
            () =>
              io.native.runTensor(
                path(packRootUri, model),
                tensor.uri,
                tensor.shape,
                inputName(pack, name),
              ),
          );
          const values = [];
          for (const output of outputs) {
            remember(output);
            values.push({ ...output, values: await io.readFloats(output.uri) });
          }
          return values;
        });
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
            nearest: Hits;
            matches: Match[];
            up: number;
          }> = [];
        for (let roll = 0; roll < 4; roll++) {
          const points = [...ordered.slice(roll), ...ordered.slice(0, roll)];
          const crop = remember(
            await timed('Redressement', () => io.native.warpImage(photoUri, points, 384, 536)),
          );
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
            nearest: [],
            matches: [],
            up: upright(feature, heads),
          });
        }
        // One pass over the index serves all four orientations.
        const rollHits = await searchMany(rolls.map((r) => r.feature));
        for (const [index, r] of rolls.entries()) {
          r.nearest = rollHits[index];
          r.matches = await timed('Métadonnées du catalogue', () => matchesOf(r.nearest, 1));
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
        const matches = await timed('Métadonnées du catalogue', () => matchesOf(selected.nearest));
        work.push({ box, points: selected.points, feature: selected.feature, matches, back });
      }
      const releases = new Map<string, number>();
      for (const w of work) {
        const r = w.matches[0]?.row.release;
        if (r) releases.set(r, (releases.get(r) ?? 0) + 1);
      }
      const cards: RecognizedCard[] = [];
      for (const w of work) {
        const crop = remember(
          await timed('Redressement', () => io.native.warpImage(photoUri, w.points, 960, 1340)),
        );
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
            ? {
                language: CLASSIFIER_LANGUAGES[best],
                confidence: probabilities[best],
              }
            : undefined;
        const unique = [
          ...new Set(
            w.matches.map((m) => numberOf(m.row.number ?? '')).filter((v): v is string => !!v),
          ),
        ];
        async function readStrips(
          name: 'numberReader' | 'cornerReader',
          config: ReaderConfig,
          regions: number[][],
        ) {
          const tensor = await prepare(
            crop.uri,
            { width: 384, height: 48, gray: true, preserveAspect: true, regions },
            name,
          );
          const output = (await infer(name, tensor))[0];
          return { output, reads: decodeCTC(output.values, output.shape, config.charset) };
        }
        const compact = (value: string) => value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
        const numberPasses = splitRegions(taggedNumberRegions(numberConfig));
        const firstNumbers = await readStrips('numberReader', numberConfig, numberPasses.quick);
        const numberOutputs = [firstNumbers.output];
        let reading = voteNumber(firstNumbers.reads, numberConfig.denominators ?? []);
        // Four agreeing central crops naming a visual candidate settle the number; their votes are
        // scaled to the full grid so ranking thresholds keep their meaning. Otherwise the remaining
        // crops are read and merged, which is exactly the original full-grid reading.
        const quickAgrees =
          !!reading &&
          reading.votes >= 4 &&
          (reading.d
            ? unique.includes(reading.text)
            : !!reading.code &&
              w.matches.some((m) => compact(m.row.number ?? '') === compact(reading!.code!)));
        if (quickAgrees)
          reading = {
            ...reading!,
            votes: Math.round((reading!.votes * numberPasses.total) / numberPasses.quick.length),
          };
        else if (numberPasses.rest.length) {
          const rest = await readStrips('numberReader', numberConfig, numberPasses.rest);
          numberOutputs.push(rest.output);
          reading = voteNumber(
            [...firstNumbers.reads, ...rest.reads],
            numberConfig.denominators ?? [],
          );
        }
        const fits = new Map<string, number>();
        if (unique.length >= 2)
          await timed('Score du numéro', async () => {
            const groups: Array<{ num: string; spellings: string[] }> = [];
            for (const num of [
              ...unique,
              ...(reading?.n && reading.d ? [`${reading.n}/${reading.d}`] : []),
            ]) {
              if (groups.some((group) => group.num === num)) continue;
              const [n, d] = num.split('/');
              groups.push({
                num,
                spellings: [
                  ...new Set([
                    num,
                    `${n.padStart(d.length, '0')}/${d}`,
                    ...w.matches
                      .filter((m) => numberOf(m.row.number ?? '') === num)
                      .map((m) => m.row.number!),
                  ]),
                ],
              });
            }
            // Best likelihood over every strip of every pass, as over the original single batch.
            const best = groups.map(() => -Infinity);
            for (const numberOutput of numberOutputs) {
              if (io.native.scoreCtcTargets) {
                const scores = await io.native.scoreCtcTargets(
                  numberOutput.uri,
                  numberOutput.shape,
                  numberConfig.charset,
                  groups.map((group) => group.spellings),
                );
                scores.forEach((score, index) => (best[index] = Math.max(best[index], score)));
                continue;
              }
              let lastYield = Date.now();
              const probabilities = prepareCtcProbabilities(
                numberOutput.values,
                numberOutput.shape,
              );
              for (const [index, { spellings }] of groups.entries()) {
                const scorers = spellings.map((text) =>
                  createCtcTargetScorer(probabilities, text, numberConfig.charset),
                );
                for (let b = 0; b < numberOutput.shape[0]; b++) {
                  for (const score of scorers) best[index] = Math.max(best[index], score(b));
                  // Each timer yield can cost a frame; yield by elapsed time, not by strip count.
                  if (Date.now() - lastYield > 50) {
                    check();
                    await new Promise<void>((resolve) => setTimeout(resolve, 0));
                    lastYield = Date.now();
                  }
                }
              }
            }
            groups.forEach((group, index) =>
              fits.set(group.num, Math.round(best[index] * 1000) / 1000),
            );
          });
        const fitBest = Math.max(-Infinity, ...unique.map((n) => fits.get(n) ?? -Infinity));
        const abstain =
          !!reading?.d &&
          reading.votes >= 10 &&
          !unique.includes(reading.text) &&
          (fits.get(reading.text) ?? -Infinity) >= fitBest + 1;
        const pickScores = new Map<string, number>();
        if (pack.pickerIndex && w.matches.length > 1) {
          const pickerRows = (await pickerRowsFor(ctx))!;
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
            const nearest = await timed('Recherche des variantes', () =>
              io.native.searchIndex(
                path(packRootUri, pack.pickerIndex!.embeddings),
                Array.from(f),
                pickMask,
                100,
              ),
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
        // With a confident classifier and every candidate in that language it can only confirm it.
        const cornerUseful =
          !languageGuess ||
          w.matches.some(
            (m) => languageCode(m.row.language ?? m.row.catalog ?? '') !== languageGuess!.language,
          );
        if (cornerUseful) {
          const cornerPasses = splitRegions(taggedCornerRegions(cornerConfig));
          const tally = (reads: Array<{ text: string }>) => {
            const counts = new Map<string, number>();
            for (const r of reads)
              if (/[A-Z]/.test(r.text) && !r.text.includes('/'))
                counts.set(r.text, (counts.get(r.text) ?? 0) + 1);
            return [...counts].sort((a, b) => b[1] - a[1])[0];
          };
          const firstCorner = await readStrips('cornerReader', cornerConfig, cornerPasses.quick);
          let cornerRead = tally(firstCorner.reads);
          // Same two-pass rule as the number reader; counts are scaled to the full grid.
          if (cornerRead && cornerRead[1] >= 4)
            cornerRead = [
              cornerRead[0],
              Math.round((cornerRead[1] * cornerPasses.total) / cornerPasses.quick.length),
            ];
          else if (cornerPasses.rest.length) {
            const rest = await readStrips('cornerReader', cornerConfig, cornerPasses.rest);
            cornerRead = tally([...firstCorner.reads, ...rest.reads]);
          }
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
        const verified = await timed('Vérification des références', () =>
          io.verify({
            cropUri: crop.uri,
            candidates: siblings.map((m) => {
              const relative =
                pack.references?.[m.row.handle] ?? pack.references?.[printKey(m.row)];
              return {
                handle: m.row.handle,
                referenceUri: relative ? path(packRootUri, relative) : undefined,
                holo:
                  /holo/i.test(m.row.default_finish ?? m.row.rarity ?? '') &&
                  !/reverse/i.test(m.row.default_finish ?? ''),
              };
            }),
          }),
        );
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
      if (!debug) return { cards, width: detection.width, height: detection.height };
      const totalMs = Date.now() - startedAt;
      const measured = [...stages.values()].reduce((sum, entry) => sum + entry.ms, 0);
      const timings: RecognitionTimings = {
        totalMs,
        warmup,
        stages: [
          ...[...stages].map(([stage, entry]) => ({ stage, ...entry })),
          { stage: 'Autres calculs', ms: Math.max(0, totalMs - measured), count: 1 },
        ].sort((a, b) => b.ms - a.ms),
      };
      return { cards, width: detection.width, height: detection.height, timings };
    } finally {
      await io.native.releaseImageCache?.().catch(() => {});
      for (const uri of temporary) await io.remove(uri).catch(() => {});
      busy = false;
    }
  };
  return Object.assign(recognize, { warm });
}
