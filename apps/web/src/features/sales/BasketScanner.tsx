import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import type { Request } from '../settings/GradingCompanies';
import { formatMoney } from '../../shopFormat';
import { publicIdFromScan } from '../../../../../packages/domain/src/cardLabels';
import '../labels/card-labels.css';

type ScannedItem = { _id: string; name: string; status: string; askingPriceCents?: number };
export type ScanResult = 'added' | 'blocked';
type Props<T extends ScannedItem> = {
  request: Request;
  basketIds: readonly string[];
  disabled?: boolean;
  cameraRequest?: number;
  /** Adds the scanned copy once, at its current price. */
  onAdd: (item: T) => ScanResult;
};
type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/** Read the QR identifying the exact stock item. */
export function BasketScanner<T extends ScannedItem>({
  request,
  basketIds,
  disabled = false,
  onAdd,
  cameraRequest = 0,
}: Props<T>) {
  const [status, setStatus] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const [camera, setCamera] = useState(false);
  useEffect(() => {
    if (cameraRequest && !disabled) setCamera(true);
  }, [cameraRequest]);
  const basket = useRef(new Set(basketIds)),
    pending = useRef(new Set<string>());
  basket.current = new Set(basketIds);

  const live = useRef({ disabled, onAdd });
  live.current = { disabled, onAdd };
  async function handle(text: string) {
    if (live.current.disabled) return;
    const publicId = publicIdFromScan(text);
    if (!publicId)
      return setStatus({
        tone: 'error',
        text: 'Code non reconnu : scannez le QR d’une étiquette de la boutique.',
      });
    if (pending.current.has(publicId)) return;
    pending.current.add(publicId);
    try {
      const result = await request<{ item: T; available: boolean }>(
        `/labels/scan/${encodeURIComponent(publicId)}`,
      );
      const { item } = result;
      if (basket.current.has(item._id))
        return setStatus({ tone: 'info', text: `« ${item.name} » est déjà dans le panier.` });
      if (!result.available)
        return setStatus({
          tone: 'error',
          text:
            item.status === 'sold'
              ? `« ${item.name} » est déjà vendue.`
              : `« ${item.name} » n’est pas disponible à la vente.`,
        });
      if (live.current.disabled || live.current.onAdd(item) === 'blocked')
        return setStatus({
          tone: 'error',
          text: 'Une vente est en cours d’enregistrement : le panier ne peut pas changer.',
        });
      basket.current.add(item._id);
      setStatus({
        tone: 'ok',
        text: `« ${item.name} » ajoutée au panier · ${item.askingPriceCents === undefined ? 'prix à définir' : formatMoney(item.askingPriceCents)}`,
      });
    } catch (error) {
      setStatus({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Lecture impossible.',
      });
    } finally {
      pending.current.delete(publicId);
    }
  }
  return (
    <>
      {status && (
        <p
          className="basket-scanner basket-scanner-status"
          data-tone={status.tone}
          role="status"
          aria-live="polite"
        >
          {status.text}
        </p>
      )}
      {camera && (
        <CameraScanner
          onClose={() => {
            setCamera(false);
          }}
          onCode={(text) => {
            setCamera(false);
            void handle(text);
          }}
        />
      )}
    </>
  );
}

function CameraScanner({
  onCode,
  onClose,
}: {
  onCode: (text: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setError('');
    let stream: MediaStream | undefined,
      timer = 0,
      stopped = false;
    const BarcodeDetector = (
      window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => Detector }
    ).BarcodeDetector;
    const detector = BarcodeDetector ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas'),
      context = canvas.getContext('2d', { willReadFrequently: true });
    async function tick() {
      const element = video.current;
      if (stopped || !element) return;
      if (element.readyState >= 2 && element.videoWidth) {
        let text: string | undefined;
        if (detector) text = (await detector.detect(element).catch(() => []))[0]?.rawValue;
        else if (context) {
          canvas.width = element.videoWidth;
          canvas.height = element.videoHeight;
          context.drawImage(element, 0, 0);
          text = jsQR(
            context.getImageData(0, 0, canvas.width, canvas.height).data,
            canvas.width,
            canvas.height,
          )?.data;
        }
        if (text && !stopped) {
          stopped = true;
          return onCode(text);
        }
      }
      timer = window.setTimeout(tick, 150);
    }
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((media) => {
        stream = media;
        if (stopped) {
          for (const track of media.getTracks()) track.stop();
          return;
        }
        if (video.current) {
          video.current.srcObject = media;
          void video.current.play();
        }
        void tick();
      })
      .catch(() => {
        if (!stopped)
          setError(
            'Caméra indisponible. Vérifiez son autorisation dans le navigateur, puis réessayez.',
          );
      });
    if (!navigator.mediaDevices) setError('Caméra indisponible sur cet appareil.');
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, [onCode, attempt]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="label-dialog basket-scanner">
        <DialogTitle>Scanner avec la caméra</DialogTitle>
        <DialogDescription>
          Cadrez le QR de l’étiquette ; l’exemplaire est ajouté au panier dès sa lecture.
        </DialogDescription>
        {error ? (
          <p className="label-error" role="alert">
            {error}
          </p>
        ) : (
          <video ref={video} muted playsInline aria-label="Aperçu de la caméra" />
        )}
        <div className="label-actions">
          {error && (
            <Button type="button" onClick={() => setAttempt((value) => value + 1)}>
              Réessayer la caméra
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
