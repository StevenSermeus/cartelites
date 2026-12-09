import test from 'node:test';
import assert from 'node:assert/strict';
import { previewQuad } from '../modules/cardcorpus-runtime/liveQuad';
const quad = [
  [0.2, 0.1],
  [0.8, 0.15],
  [0.75, 0.9],
  [0.15, 0.85],
];
test('native preview quad coordinates and cyclic order are preserved without crop/rotation twice', () => {
  assert.deepEqual(previewQuad(quad), quad);
  assert.deepEqual(previewQuad([...quad].reverse()), [...quad].reverse());
  assert.notEqual(previewQuad(quad), quad);
});
test('lost or malformed detection clears the contour', () => {
  for (const value of [
    null,
    undefined,
    [],
    [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [1, NaN],
      [0, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [1, Infinity],
      [0, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [1.01, 1],
      [0, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [-0.1, 1],
    ],
    [
      [0, 0],
      [1, 0],
      ['1', 1],
      [0, 1],
    ],
  ])
    assert.equal(previewQuad(value), null);
});
test('crossed, collapsed and concave contours are rejected rather than drawing a guessed rectangle', () => {
  assert.equal(
    previewQuad([
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ]),
    null,
  );
  assert.equal(
    previewQuad([
      [0, 0],
      [1, 0],
      [1, 0],
      [0, 1],
    ]),
    null,
  );
  assert.equal(
    previewQuad([
      [0, 0],
      [1, 0],
      [0.3, 0.2],
      [0, 1],
    ]),
    null,
  );
  assert.equal(
    previewQuad([
      [0, 0],
      [0.0001, 0],
      [0.0001, 0.0001],
      [0, 0.0001],
    ]),
    null,
  );
});
