import assert from 'node:assert/strict';
import test from 'node:test';
import { gaussianBlur } from '../modules/cardcorpus-runtime/gaussianBlur';

test('padded convolution exactly preserves replicated-edge Gaussian values', () => {
  for (const [w, h, sigma] of [[4, 5, 6], [48, 67, 1.4], [48, 67, 2.5]]) {
    const input = Float32Array.from({ length: w * h }, (_, i) => Math.sin(i));
    const radius = Math.ceil(3 * sigma), kernel: number[] = [];
    for (let k = -radius; k <= radius; k++) kernel.push(Math.exp(-k * k / (2 * sigma * sigma)));
    const total = kernel.reduce((a, b) => a + b, 0), tmp = new Float32Array(input.length), expected = new Float32Array(input.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += input[y * w + Math.max(0, Math.min(w - 1, x + k))] * kernel[k + radius];
      tmp[y * w + x] = sum / total;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += tmp[Math.max(0, Math.min(h - 1, y + k)) * w + x] * kernel[k + radius];
      expected[y * w + x] = sum / total;
    }
    assert.deepEqual(gaussianBlur(input, w, h, sigma), expected);
  }
});
