import {
  alignImages,
  comparePrints,
  normalizeContrast,
  warpGray,
  type GrayImage,
} from './verifierCore';

export type VerificationCandidate = { handle: string; referenceUri?: string; holo?: boolean };
export type PhotoVerification = {
  scores: Record<string, number>;
  complete: boolean;
  warnings: string[];
  aligned: Record<string, { inliers: number; boxError: number }>;
  method: 'upright-gradient-ransac-v1';
};

export function createPhotoVerifier(grayscale: (uri: string) => Promise<GrayImage>) {
  /** Local evidence between the proposed prints. Missing references are never
   * downloaded implicitly; a complete result only covers all supplied candidates. */
  return async function verifyPhoto(input: {
    cropUri: string;
    candidates: VerificationCandidate[];
  }): Promise<PhotoVerification> {
    const result: PhotoVerification = {
      scores: {},
      complete: false,
      warnings: [],
      aligned: {},
      method: 'upright-gradient-ransac-v1',
    };
    if (!input.candidates.length) {
      result.warnings.push('Aucune référence à vérifier.');
      return result;
    }
    const candidates = input.candidates.slice(0, 6);
    if (input.candidates.length > candidates.length)
      result.warnings.push('Vérification limitée aux six premiers candidats.');
    const photo = await grayscale(input.cropUri);
    let anchor: GrayImage | undefined,
      alignedPhoto: GrayImage | undefined,
      valid: Uint8Array | undefined;
    const refs: {
      candidate: VerificationCandidate;
      image: GrayImage;
      valid: Uint8Array;
    }[] = [];
    for (const candidate of candidates) {
      if (!candidate.referenceUri) {
        result.warnings.push('Une image de référence est absente du pack.');
        continue;
      }
      let ref: GrayImage;
      try {
        ref = await grayscale(candidate.referenceUri);
      } catch {
        result.warnings.push('Une image de référence est illisible.');
        continue;
      }
      const alignment = alignImages(photo, ref);
      if (!alignment || alignment.boxError > 0.25) {
        result.warnings.push('Une référence ne peut pas être alignée avec cette photo.');
        continue;
      }
      result.aligned[candidate.handle] = {
        inliers: alignment.inliers,
        boxError: alignment.boxError,
      };
      if (!anchor) {
        anchor = ref;
        const warped = warpGray(photo, alignment.matrix);
        alignedPhoto = warped.image;
        valid = warped.valid;
        // Exclude glare and its 9x9 neighbourhood, as in the upstream verifier.
        const { pixels, width: w, height: h } = warped.image;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            if (pixels[y * w + x] > 0.96) {
              for (let v = Math.max(0, y - 4); v <= Math.min(h - 1, y + 4); v++)
                for (let u = Math.max(0, x - 4); u <= Math.min(w - 1, x + 4); u++)
                  valid[v * w + u] = 0;
            }
        refs.push({
          candidate,
          image: ref,
          valid: new Uint8Array(ref.pixels.length).fill(1),
        });
      } else {
        const aligned = alignImages(ref, anchor);
        if (!aligned) {
          result.warnings.push('Certaines références ne peuvent pas être comparées entre elles.');
          continue;
        }
        const warped = warpGray(ref, aligned.matrix);
        refs.push({ candidate, image: warped.image, valid: warped.valid });
      }
      // Let navigation/cancellation events run between candidate comparisons.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    if (!valid || !alignedPhoto) return result;
    // Pairwise normalisation has no effect when only one print aligned.
    const normalizedPhoto = refs.length > 1 ? normalizeContrast(alignedPhoto) : new Float32Array();
    const normalizedRefs = refs.length > 1 ? refs.map(ref => normalizeContrast(ref.image)) : [];
    const scores = new Map<string, number[]>();
    for (const ref of refs) scores.set(ref.candidate.handle, []);
    for (let a = 0; a < refs.length; a++)
      for (let b = a + 1; b < refs.length; b++) {
        const pairValid = valid.map((v, i) => (v && refs[a].valid[i] && refs[b].valid[i] ? 1 : 0));
        const pair = comparePrints(
          normalizedPhoto,
          normalizedRefs[a],
          normalizedRefs[b],
          pairValid,
          480,
          670,
          Boolean(refs[a].candidate.holo || refs[b].candidate.holo),
        );
        scores.get(refs[a].candidate.handle)!.push(pair.score);
        scores.get(refs[b].candidate.handle)!.push(-pair.score);
      }
    for (const [handle, values] of scores)
      result.scores[handle] = values.length ? Math.min(...values) : 0;
    result.complete = result.warnings.length === 0 && refs.length === input.candidates.length;
    return result;
  };
}
