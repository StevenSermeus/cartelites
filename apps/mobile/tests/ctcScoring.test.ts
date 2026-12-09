import test from 'node:test';
import assert from 'node:assert/strict';
import { ctcLikelihood } from '../modules/cardcorpus-runtime/recognitionCore';
import {
  prepareCtcProbabilities,
  createCtcTargetScorer,
} from '../modules/cardcorpus-runtime/ctcScoring';
let seed = 0xdecade;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  return (seed >>> 0) / 4294967296;
}
function compare(logits: Float32Array, shape: number[], charset: string, targets: string[]) {
  const input = prepareCtcProbabilities(logits, shape),
    [batch, frames, classes] = shape;
  for (const text of targets) {
    const scorer = createCtcTargetScorer(input, text, charset);
    for (let strip = 0; strip < batch; strip++) {
      const expected = ctcLikelihood(
          logits.subarray(strip * frames * classes, (strip + 1) * frames * classes),
          frames,
          classes,
          text,
          charset,
        ),
        actual = scorer(strip);
      assert.ok(
        actual === expected || Math.abs(actual - expected) < 1e-8,
        `${text} strip${strip}: ${actual} != ${expected}`,
      );
      assert.equal(scorer(strip), actual, 'state buffers must reset between calls');
    }
  }
}
test('scaled forward matches log-domain CTC for random logits and repeated symbols', () => {
  const charset = '0123456789/';
  compare(
    Float32Array.from({ length: 5 * 96 * 12 }, () => random() * 20 - 10),
    [5, 96, 12],
    charset,
    ['7/102', '007/102', '11/111', '222', '0', '0123456789', '999999999'],
  );
});
test('long peaked blank-heavy reads retain small log-likelihood differences', () => {
  const logits = Float32Array.from({ length: 3 * 384 * 5 }, () => random() * 4 - 10);
  for (let i = 0; i < 3 * 384; i++) logits[i * 5 + (i % 11 === 0 ? 1 + (i % 4) : 0)] = 7;
  compare(logits, [3, 384, 5], '123/', ['11/123', '11111111', '3/3', '123123123123123123']);
});
test('extreme logits fall back without underflowing finite likelihoods', () => {
  const logits = new Float32Array([0, -2000, -2001, 0, -2000, -2001, 0, -2000, -2001]);
  compare(logits, [1, 3, 3], '12', ['1', '12', '11']);
});
test('impossible repeats and unknown characters are rejected; empty text scores blanks', () => {
  const input = prepareCtcProbabilities(new Float32Array(2 * 3), [1, 2, 3]);
  assert.equal(createCtcTargetScorer(input, '11', '12')(0), -Infinity);
  assert.equal(createCtcTargetScorer(input, '3', '12')(0), -Infinity);
  assert.ok(Math.abs(createCtcTargetScorer(input, '', '12')(0) - 2 * Math.log(1 / 3)) < 1e-12);
});
