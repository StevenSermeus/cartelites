import {
  buildInitialize,
  buildInvalidate,
  encodeJobForEngine,
  findDevice,
  flipHorizontal,
  MEDIA,
  parseStatus,
  type RawImageData,
  renderImage,
  STATUS_REQUEST,
} from '@thermal-label/brother-ql-core';
import { labelPaper } from './labelLayout';

// QL-700 in printer mode; Editor Lite uses a different product ID.
const vendorId = 0x04f9,
  productId = 0x2042;
export const brotherRaster = {
  width: 696,
  height: Math.round(labelPaper.stripHeight * labelPaper.dpi / 25.4) - 70,
  margin: 35,
  pageWidth: 732,
  pageHeight: Math.round(labelPaper.stripHeight * labelPaper.dpi / 25.4),
};
type Endpoint = { endpointNumber: number; direction: string; type: string; packetSize: number };
export interface BrotherUsbDevice {
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(value: number): Promise<void>;
  configuration?: {
    interfaces: { interfaceNumber: number; alternate: { endpoints: Endpoint[] } }[];
  } | null;
  transferOut(
    endpoint: number,
    data: Uint8Array,
  ): Promise<{ status: string; bytesWritten: number }>;
  transferIn(endpoint: number, length: number): Promise<{ status: string; data?: DataView }>;
}
type Usb = {
  requestDevice(options: {
    filters: { vendorId: number; productId: number }[];
  }): Promise<BrotherUsbDevice>;
};
function usb() {
  return (navigator as Navigator & { usb?: Usb }).usb;
}
export function supportsBrotherUsb() {
  return typeof navigator !== 'undefined' && globalThis.isSecureContext && !!usb();
}
export function selectBrother() {
  if (!supportsBrotherUsb())
    throw new Error('Ouvrez le site en HTTPS dans Chrome ou Edge pour imprimer en USB.');
  const connection = usb();
  if (!connection) throw new Error('Connexion USB indisponible dans ce navigateur.');
  // Called directly from the click handler: WebUSB requires user activation.
  return connection.requestDevice({ filters: [{ vendorId, productId }] });
}

export function encodeBrotherStrip(image: RawImageData) {
  if (image.width !== brotherRaster.width || image.height !== brotherRaster.height)
    throw new Error('Dimensions de la bande incorrectes.');
  const engine = findDevice(vendorId, productId)?.engines[0];
  if (!engine) throw new Error('Profil QL-700 indisponible.');
  return encodeJobForEngine(
    [
      {
        bitmap: flipHorizontal(renderImage(image, { dither: false })),
        media: MEDIA[259],
        options: {
          compress: true,
          marginDots: brotherRaster.margin,
          autoCut: true,
          cutAtEnd: true,
        },
      },
    ],
    {},
    engine,
    'QL-700',
  );
}

const errors: Record<string, string> = {
  no_media: 'Aucun rouleau dans la Brother.',
  media_end: 'Le rouleau est terminé ou ne peut pas avancer.',
  cutter_jam: 'Le coupe-papier est bloqué.',
  cover_open: 'Fermez le capot de la Brother.',
  wrong_media: 'Installez un rouleau continu blanc de 62 mm (DK-22205).',
  not_ready: 'La Brother est occupée ou l’impression a été annulée.',
};
export function checkBrotherStatus(bytes: Uint8Array) {
  if (bytes.length !== 32 || bytes[0] !== 0x80 || bytes[1] !== 0x20)
    throw new Error('Réponse de la Brother non reconnue.');
  const status = parseStatus(bytes);
  if (!status.ready)
    throw new Error(
      errors[status.errors[0]?.code] ?? 'La Brother signale une erreur. Vérifiez ses voyants.',
    );
  if (!status.mediaLoaded || status.detectedMedia?.id !== 259)
    throw new Error('Installez un rouleau continu blanc de 62 mm (DK-22205).');
  return bytes[18];
}

/** No retries: a failed transfer may already have printed part of a strip. */
export async function sendBrotherStrips(
  device: BrotherUsbDevice,
  pages: Uint8Array[],
  onProgress: (completed: number) => void,
  onSending: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    const iface = device.configuration?.interfaces.find(
      (i) =>
        i.alternate.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk') &&
        i.alternate.endpoints.some((e) => e.direction === 'in' && e.type === 'bulk'),
    );
    if (!iface) throw new Error('Interface USB de la Brother introuvable. Désactivez Editor Lite.');
    await device.claimInterface(iface.interfaceNumber);
    const input = iface.alternate.endpoints.find((e) => e.direction === 'in' && e.type === 'bulk');
    const output = iface.alternate.endpoints.find(
      (e) => e.direction === 'out' && e.type === 'bulk',
    );
    if (!input || !output) throw new Error('Connexion USB de la Brother incomplète.');
    const write = async (data: Uint8Array) => {
      const result = await device.transferOut(output.endpointNumber, data);
      if (result.status !== 'ok' || result.bytesWritten !== data.length)
        throw new Error(
          'Transfert USB interrompu. Vérifiez les étiquettes déjà sorties avant de relancer.',
        );
    };
    const readUntil = async (wanted: number) => {
      for (;;) {
        // Full endpoint packets avoid Chromium hanging on a 32-byte short read.
        const result = await device.transferIn(
          input.endpointNumber,
          Math.max(32, input.packetSize),
        );
        if (
          result.status !== 'ok' ||
          !result.data ||
          result.data.byteLength % 32 !== 0 ||
          !result.data.byteLength
        )
          throw new Error('Lecture USB interrompue. Vérifiez la connexion de la Brother.');
        const bytes = new Uint8Array(
          result.data.buffer,
          result.data.byteOffset,
          result.data.byteLength,
        );
        for (let offset = 0; offset < bytes.length; offset += 32)
          if (checkBrotherStatus(bytes.subarray(offset, offset + 32)) === wanted) return;
      }
    };
    const bounded = async (work: () => Promise<void>) => {
      try {
        await Promise.race([
          work(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new Error(
                    'La Brother ne répond plus. Vérifiez les bandes sorties avant de relancer.',
                  ),
                ),
              20000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };
    await bounded(async () => {
      await write(buildInvalidate());
      await write(buildInitialize());
      await write(STATUS_REQUEST);
      await readUntil(0);
    });
    for (let page = 0; page < pages.length; page++) {
      onSending();
      await bounded(async () => {
        await Promise.all([
          readUntil(1), // Physical print-complete response, not merely USB transfer success.
          (async () => {
            for (let offset = 0; offset < pages[page].length; offset += 1024) {
              await write(pages[page].subarray(offset, offset + 1024));
              if (offset + 1024 < pages[page].length)
                await new Promise((resolve) => setTimeout(resolve, 20));
            }
          })(),
        ]);
      });
      onProgress(page + 1);
    }
  } finally {
    clearTimeout(timer);
    // Closing also cancels a pending bulk-IN read on timeout/disconnection.
    await device.close().catch(() => {});
  }
}

/** Keep physical scale: crop unprintable margins instead of shrinking the QR. */
export async function rasterizeBrotherSvg(svg: SVGSVGElement): Promise<RawImageData> {
  // outerHTML is HTML, not XML: it emits &nbsp; in French prices, which is not
  // a defined SVG/XML entity and makes Image.decode() reject the whole label.
  const source = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error('Conversion de l’image de l’étiquette impossible. Aucune impression n’a été envoyée.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = brotherRaster.pageWidth;
    canvas.height = brotherRaster.pageHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Création de l’image d’impression impossible.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = context.getImageData(
      18,
      brotherRaster.margin,
      brotherRaster.width,
      brotherRaster.height,
    );
    return { width: data.width, height: data.height, data: new Uint8Array(data.data.buffer) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
