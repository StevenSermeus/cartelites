import test from 'node:test';
import assert from 'node:assert/strict';
import {
  area,
  intersection,
  suppressContained,
  decodeCTC,
  voteNumber,
  ctcLikelihood,
  retrieve,
  upright,
} from '../modules/cardcorpus-runtime/recognitionCore';
test('polygon suppression removes enclosed art windows, preserves adjacent cards', () => {
  const whole = [
      [0, 0],
      [100, 0],
      [100, 140],
      [0, 140],
    ],
    inside = [
      [10, 20],
      [90, 20],
      [90, 80],
      [10, 80],
    ],
    next = [
      [110, 0],
      [210, 0],
      [210, 140],
      [110, 140],
    ];
  assert.equal(area(intersection(whole, inside)), 4800);
  assert.equal(
    suppressContained([
      { score: 0.9, points: whole },
      { score: 0.8, points: inside },
      { score: 0.7, points: next },
    ]).length,
    2,
  );
});
test('CTC blank separates repeated digits and number votes retain evidence gate', () => {
  const labels = [1, 1, 0, 1, 2],
    logits = new Float32Array(labels.length * 3).fill(-10);
  labels.forEach((v, i) => (logits[i * 3 + v] = 10));
  assert.equal(decodeCTC(logits, [1, 5, 3], '12')[0].text, '112');
  assert.ok(ctcLikelihood(logits, 5, 3, '112', '12') > ctcLikelihood(logits, 5, 3, '12', '12'));
  assert.deepEqual(
    voteNumber(
      Array.from({ length: 6 }, () => ({ text: '007/102', confidence: 0.9 })),
      [102],
    ),
    { text: '7/102', n: 7, d: 102, votes: 6, confidence: 0.9 },
  );
});
test('catalogue mask applies before top-k and does not collapse Chinese scripts', async () => {
  const rows = [
    { handle: 'a', set: 'zh-hans/test', card: '1', language: 'zh-Hans' },
    { handle: 'b', set: 'zh-hant/test', card: '1', language: 'zh-Hant' },
    { handle: 'c', set: 'french/test', card: '1', language: 'fr' },
  ];
  const result = await retrieve(
    new Float32Array([1, 0]),
    rows,
    new Float32Array([1, 0, 0.9, 0.1, 0.8, 0.2]),
    new Set(['zh-Hant']),
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].row.language, 'zh-Hant');
  assert.equal(result[0].similarity, 0.9);
});
test('orientation includes trained hidden and probe bias columns', () => {
  const heads = {
    orient_hidden: [
      [1, 0],
      [0, 1],
    ],
    orient_probe: [
      [1, 0, 1],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
  };
  const value = upright(new Float32Array([1]), heads);
  assert.ok(value > 0.7 && value < 0.72);
});
