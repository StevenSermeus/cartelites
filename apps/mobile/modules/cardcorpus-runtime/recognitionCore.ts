/** Portable math derived from the pinned CardCorpus SPEC (Apache-2.0). */
export type Quad = { score: number; points: number[][] };
export type IndexRow = {
  handle: string;
  kind?: string;
  name?: string;
  set_name?: string;
  set?: string;
  card?: string;
  variant?: string;
  number?: string;
  catalog?: string;
  language?: string;
  picture?: string;
  release?: string;
  artwork_group?: string;
  release_date?: string;
  scan_prior?: number;
  same_card?: string;
  rarity?: string;
  default_finish?: string;
  candidates?: IndexRow[];
};
export const LANGUAGE_CODES: Record<string, string> = {
  english: 'en',
  french: 'fr',
  german: 'de',
  spanish: 'es',
  'latin-american-spanish': 'es-419',
  italian: 'it',
  portuguese: 'pt',
  japanese: 'ja',
  korean: 'ko',
  'zh-hans': 'zh-Hans',
  'zh-hant': 'zh-Hant',
  thai: 'th',
  indonesian: 'id',
  dutch: 'nl',
  polish: 'pl',
  russian: 'ru',
};
export const languageCode = (value: string) => LANGUAGE_CODES[value] ?? value;
export const printKey = (row: IndexRow) =>
  row.set && row.card ? `${row.set}/${row.card}` : row.handle;
export function softmax(values: ArrayLike<number>): number[] {
  const maximum = Math.max(...Array.from(values));
  const e = Array.from(values, (x) => Math.exp(x - maximum));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}
export function normalize(values: Float32Array): Float32Array {
  let sum = 0;
  for (const x of values) sum += x * x;
  const norm = Math.sqrt(sum);
  if (!norm || !Number.isFinite(norm)) throw Error('Empreinte invalide');
  return values.map((x) => x / norm);
}
export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
export function orderCorners(points: number[][]): number[][] {
  const cx = points.reduce((s, p) => s + p[0], 0) / 4,
    cy = points.reduce((s, p) => s + p[1], 0) / 4;
  return [...points].sort(
    (a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx),
  );
}
export function area(p: number[][]): number {
  return (
    Math.abs(
      p.reduce((s, a, i) => {
        const b = p[(i + 1) % p.length];
        return s + a[0] * b[1] - a[1] * b[0];
      }, 0),
    ) / 2
  );
}
export function intersection(subject: number[][], clip: number[][]): number[][] {
  let out = subject;
  const signed = clip.reduce((s, a, i) => {
    const b = clip[(i + 1) % clip.length];
    return s + a[0] * b[1] - a[1] * b[0];
  }, 0);
  const sign = signed >= 0 ? 1 : -1;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i],
      b = clip[(i + 1) % clip.length],
      input = out;
    out = [];
    if (!input.length) break;
    const side = (p: number[]) =>
      sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    let prev = input[input.length - 1],
      pd = side(prev);
    for (const cur of input) {
      const cd = side(cur);
      if (cd >= 0 !== pd >= 0) {
        const t = pd / (pd - cd);
        out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
      }
      if (cd >= 0) out.push(cur);
      prev = cur;
      pd = cd;
    }
  }
  return out;
}
export function suppressContained(quads: Quad[], threshold = 0.75): Quad[] {
  const kept: Quad[] = [];
  for (const q of [...quads].sort((a, b) => b.score - a.score)) {
    q.points = orderCorners(q.points);
    const size = area(q.points);
    if (size < 16 || kept.some((k) => area(intersection(q.points, k.points)) / size >= threshold))
      continue;
    kept.push(q);
  }
  return kept;
}
export function decodeDetector(
  heat: Float32Array,
  reg: Float32Array,
  corner: Float32Array,
  w: number,
  h: number,
  gx: number,
  gy: number,
  threshold = 0.05,
): Quad[] {
  const n = w * h;
  if (heat.length !== n || reg.length !== 11 * n || corner.length !== 3 * n)
    throw Error('Dimensions du détecteur invalides');
  function peaks(v: Float32Array) {
    const result = new Float32Array(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let peak = true;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
          for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++)
            if (v[yy * w + xx] > v[y * w + x]) peak = false;
        if (peak) result[y * w + x] = 1 / (1 + Math.exp(-v[y * w + x]));
      }
    return result;
  }
  const scores = peaks(heat),
    cs = peaks(corner),
    centers: number[] = [],
    corners: number[] = [];
  for (let i = 0; i < n; i++) {
    if (scores[i] > threshold) centers.push(i);
    if (cs[i] > 0.1) corners.push(i);
  }
  centers.sort((a, b) => scores[b] - scores[a] || a - b);
  return centers.slice(0, 300).map((i) => {
    const cx = ((i % w) + 0.5 + reg[i]) * 4,
      cy = (Math.floor(i / w) + 0.5 + reg[n + i]) * 4,
      size = Math.exp(Math.max(-4, Math.min(8, reg[2 * n + i]))) * 4;
    const points: number[][] = [];
    for (let k = 0; k < 4; k++) {
      let x = cx + reg[(3 + 2 * k) * n + i] * size,
        y = cy + reg[(4 + 2 * k) * n + i] * size,
        best = -1;
      for (const j of corners) {
        const px = ((j % w) + 0.5 + corner[n + j]) * 4,
          py = (Math.floor(j / w) + 0.5 + corner[2 * n + j]) * 4;
        if (Math.hypot(px - x, py - y) <= 0.08 * size && (best < 0 || cs[j] > cs[best])) best = j;
      }
      if (best >= 0) {
        x = ((best % w) + 0.5 + corner[n + best]) * 4;
        y = (Math.floor(best / w) + 0.5 + corner[2 * n + best]) * 4;
      }
      points.push([x / gx, y / gy]);
    }
    return { score: scores[i], points };
  });
}
export type Match = { row: IndexRow; similarity: number; score: number; rowIndex: number };
export async function retrieve(
  feature: Float32Array,
  rows: IndexRow[],
  vectors: Float32Array,
  languages: Set<string>,
  top = 20,
): Promise<Match[]> {
  if (vectors.length !== rows.length * feature.length) throw Error('Index incompatible');
  const best: Array<{ i: number; s: number }> = [];
  const dimension = feature.length;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      available = row.candidates ?? [row];
    if (
      !available.some(
        (r) => r.card && r.set && languages.has(languageCode(r.language ?? r.catalog ?? '')),
      )
    )
      continue;
    let score = 0;
    for (let j = 0; j < dimension; j++) score += feature[j] * vectors[i * dimension + j];
    if (best.length < top || score > best[best.length - 1].s) {
      best.push({ i, s: score });
      best.sort((a, b) => b.s - a.s);
      if (best.length > top) best.pop();
    }
    if (i % 4096 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const matches: Match[] = [],
    seen = new Set<string>();
  for (const { i, s } of best)
    for (const row of rows[i].candidates ?? [rows[i]]) {
      if (!row.card || !row.set || !languages.has(languageCode(row.language ?? row.catalog ?? '')))
        continue;
      const key = printKey(row);
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push({
        row,
        similarity: Math.round(s * 1e4) / 1e4,
        score: Math.round(s * 1e4) / 1e4,
        rowIndex: i,
      });
      if (matches.length >= 10) return matches;
    }
  return matches;
}
export function upright(
  feature: Float32Array,
  heads: Record<string, number[] | number[][]>,
): number {
  const hidden = heads.orient_hidden as number[][],
    probe = heads.orient_probe as number[][];
  if (!hidden?.length || !probe?.length) throw Error('Orientation absente du pack');
  const h = hidden.map((row) => Math.max(0, dot(feature, row) + row[feature.length]));
  return softmax(probe.map((row) => dot(h, row) + row[h.length]))[0];
}
export type Reading = {
  text: string;
  votes: number;
  confidence: number;
  n?: number;
  d?: number;
  code?: string;
};
export function decodeCTC(
  logits: Float32Array,
  shape: number[],
  charset: string,
): Array<{ text: string; confidence: number }> {
  const [batch, frames, classes] = shape;
  if (logits.length !== batch * frames * classes || classes !== charset.length + 1)
    throw Error('Dimensions du lecteur invalides');
  const result = [];
  for (let b = 0; b < batch; b++) {
    let previous = -1,
      text = '',
      confidence = 0,
      count = 0;
    for (let t = 0; t < frames; t++) {
      const start = (b * frames + t) * classes;
      let best = 0;
      for (let c = 1; c < classes; c++) if (logits[start + c] > logits[start + best]) best = c;
      if (best && best !== previous) {
        text += charset[best - 1];
        let denominator = 0;
        for (let c = 0; c < classes; c++)
          denominator += Math.exp(logits[start + c] - logits[start + best]);
        confidence += 1 / denominator;
        count++;
      }
      previous = best;
    }
    result.push({ text, confidence: confidence / Math.max(count, 1) });
  }
  return result;
}
export function voteNumber(
  readings: Array<{ text: string; confidence: number }>,
  denominators: number[],
): Reading | undefined {
  const votes = new Map<string, Reading>();
  for (const read of readings) {
    const fraction = read.text.match(/(\d{1,3})\/(\d{1,3})/);
    let parsed: Reading | undefined;
    if (fraction) {
      const n = Number(fraction[1]),
        d = Number(fraction[2]);
      if (n >= 1 && n <= d + 60 && d >= 10 && d <= 300)
        parsed = { text: `${n}/${d}`, n, d, votes: 0, confidence: 0 };
    } else if (/^[0-9A-Z][0-9A-Z/.\-]{2,11}$/.test(read.text) && /\d/.test(read.text))
      parsed = { text: read.text, code: read.text, votes: 0, confidence: 0 };
    if (!parsed) continue;
    const item = votes.get(parsed.text) ?? parsed;
    item.votes++;
    item.confidence = Math.max(item.confidence, read.confidence);
    votes.set(item.text, item);
  }
  const score = (r: Reading) =>
    r.votes + (r.d && denominators.includes(r.d) ? 6 : 0) + (r.d ? 2 : 0);
  return [...votes.values()].sort((a, b) => score(b) - score(a) || b.confidence - a.confidence)[0];
}
export function ctcLikelihood(
  logits: Float32Array,
  frames: number,
  classes: number,
  text: string,
  charset: string,
): number {
  const tokens: number[] = [0];
  for (const c of text) {
    const idx = charset.indexOf(c);
    if (idx < 0) return -Infinity;
    tokens.push(idx + 1, 0);
  }
  let prev = new Float64Array(tokens.length).fill(-Infinity);
  prev[0] = 0;
  const add = (a: number, b: number) => {
    if (a === -Infinity) return b;
    if (b === -Infinity) return a;
    const m = Math.max(a, b);
    return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
  };
  for (let t = 0; t < frames; t++) {
    let max = -Infinity;
    for (let c = 0; c < classes; c++) max = Math.max(max, logits[t * classes + c]);
    let z = 0;
    for (let c = 0; c < classes; c++) z += Math.exp(logits[t * classes + c] - max);
    z = max + Math.log(z);
    const next = new Float64Array(tokens.length).fill(-Infinity);
    for (let s = 0; s < tokens.length; s++) {
      let value = prev[s];
      if (s > 0) value = add(value, prev[s - 1]);
      if (s > 1 && tokens[s] !== 0 && tokens[s] !== tokens[s - 2]) value = add(value, prev[s - 2]);
      next[s] = value + logits[t * classes + tokens[s]] - z;
    }
    prev = next;
  }
  return add(prev[prev.length - 1], prev[prev.length - 2]);
}
