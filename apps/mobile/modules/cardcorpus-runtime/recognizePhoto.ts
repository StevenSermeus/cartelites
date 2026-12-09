import { File, Paths } from 'expo-file-system';
import NativeRuntime from './index';
import { createPhotoRecognizer, type PhotoInput, type PhotoRecognition } from './recognitionEngine';
import { verifyPhoto } from './verifyPhoto';
export type {
  PhotoInput,
  PhotoRecognition,
  RecognizedCard,
  ScanCandidate,
} from './recognitionEngine';
let recognizer: ReturnType<typeof createPhotoRecognizer> | undefined;
export async function recognizePhoto(input: PhotoInput): Promise<PhotoRecognition> {
  if (!NativeRuntime)
    throw Error('Le moteur natif est absent. Installez une version compilée de Cartelite.');
  recognizer ??= createPhotoRecognizer({
    native: NativeRuntime,
    readJson: async <T>(uri: string) => JSON.parse(await new File(uri).text()) as T,
    readBytes: async (uri) => new File(uri).bytes(),
    readFloats: async (uri) => {
      const bytes = await new File(uri).bytes();
      if (bytes.byteLength % 4) throw Error('Fichier de tenseur tronqué');
      return new Float32Array(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      );
    },
    writeBytes: async (values) => {
      const file = new File(
        Paths.cache,
        `cardcorpus-${Date.now()}-${Math.random().toString(36).slice(2)}.mask`,
      );
      await file.write(values);
      return file.uri;
    },
    writeFloats: async (values) => {
      const file = new File(
        Paths.cache,
        `cardcorpus-${Date.now()}-${Math.random().toString(36).slice(2)}.f32`,
      );
      await file.write(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
      return file.uri;
    },
    remove: async (uri) => {
      const file = new File(uri);
      if (file.exists) await file.delete();
    },
    verify: verifyPhoto,
  });
  return recognizer(input);
}
