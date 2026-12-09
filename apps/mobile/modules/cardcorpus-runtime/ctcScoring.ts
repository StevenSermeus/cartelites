/** Shared softmax + scaled-probability CTC scoring.
 * Equivalent to the reference log-domain forward algorithm; expensive exp/log
 * work is per input frame, not repeated for every candidate/forward state.
 */
import { ctcLikelihood } from './recognitionCore';

export type CtcProbabilities = {
  probabilities: Float64Array;
  logits: Float32Array;
  batch: number;
  frames: number;
  classes: number;
};

export function prepareCtcProbabilities(logits: Float32Array, shape: number[]): CtcProbabilities {
  const [batch, frames, classes] = shape;
  if (
    shape.length !== 3 ||
    ![batch, frames, classes].every((n) => Number.isSafeInteger(n) && n > 0) ||
    logits.length !== batch * frames * classes
  )
    throw new Error('Dimensions CTC invalides');
  const probabilities = new Float64Array(logits.length);
  for (let frame = 0; frame < batch * frames; frame++) {
    const offset = frame * classes;
    let maximum = -Infinity;
    for (let c = 0; c < classes; c++) maximum = Math.max(maximum, logits[offset + c]);
    if (!Number.isFinite(maximum)) throw new Error('Logits CTC invalides');
    let sum = 0;
    for (let c = 0; c < classes; c++) {
      const value = logits[offset + c];
      if (!Number.isFinite(value)) throw new Error('Logits CTC invalides');
      sum += probabilities[offset + c] = Math.exp(value - maximum);
    }
    for (let c = 0; c < classes; c++) probabilities[offset + c] /= sum;
  }
  return { probabilities, logits, batch, frames, classes };
}

/** Compile once per candidate spelling; blank separates every target symbol. */
export function compileCtcTarget(text: string, charset: string): Int32Array | undefined {
  const tokens = new Int32Array(text.length * 2 + 1);
  for (let i = 0; i < text.length; i++) {
    const token = charset.indexOf(text[i]);
    if (token < 0) return undefined;
    tokens[i * 2 + 1] = token + 1;
  }
  return tokens;
}

/** A scorer reuses its two state buffers across strips; do not invoke concurrently. */
export function createCtcTargetScorer(
  input: CtcProbabilities,
  text: string,
  charset: string,
): (strip: number) => number {
  if (input.classes !== charset.length + 1) throw new Error('Alphabet CTC incompatible');
  const tokens = compileCtcTarget(text, charset);
  if (!tokens) return () => -Infinity;
  const states = tokens.length;
  const canSkip = Uint8Array.from(tokens, (token, state) =>
    state > 1 && token !== 0 && token !== tokens[state - 2] ? 1 : 0,
  );
  let previous = new Float64Array(states),
    next = new Float64Array(states);
  const { probabilities, frames, classes, batch, logits } = input;
  const stride = frames * classes;
  let minimumFrames = text.length;
  for (let i = 1; i < text.length; i++) if (text[i] === text[i - 1]) minimumFrames++;
  return (strip) => {
    if (!Number.isInteger(strip) || strip < 0 || strip >= batch)
      throw new Error('Bande CTC invalide');
    if (minimumFrames > frames) return -Infinity;
    previous.fill(0);
    previous[0] = 1;
    let logScale = 0,
      underflow = false;
    for (let frame = 0; frame < frames; frame++) {
      const offset = strip * stride + frame * classes;
      let scale = 0;
      for (let state = 0; state < states; state++) {
        let value = previous[state];
        if (state > 0) value += previous[state - 1];
        if (canSkip[state]) value += previous[state - 2];
        const beforeProbability = value;
        value *= probabilities[offset + tokens[state]];
        if (beforeProbability > 0 && value === 0) underflow = true;
        next[state] = value;
        scale = Math.max(scale, value);
      }
      if (scale === 0) {
        // Extremely separated logits can underflow even Float64 softmax.
        // Preserve the exact finite log-likelihood with the slower reference.
        if (text.length === 0) {
          let score = 0;
          for (let t = 0; t < frames; t++) {
            const base = strip * stride + t * classes;
            let maximum = -Infinity;
            for (let c = 0; c < classes; c++) maximum = Math.max(maximum, logits[base + c]);
            let denominator = 0;
            for (let c = 0; c < classes; c++) denominator += Math.exp(logits[base + c] - maximum);
            score += logits[base] - maximum - Math.log(denominator);
          }
          return score;
        }
        return ctcLikelihood(
          logits.subarray(strip * stride, (strip + 1) * stride),
          frames,
          classes,
          text,
          charset,
        );
      }
      for (let state = 0; state < states; state++) next[state] /= scale;
      logScale += Math.log(scale);
      const swap = previous;
      previous = next;
      next = swap;
    }
    const terminal = previous[states - 1] + (states > 1 ? previous[states - 2] : 0);
    // A nonzero global path can still leave an extremely unlikely target below
    // Float64 range. Recompute only that pathological target in log space.
    if ((terminal === 0 || underflow) && text.length > 0)
      return ctcLikelihood(
        logits.subarray(strip * stride, (strip + 1) * stride),
        frames,
        classes,
        text,
        charset,
      );
    return logScale + Math.log(terminal);
  };
}
