/** Separable Gaussian convolution with replicated edges. Padding keeps clamps
 * and coordinate branches outside the hot pixel/tap loops on Hermes. */
export function gaussianBlur(a: Float32Array, width: number, height: number, sigma: number): Float32Array {
  if (a.length !== width * height || width < 1 || height < 1 || sigma <= 0) throw new Error('Invalid blur dimensions');
  const radius = Math.ceil(3 * sigma), taps = 2 * radius + 1;
  const kernel = new Float64Array(taps);
  let total = 0;
  for (let k = -radius; k <= radius; k++) { const value = Math.exp(-k * k / (2 * sigma * sigma)); kernel[k + radius] = value; total += value; }
  const row = new Float32Array(width + 2 * radius);
  const tmp = new Float32Array(width * (height + 2 * radius));
  for (let y = 0; y < height; y++) {
    const source = y * width, target = (y + radius) * width;
    row.set(a.subarray(source, source + width), radius);
    row.fill(a[source], 0, radius); row.fill(a[source + width - 1], width + radius);
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = 0; k < taps; k++) sum += row[x + k] * kernel[k];
      tmp[target + x] = sum / total;
    }
  }
  const first = tmp.subarray(radius * width, (radius + 1) * width);
  const last = tmp.subarray((height + radius - 1) * width, (height + radius) * width);
  for (let y = 0; y < radius; y++) { tmp.set(first, y * width); tmp.set(last, (height + radius + y) * width); }
  const out = new Float32Array(a.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0, offset = y * width + x;
    for (let k = 0; k < taps; k++, offset += width) sum += tmp[offset] * kernel[k];
    out[y * width + x] = sum / total;
  }
  return out;
}
