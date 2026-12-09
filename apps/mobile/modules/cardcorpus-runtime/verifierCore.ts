/** Local, bounded reference verification. The descriptors below are upright local
 * gradients (not OpenCV SIFT); this implementation requires its own field calibration.
 * Scores are evidence between prints, never calibrated probabilities. */
export type GrayImage = { pixels: Float32Array; width: number; height: number };
type Feature = { x: number; y: number; descriptor: Float32Array };
type Match = { x: number; y: number; u: number; v: number };
export type Alignment = { matrix: number[]; inliers: number; matches: number; boxError: number };

import { gaussianBlur as blur } from './gaussianBlur';
const featureCache = new WeakMap<GrayImage, Feature[]>();

function features(image: GrayImage): Feature[] {
  const cached = featureCache.get(image);
  if (cached) return cached;
  const { pixels: p, width: w, height: h } = image;
  const dx = new Float32Array(p.length),
    dy = new Float32Array(p.length);
  const xx = new Float32Array(p.length),
    yy = new Float32Array(p.length),
    xy = new Float32Array(p.length);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      dx[i] = (p[i + 1] - p[i - 1]) / 2;
      dy[i] = (p[i + w] - p[i - w]) / 2;
      xx[i] = dx[i] ** 2;
      yy[i] = dy[i] ** 2;
      xy[i] = dx[i] * dy[i];
    }
  const a = blur(xx, w, h, 1.4),
    b = blur(yy, w, h, 1.4),
    c = blur(xy, w, h, 1.4);
  const response = new Float32Array(p.length);
  let maximum = 0;
  for (let i = 0; i < p.length; i++) {
    response[i] = a[i] * b[i] - c[i] ** 2 - 0.04 * (a[i] + b[i]) ** 2;
    maximum = Math.max(maximum, response[i]);
  }
  if (maximum < 1e-10) return [];
  const corners: { x: number; y: number; value: number }[] = [];
  for (let y = 10; y < h - 10; y++)
    for (let x = 10; x < w - 10; x++) {
      const i = y * w + x,
        value = response[i];
      if (value < maximum * 0.002) continue;
      let best = true;
      for (let v = -2; v <= 2 && best; v++)
        for (let u = -2; u <= 2; u++)
          if ((u || v) && response[i + v * w + u] >= value) {
            best = false;
            break;
          }
      if (best) corners.push({ x, y, value });
    }
  corners.sort((a, b) => b.value - a.value);
  const chosen: Feature[] = [],
    cells = new Uint8Array(Math.ceil(w / 40) * Math.ceil(h / 40));
  for (const corner of corners) {
    const { x, y } = corner,
      cell = Math.floor(y / 40) * Math.ceil(w / 40) + Math.floor(x / 40);
    if (cells[cell] >= 6 || chosen.some((f) => (f.x - x) ** 2 + (f.y - y) ** 2 < 36)) continue;
    // 4x4 cells, 8 signed gradient bins, Gaussian weighting and clipped L2 norm.
    const descriptor = new Float32Array(128);
    for (let v = -8; v < 8; v++)
      for (let u = -8; u < 8; u++) {
        const i = (y + v) * w + x + u;
        const angle = (((Math.atan2(dy[i], dx[i]) + 2 * Math.PI) % (2 * Math.PI)) * 4) / Math.PI;
        const bin = Math.floor(angle),
          fraction = angle - bin;
        const offset = (Math.floor((v + 8) / 4) * 4 + Math.floor((u + 8) / 4)) * 8;
        const mag = Math.hypot(dx[i], dy[i]) * Math.exp(-(u * u + v * v) / 128);
        descriptor[offset + bin] += mag * (1 - fraction);
        descriptor[offset + ((bin + 1) % 8)] += mag * fraction;
      }
    let norm = Math.sqrt(descriptor.reduce((s, v) => s + v * v, 0));
    if (norm < 1e-8) continue;
    for (let i = 0; i < 128; i++) descriptor[i] = Math.min(0.2, descriptor[i] / norm);
    norm = Math.sqrt(descriptor.reduce((s, v) => s + v * v, 0));
    for (let i = 0; i < 128; i++) descriptor[i] /= norm;
    chosen.push({ x, y, descriptor });
    cells[cell]++;
    if (chosen.length >= 650) break;
  }
  featureCache.set(image, chosen);
  return chosen;
}

function solve(a: number[][], b: number[]): number[] | undefined {
  const n = b.length,
    m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-10) return;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const d = m[col][col];
    for (let j = col; j <= n; j++) m[col][j] /= d;
    for (let r = 0; r < n; r++)
      if (r !== col) {
        const f = m[r][col];
        for (let j = col; j <= n; j++) m[r][j] -= f * m[col][j];
      }
  }
  const result = m.map((row) => row[n]);
  return result.every(Number.isFinite) ? result : undefined;
}

function fit(matches: Match[]): number[] | undefined {
  const normal = Array.from({ length: 8 }, () => Array(8).fill(0) as number[]),
    rhs = Array(8).fill(0) as number[];
  // Normalised coordinates avoid ill-conditioning for pixel coordinates.
  for (const m of matches) {
    const x = m.x / 670,
      y = m.y / 670,
      u = m.u / 670,
      v = m.v / 670;
    for (const [row, target] of [
      [[x, y, 1, 0, 0, 0, -u * x, -u * y], u],
      [[0, 0, 0, x, y, 1, -v * x, -v * y], v],
    ] as [number[], number][]) {
      for (let i = 0; i < 8; i++) {
        rhs[i] += row[i] * target;
        for (let j = 0; j < 8; j++) normal[i][j] += row[i] * row[j];
      }
    }
  }
  const h = solve(normal, rhs);
  return h
    ? [h[0], h[1], h[2] * 670, h[3], h[4], h[5] * 670, h[6] / 670, h[7] / 670, 1]
    : undefined;
}

export function project(h: number[], x: number, y: number): [number, number] {
  const z = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z];
}

export function alignImages(source: GrayImage, target: GrayImage): Alignment | undefined {
  if (source.width !== target.width || source.height !== target.height)
    throw new Error('Verifier image dimensions differ');
  const a = features(source),
    b = features(target),
    matches: Match[] = [];
  const used = new Map<number, { source: number; distance: number }>();
  for (let i = 0; i < a.length; i++) {
    let best = Infinity,
      second = Infinity,
      index = -1;
    for (let j = 0; j < b.length; j++) {
      let distance = 0;
      for (let k = 0; k < 128; k++) {
        const delta = a[i].descriptor[k] - b[j].descriptor[k];
        distance += delta * delta;
        if (distance > second) break;
      }
      if (distance < best) {
        second = best;
        best = distance;
        index = j;
      } else if (distance < second) second = distance;
    }
    if (index >= 0 && best < 0.75 ** 2 * second && best < 0.55) {
      const prior = used.get(index);
      if (!prior || best < prior.distance) used.set(index, { source: i, distance: best });
    }
  }
  for (const [j, value] of used)
    matches.push({ x: a[value.source].x, y: a[value.source].y, u: b[j].x, v: b[j].y });
  if (matches.length < 15) return;
  let seed = 0x1234abcd;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let best: Match[] = [];
  for (let attempt = 0; attempt < 1200; attempt++) {
    const indexes = new Set<number>();
    while (indexes.size < 4) indexes.add(Math.floor(random() * matches.length));
    const h = fit([...indexes].map((i) => matches[i]));
    if (!h) continue;
    const inliers = matches.filter((m) => {
      const [u, v] = project(h, m.x, m.y);
      return (u - m.u) ** 2 + (v - m.v) ** 2 < 16;
    });
    if (inliers.length > best.length) best = inliers;
    if (best.length > matches.length * 0.9 && attempt > 30) break;
  }
  if (best.length < 15 || best.length < matches.length * 0.25) return;
  const matrix = fit(best);
  if (!matrix) return;
  const { width: w, height: h } = source;
  const corners = [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ],
    mapped = corners.map(([x, y]) => project(matrix, x, y));
  if (!mapped.flat().every(Number.isFinite)) return;
  let area = 0,
    sign = 0,
    boxError = 0;
  for (let i = 0; i < 4; i++) {
    const p = mapped[i],
      q = mapped[(i + 1) % 4],
      r = mapped[(i + 2) % 4];
    area += p[0] * q[1] - p[1] * q[0];
    const cross = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    if (i && Math.sign(cross) !== sign) return;
    sign = Math.sign(cross);
    boxError = Math.max(boxError, Math.hypot(p[0] - corners[i][0], p[1] - corners[i][1]) / w);
  }
  if (area / 2 < 0.25 * w * h || area / 2 > 4 * w * h) return;
  return { matrix, inliers: best.length, matches: matches.length, boxError };
}

export function warpGray(
  image: GrayImage,
  matrix: number[],
): { image: GrayImage; valid: Uint8Array } {
  const [a, b, c, d, e, f, g, h, i] = matrix;
  const inverse = [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ];
  const { width: w, height: height, pixels: p } = image,
    out = new Float32Array(p.length),
    valid = new Uint8Array(p.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = project(inverse, x, y);
      if (u < 0 || v < 0 || u >= w - 1 || v >= height - 1 || !Number.isFinite(u + v)) continue;
      const xx = Math.floor(u),
        yy = Math.floor(v),
        fx = u - xx,
        fy = v - yy,
        idx = yy * w + xx;
      out[y * w + x] =
        (1 - fy) * ((1 - fx) * p[idx] + fx * p[idx + 1]) +
        fy * ((1 - fx) * p[idx + w] + fx * p[idx + w + 1]);
      valid[y * w + x] = 1;
    }
  return { image: { pixels: out, width: w, height }, valid };
}

export function normalizeContrast(image: GrayImage): Float32Array {
  const { pixels, width, height } = image,
    mean = blur(pixels, width, height, 6),
    d = pixels.map((p, i) => p - mean[i]);
  const variance = blur(
    d.map((v) => v * v),
    width,
    height,
    6,
  );
  return d.map((v, i) => v / Math.sqrt(variance[i] + 1e-3));
}

export function comparePrints(
  photo: Float32Array,
  a: Float32Array,
  b: Float32Array,
  valid: Uint8Array,
  width: number,
  height: number,
  holo: boolean,
): { score: number; mass: number } {
  const diff = blur(
    a.map((v, i) => Math.abs(v - b[i])),
    width,
    height,
    2.5,
  );
  const ea = blur(
      a.map((v, i) => (v - photo[i]) ** 2),
      width,
      height,
      2.5,
    ),
    eb = blur(
      b.map((v, i) => (v - photo[i]) ** 2),
      width,
      height,
      2.5,
    );
  let artCount = 0,
    artDifferent = 0;
  for (let y = Math.floor(height * 0.09); y < height * 0.54; y++)
    for (let x = Math.floor(width * 0.07); x < width * 0.93; x++) {
      const i = y * width + x;
      if (valid[i]) {
        artCount++;
        if (diff[i] > 0.3) artDifferent++;
      }
    }
  const excludeArt = holo && (!artCount || artDifferent / artCount >= 0.25);
  let mass = 0,
    numerator = 0,
    denominator = 0;
  for (let y = Math.ceil(height * 0.05); y < height * 0.95; y++)
    for (let x = Math.ceil(width * 0.05); x < width * 0.95; x++) {
      if (
        excludeArt &&
        x >= width * 0.07 &&
        x < width * 0.93 &&
        y >= height * 0.09 &&
        y < height * 0.54
      )
        continue;
      const i = y * width + x,
        weight = Math.max(0, diff[i] - 0.3) * valid[i];
      mass += weight;
      numerator += weight * (eb[i] - ea[i]);
      denominator += weight * (eb[i] + ea[i]);
    }
  mass /= width * height;
  return { score: mass < 0.005 ? 0 : numerator / Math.max(denominator, 1e-9), mass };
}
