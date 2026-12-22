import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutoCaptureGate } from '../src/features/scanner/autoCapture';
import type { PreviewQuad } from '../modules/cardcorpus-runtime/liveQuad';
const quad: PreviewQuad = [
  [0.2, 0.2],
  [0.8, 0.2],
  [0.8, 0.8],
  [0.2, 0.8],
];
test('fires once per card and rearms only after the card leaves the frame', () => {
  const gate = createAutoCaptureGate();
  for (const t of [0, 100, 199]) assert.equal(gate.observe(quad, t), 'steady');
  assert.equal(gate.observe(quad, 200), 'capture');
  assert.equal(gate.observe(quad, 350), 'captured');
  assert.equal(gate.observe(null, 400), 'searching');
  for (const t of [500, 600]) assert.equal(gate.observe(quad, t), 'steady');
  assert.equal(gate.observe(quad, 700), 'capture');
});
test('loss, stale observations, movement and explicit reset restart stability', () => {
  for (const cause of ['loss', 'stale', 'move', 'reset']) {
    const gate = createAutoCaptureGate();
    for (const t of [0, 100, 150]) gate.observe(quad, t);
    if (cause === 'loss') gate.observe(null, 175);
    if (cause === 'reset') gate.reset();
    const moved = quad.map(([x, y]) => [x + 0.04, y]) as unknown as PreviewQuad;
    assert.equal(
      gate.observe(cause === 'move' ? moved : quad, cause === 'stale' ? 700 : 200),
      'steady',
    );
  }
});
