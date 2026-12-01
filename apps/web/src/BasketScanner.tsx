import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { FiCamera, FiMaximize } from 'react-icons/fi';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog';
import type { Request } from './GradingCompanies';
import { formatMoney } from './shopFormat';
import { publicIdFromScan } from '../../../packages/domain/src/cardLabels';
import './card-labels.css';

type ScannedItem = { _id: string; name: string; status: string; askingPriceCents?: number };
export type ScanResult = 'added' | 'blocked';
type Props<T extends ScannedItem> = {
  request: Request;
  basketIds: readonly string[];
  disabled?: boolean;
  /** Adds the scanned copy once, at its current price. */
  onAdd: (item: T) => ScanResult;
};
type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/** Caisse: a 2D hand scanner types the label URL followed by Enter; the camera reads the same QR. */
export function BasketScanner<T extends ScannedItem>({ request, basketIds, disabled = false, onAdd }: Props<T>) {
  const [code, setCode] = useState(''), [status, setStatus] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const basket = useRef(new Set(basketIds)), pending = useRef(new Set<string>());
  basket.current = new Set(basketIds);

  async function handle(text: string) {
    const publicId = publicIdFromScan(text);
    if (!publicId) return setStatus({ tone: 'error', text: 'Code non reconnu : scannez le QR d’une étiquette de la boutique.' });
    if (pending.current.has(publicId)) return;
    pending.current.add(publicId);
    try {
      const result = await request<{ item: T; available: boolean }>(`/labels/scan/${encodeURIComponent(publicId)}`);
      const { item } = result;
      if (basket.current.has(item._id)) return setStatus({ tone: 'info', text: `« ${item.name} » est déjà dans le panier.` });
      if (!result.available) return setStatus({ tone: 'error', text: item.status === 'sold' ? `« ${item.name} » est déjà vendue.` : `« ${item.name} » n’est pas disponible à la vente.` });
      if (onAdd(item) === 'blocked') return setStatus({ tone: 'error', text: 'Une vente est en cours d’enregistrement : le panier ne peut pas changer.' });
      basket.current.add(item._id);
      setStatus({ tone: 'ok', text: `« ${item.name} » ajoutée au panier · ${item.askingPriceCents === undefined ? 'prix à définir' : formatMoney(item.askingPriceCents)}` });
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : 'Lecture impossible.' });
    } finally {
      pending.current.delete(publicId);
    }
  }
  return (
    <section className="basket-scanner" aria-label="Scanner une étiquette">
      <form onSubmit={event => { event.preventDefault(); const value = code; setCode(''); void handle(value); input.current?.focus(); }}>
        <label htmlFor="basket-scan-code">
          <FiMaximize aria-hidden="true" />
          <span className="sr-only">Scanner ou saisir le lien d’une étiquette</span>
          <Input id="basket-scan-code" ref={input} value={code} disabled={disabled} autoComplete="off" autoCorrect="off" spellCheck={false}
            placeholder="Scannez le QR d’une étiquette (douchette 2D)" onChange={event => setCode(event.target.value)} />
        </label>
        <Button type="submit" variant="secondary" disabled={disabled || !code.trim()}>Ajouter</Button>
        <Button type="button" variant="outline" disabled={disabled} onClick={() => setCamera(true)}><FiCamera aria-hidden="true" /> Caméra</Button>
      </form>
      <p className="basket-scanner-status" data-tone={status?.tone} role="status" aria-live="polite">{status?.text}</p>
      {camera && <CameraScanner onClose={() => { setCamera(false); input.current?.focus(); }} onCode={text => { setCamera(false); void handle(text); }} />}
    </section>
  );
}

function CameraScanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), [error, setError] = useState('');
  useEffect(() => {
    let stream: MediaStream | undefined, timer = 0, stopped = false;
    const BarcodeDetector = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
    const detector = BarcodeDetector ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true });
    async function tick() {
      const element = video.current;
      if (stopped || !element) return;
      if (element.readyState >= 2 && element.videoWidth) {
        let text: string | undefined;
        if (detector) text = (await detector.detect(element).catch(() => []))[0]?.rawValue;
        else if (context) {
          canvas.width = element.videoWidth; canvas.height = element.videoHeight;
          context.drawImage(element, 0, 0);
          text = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
        }
        if (text && !stopped) { stopped = true; return onCode(text); }
      }
      timer = window.setTimeout(tick, 150);
    }
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(media => {
        stream = media;
        if (stopped) { for (const track of media.getTracks()) track.stop(); return; }
        if (video.current) { video.current.srcObject = media; void video.current.play(); }
        void tick();
      })
      .catch(() => setError('Caméra indisponible. Autorisez la caméra (connexion HTTPS requise) ou utilisez la douchette.'));
    if (!navigator.mediaDevices) setError('Caméra indisponible sur cet appareil.');
    return () => { stopped = true; window.clearTimeout(timer); for (const track of stream?.getTracks() ?? []) track.stop(); };
  }, [onCode]);
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="label-dialog basket-scanner">
        <DialogTitle>Scanner avec la caméra</DialogTitle>
        <DialogDescription>Cadrez le QR de l’étiquette ; l’exemplaire est ajouté au panier dès sa lecture.</DialogDescription>
        {error ? <p className="label-error" role="alert">{error}</p> : <video ref={video} muted playsInline aria-label="Aperçu de la caméra" />}
        <div className="label-actions"><Button type="button" variant="secondary" onClick={onClose}>Fermer</Button></div>
      </DialogContent>
    </Dialog>
  );
}
