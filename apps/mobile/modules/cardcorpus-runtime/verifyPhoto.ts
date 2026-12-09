import { atRecognitionStage } from './pipelineErrors';
import { File } from 'expo-file-system';
import runtime from './index';
import type { GrayImage } from './verifierCore';
import { createPhotoVerifier } from './verifierEngine';
export type { VerificationCandidate, PhotoVerification } from './verifierEngine';

async function grayscale(uri: string): Promise<GrayImage> {
  if (!runtime) throw new Error('Le moteur natif est indisponible.');
  // Temporary tensors are always deleted, including rejected decodes.
  const tensor = await atRecognitionStage('verifier.prepare', () =>
    runtime!.prepareImageTensor(uri, {
      width: 480,
      height: 670,
      gray: true,
      mean: [0],
      std: [1],
    }),
  );
  const file = new File(tensor.uri);
  try {
    const bytes = await file.bytes();
    if (bytes.byteLength !== 480 * 670 * 4) throw new Error('Image de vérification invalide.');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      pixels = new Float32Array(480 * 670);
    for (let i = 0; i < pixels.length; i++) {
      pixels[i] = view.getFloat32(i * 4, true);
      if (!Number.isFinite(pixels[i]) || pixels[i] < 0 || pixels[i] > 1.001)
        throw new Error('Pixels de vérification invalides.');
    }
    return { pixels, width: 480, height: 670 };
  } finally {
    await file.delete();
  }
}

export const verifyPhoto = createPhotoVerifier(grayscale);
