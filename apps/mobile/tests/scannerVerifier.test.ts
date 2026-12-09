import assert from 'node:assert/strict';
import test from 'node:test';
import { createPhotoVerifier } from '../modules/cardcorpus-runtime/verifierEngine';
import {
  alignImages,
  comparePrints,
  normalizeContrast,
  project,
  warpGray,
  type GrayImage,
} from '../modules/cardcorpus-runtime/verifierCore';

function textured(seed: number, width = 160, height = 220): GrayImage {
  const pixels = new Float32Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = 0.1 + (0.7 * seed) / 4294967296;
  }
  return { pixels, width, height };
}

test('reference alignment recovers displaced print despite lighting change', () => {
  const source = textured(5);
  const target = warpGray(source, [1, 0, 4, 0, 1, 6, 0, 0, 1]).image;
  target.pixels = target.pixels.map((v) => v * 0.8 + 0.1);
  const aligned = alignImages(source, target);
  assert.ok(aligned);
  assert.ok(aligned.inliers >= 15);
  const point = project(aligned.matrix, 80, 110);
  assert.ok(Math.abs(point[0] - 84) < 0.5);
  assert.ok(Math.abs(point[1] - 116) < 0.5);
});

test('blank and unrelated references do not become verified', () => {
  const blank = { pixels: new Float32Array(160 * 220).fill(0.5), width: 160, height: 220 };
  assert.equal(alignImages(blank, blank), undefined);
  assert.equal(alignImages(textured(10), textured(200)), undefined);
});

test('pairwise evidence favours exact print and reverses with candidate order', () => {
  const a = normalizeContrast(textured(1)),
    b = normalizeContrast(textured(2));
  const valid = new Uint8Array(a.length).fill(1);
  const forward = comparePrints(a, a, b, valid, 160, 220, false);
  const reverse = comparePrints(a, b, a, valid, 160, 220, false);
  assert.ok(forward.mass >= 0.005);
  assert.ok(forward.score > 0.99);
  assert.ok(reverse.score < -0.99);
});

test('identical prints or unavailable evidence have zero discrimination', () => {
  const a = normalizeContrast(textured(1)),
    b = normalizeContrast(textured(2));
  assert.equal(comparePrints(a, a, a, new Uint8Array(a.length).fill(1), 160, 220, false).score, 0);
  assert.equal(comparePrints(a, a, b, new Uint8Array(a.length), 160, 220, false).score, 0);
});

test('missing verifier pictures remain incomplete and never receive a fabricated score', async () => {
  const image = textured(5, 480, 670);
  const verify = createPhotoVerifier(async () => image);
  const result = await verify({
    cropUri: 'photo',
    candidates: [{ handle: 'known', referenceUri: 'ref' }, { handle: 'missing' }],
  });
  assert.equal(result.complete, false);
  assert.ok(result.aligned.known.inliers >= 15);
  assert.equal(result.scores.missing, undefined);
  assert.ok(result.warnings.some(warning => warning.includes('absente')));
});

test('blank references cannot produce complete verification', async () => {
  const image = { pixels: new Float32Array(480 * 670).fill(0.5), width: 480, height: 670 };
  const verify = createPhotoVerifier(async () => image);
  const result = await verify({ cropUri: 'photo', candidates: [{ handle: 'blank', referenceUri: 'ref' }] });
  assert.equal(result.complete, false);
  assert.deepEqual(result.scores, {});
});
