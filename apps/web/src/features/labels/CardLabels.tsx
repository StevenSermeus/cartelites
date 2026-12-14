import {
  Check as FiCheck,
  Copy as FiCopy,
  ExternalLink as FiExternalLink,
  Printer as FiPrinter,
  Share2 as FiShare2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  formatLabelPrice,
  type LabelEntry,
  type LabelSource,
  labelStatus,
  labelStatusText,
  publicCardUrl,
  tracksLabel,
} from '../../../../../packages/domain/src/cardLabels';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import {
  encodeBrotherStrip,
  rasterizeBrotherSvg,
  selectBrother,
  sendBrotherStrips,
  supportsBrotherUsb,
} from '../../lib/brotherPrint';
import {
  type LabelFormat,
  type LabelLogo,
  labelFont,
  labelPaper,
  layoutStrips,
  type MeasureText,
  type StickerLayout,
  type StripLayout,
} from '../../lib/labelLayout';
import { monochromeLogo } from '../../lib/labelLogo';
import { publicSiteUrl } from '../../lib/publicSite';
import { realtime } from '../../realtime';
import type { Request } from '../settings/GradingCompanies';
import './card-labels.css';

export type LabelledItem = LabelSource & { _id: string; name: string; publicId?: string };
export type LabelSummary = { toPrint: number; toReprint: number; upToDate: number };
export type PrintRequest = { mode: 'toPrint' | 'toReprint' } | { mode: 'items'; itemIds: string[] };

export function LabelStatusBadge({ item }: { item: LabelledItem }) {
  if (!tracksLabel(item))
    return <span className="label-status label-status-none">Stock en quantité</span>;
  const status = labelStatus(item);
  return <span className={`label-status label-status-${status}`}>{labelStatusText[status]}</span>;
}

export function useLabelSummary(enabled: boolean) {
  const [summary, setSummary] = useState<LabelSummary | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    return realtime.subscribe<LabelSummary>(
      'labels:summary',
      {},
      (value) => {
        setSummary(value);
        setError('');
      },
      (e) => setError(e.message),
    );
  }, [enabled]);
  return { summary, error };
}

/** Gives the existing stock its permanent public identifiers once per session. */
let backfill: Promise<void> | undefined;
export function assignMissingPublicIds(request: Request) {
  backfill ??= (async () => {
    for (let batch = 0; batch < 100; batch++) {
      const result = await request<{ done: boolean }>('/labels/public-ids', {
        method: 'POST',
        body: '{}',
      });
      if (result.done) return;
    }
  })().catch(() => {
    backfill = undefined;
  });
  return backfill;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  }
}

export function ShareCardDialog({
  item,
  request,
  onClose,
}: {
  item: LabelledItem;
  request: Request;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(''),
    [status, setStatus] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    (async () => {
      const [site, publicId] = await Promise.all([
        publicSiteUrl(),
        item.publicId ??
          request<{ publicId: string }>('/labels/share', {
            method: 'POST',
            body: JSON.stringify({ itemId: item._id }),
          }).then((result) => result.publicId),
      ]);
      if (active) setUrl(publicCardUrl(site, publicId));
    })().catch(() => {
      if (active)
        setError('Le lien de partage ne peut pas être créé. Vérifiez la connexion puis réessayez.');
    });
    return () => {
      active = false;
    };
  }, [item._id, item.publicId, request]);
  const qr = useMemo(() => {
    if (!url) return null;
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const path: string[] = [];
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++)
        if (modules.get(y, x)) path.push(`M${x + 4} ${y + 4}h1v1h-1z`);
    return { size: modules.size + 8, path: path.join('') };
  }, [url]);
  const canShare = typeof navigator.share === 'function';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="label-dialog">
        <DialogTitle>Partager {item.name}</DialogTitle>
        <DialogDescription>
          Ce lien ouvre la fiche publique de cet exemplaire, sans compte, avec son prix et sa
          disponibilité à jour.
        </DialogDescription>
        {error ? (
          <p className="label-error" role="alert">
            {error}
          </p>
        ) : (
          <>
            {qr && (
              <figure style={{ margin: '0 auto', textAlign: 'center' }}>
                <svg
                  width="220"
                  height="220"
                  viewBox={`0 0 ${qr.size} ${qr.size}`}
                  role="img"
                  aria-label={`QR code de la fiche de ${item.name}`}
                >
                  <rect width={qr.size} height={qr.size} fill="#fff" />
                  <path d={qr.path} fill="#000" shapeRendering="crispEdges" />
                </svg>
                <figcaption>Scannez pour ouvrir cette carte</figcaption>
              </figure>
            )}
            <label className="label-share-url" htmlFor="share-card-url">
              Lien de la carte
            </label>
            <Input
              id="share-card-url"
              className="label-share-url"
              readOnly
              value={url || 'Création du lien…'}
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className="label-actions">
              <Button
                type="button"
                disabled={!url}
                onClick={async () =>
                  setStatus(
                    (await copyText(url))
                      ? 'Lien copié'
                      : 'Copie impossible : sélectionnez le lien.',
                  )
                }
              >
                <FiCopy aria-hidden="true" /> Copier le lien
              </Button>
              {canShare && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!url}
                  onClick={() => navigator.share({ title: item.name, url }).catch(() => {})}
                >
                  <FiShare2 aria-hidden="true" /> Envoyer…
                </Button>
              )}
              {url && (
                <Button asChild variant="ghost">
                  <a href={url} target="_blank" rel="noopener">
                    <FiExternalLink aria-hidden="true" /> Ouvrir la fiche
                  </a>
                </Button>
              )}
            </div>
            <p className="label-confirmation" role="status" aria-live="polite">
              {status && (
                <>
                  <FiCheck aria-hidden="true" /> {status}
                </>
              )}
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

let canvas: HTMLCanvasElement | undefined;
const measureWithFont: MeasureText = (text, size, bold) => {
  canvas ??= document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return [...text].length * size * (bold ? 0.62 : 0.56);
  context.font = `${bold ? 700 : 400} 100px ${labelFont}`;
  return (context.measureText(text).width / 100) * size;
};

function qrPath(qr: NonNullable<StickerLayout['qr']>) {
  const parts: string[] = [],
    offset = labelPaper.quietModules;
  for (let row = 0; row < qr.size; row++)
    for (let col = 0; col < qr.size; col++)
      if (qr.dark[row * qr.size + col])
        parts.push(
          `M${(qr.x + (col + offset) * qr.module).toFixed(4)} ${(qr.y + (row + offset) * qr.module).toFixed(4)}h${qr.module.toFixed(4)}v${qr.module.toFixed(4)}h-${qr.module.toFixed(4)}z`,
        );
  return parts.join('');
}
export function LabelStrip({ strip, className }: { strip: StripLayout; className?: string }) {
  const { stripWidth: width, stripHeight: height, stickerWidth } = labelPaper;
  return (
    <svg
      className={className}
      width={`${width}mm`}
      height={`${height}mm`}
      viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={strip.stickers
        .map(
          (sticker) =>
            `${sticker.entry.name} ${sticker.identifier?.text ?? ''} ${sticker.price.text} ${sticker.condition.text}`,
        )
        .join(' · ')}
    >
      <rect width={width} height={height} fill="#fff" />
      <path
        d={`M${stickerWidth} ${height / 2 - 1}v2`}
        stroke="#000"
        strokeWidth={0.15}
      />
      {strip.stickers.map((sticker) => (
        <g key={sticker.entry.itemId}>
          <text
            x={sticker.name.x}
            y={sticker.name.baseline}
            fontSize={sticker.name.size}
            fontWeight={700}
            fontFamily={labelFont}
            fill="#000"
          >
            {sticker.name.text}
          </text>
          {sticker.identifier && (
            <text
              x={sticker.identifier.x}
              y={sticker.identifier.baseline}
              fontSize={sticker.identifier.size}
              fontWeight={700}
              fontFamily={labelFont}
              fill="#000"
            >
              {sticker.identifier.text}
            </text>
          )}
          {sticker.qr && <path d={qrPath(sticker.qr)} fill="#000" shapeRendering="crispEdges" />}
          <text
            x={sticker.price.x}
            y={sticker.price.baseline}
            fontSize={sticker.price.size}
            fontWeight={700}
            fontFamily={labelFont}
            fill="#000"
          >
            {sticker.price.text}
          </text>
          <text
            x={sticker.condition.x}
            y={sticker.condition.baseline}
            fontSize={sticker.condition.size}
            fontFamily={labelFont}
            fill="#000"
          >
            {sticker.condition.text}
          </text>
          {sticker.logo && (
            <image
              href={sticker.logo.href}
              x={sticker.logo.x}
              y={sticker.logo.y}
              width={sticker.logo.width}
              height={sticker.logo.height}
              preserveAspectRatio="xMidYMid meet"
            />
          )}
        </g>
      ))}
    </svg>
  );
}

const printStyle = `@page{size:${labelPaper.stripWidth}mm ${labelPaper.stripHeight}mm;margin:0}
@media print{html,body{margin:0!important;padding:0!important;background:#fff!important}body>*:not(.label-print-root){display:none!important}
.label-print-root{display:block!important;position:static!important}.label-print-root svg{display:block;width:${labelPaper.stripWidth}mm;height:${labelPaper.stripHeight}mm;break-after:page;page-break-after:always}
.label-print-root svg:last-child{break-after:auto;page-break-after:auto}}`;

type Job = { jobId: string; entries: LabelEntry[]; remaining: number };
type Phase = 'preparing' | 'ready' | 'printing' | 'confirm' | 'saving';

/** Prepares a job, prints it at 100 % on 62 × 20 mm pages, then records only the labels confirmed as printed. */
export function LabelPrintDialog({
  print,
  request,
  onClose,
  onRecorded,
}: {
  print: PrintRequest;
  request: Request;
  onClose: () => void;
  onRecorded: (message: string) => void;
}) {
  const [job, setJob] = useState<Job | null>(null),
    [site, setSite] = useState(''),
    [logo, setLogo] = useState<LabelLogo | null>(null);
  const [phase, setPhase] = useState<Phase>('preparing'),
    [error, setError] = useState(''),
    [printed, setPrinted] = useState<Set<string>>(new Set());
  const [withLogo, setWithLogo] = useState(true);
  const [format, setFormat] = useState<LabelFormat>('full');
  const confirmId = useRef(crypto.randomUUID());
  const printRoot = useRef<HTMLDivElement>(null);
  const printing = useRef(false);
  const [progress, setProgress] = useState('');
  // Preparing creates a print job: run it once per dialog, never on re-render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one job per opened dialog
  useEffect(() => {
    let active = true;
    Promise.all([
      request<Job>('/labels/prepare', {
        method: 'POST',
        body: JSON.stringify({ operationId: crypto.randomUUID(), ...print }),
      }),
      publicSiteUrl(),
      monochromeLogo(),
    ])
      .then(([prepared, origin, image]) => {
        if (!active) return;
        setJob(prepared);
        setSite(origin);
        setLogo(image);
        setPrinted(new Set());
        setPhase('ready');
      })
      .catch((e) => {
        if (active)
          setError(e instanceof Error ? e.message : 'Préparation des étiquettes impossible.');
      });
    return () => {
      active = false;
    };
  }, []);
  const strips = useMemo(
    () =>
      job && site
        ? layoutStrips(job.entries, site, measureWithFont, withLogo ? logo : null, format)
        : [],
    [job, site, logo, withLogo, format],
  );
  const count = job?.entries.length ?? 0;
  function startPrint() {
    setPrinted(new Set());
    setError('');
    // Browsers do not report whether the printer actually produced the labels.
    requestAnimationFrame(() => {
      window.print();
      setPhase('confirm');
    });
  }
  async function printBrother() {
    if (printing.current) return;
    printing.current = true;
    let sending = false;
    let device: Awaited<ReturnType<typeof selectBrother>> | undefined;
    setError('');
    setPrinted(new Set());
    setProgress('Sélectionnez la Brother QL-700 dans la fenêtre du navigateur…');
    setPhase('printing');
    try {
      device = await selectBrother();
      setProgress('Préparation et vérification de la Brother…');
      const svgs = Array.from(printRoot.current?.querySelectorAll('svg') ?? []);
      if (svgs.length !== strips.length || !svgs.length)
        throw new Error('Aperçu indisponible. Fermez puis rouvrez l’impression.');
      const pages = await Promise.all(
        svgs.map(async (svg) => encodeBrotherStrip(await rasterizeBrotherSvg(svg.outerHTML))),
      );
      await sendBrotherStrips(
        device,
        pages,
        (completed) =>
          setProgress(
            `${completed} bande${completed > 1 ? 's' : ''} imprimée${completed > 1 ? 's' : ''} sur ${pages.length}…`,
          ),
        () => {
          sending = true;
        },
      );
      setPhase('confirm');
    } catch (e) {
      setPhase(sending ? 'confirm' : 'ready');
      if (!(e instanceof Error && e.name === 'NotFoundError')) {
        setError(
          `${e instanceof Error ? e.message : 'Connexion USB impossible.'}${sending ? ' Sélectionnez uniquement les étiquettes réellement sorties.' : ' Fermez P-touch Editor si l’imprimante est déjà utilisée.'}`,
        );
      }
    } finally {
      await device?.close().catch(() => {});
      printing.current = false;
    }
  }
  async function confirm() {
    if (!job || !printed.size) return;
    setPhase('saving');
    setError('');
    try {
      const itemIds = job.entries.map((entry) => entry.itemId).filter((id) => printed.has(id));
      const result = await request<{ recorded: number }>('/labels/confirm', {
        method: 'POST',
        body: JSON.stringify({ operationId: confirmId.current, jobId: job.jobId, itemIds }),
      });
      const rest = count - result.recorded;
      onRecorded(
        `${result.recorded} étiquette${result.recorded > 1 ? 's' : ''} enregistrée${result.recorded > 1 ? 's' : ''}.${rest ? ` ${rest} carte${rest > 1 ? 's restent' : ' reste'} à traiter.` : ''}${job.remaining ? ` ${job.remaining} autre${job.remaining > 1 ? 's' : ''} carte${job.remaining > 1 ? 's' : ''} dans le lot suivant.` : ''}`,
      );
      onClose();
    } catch (e) {
      setPhase('confirm');
      setError(
        `${e instanceof Error ? e.message : 'Enregistrement impossible.'} Les étiquettes ne sont pas encore enregistrées : réessayez.`,
      );
    }
  }
  const title =
    print.mode === 'toReprint'
      ? 'Réimprimer les étiquettes modifiées'
      : print.mode === 'items'
        ? 'Imprimer l’étiquette'
        : 'Imprimer toutes les étiquettes';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && phase !== 'saving' && phase !== 'printing') onClose();
      }}
    >
      <DialogContent
        className="label-dialog label-print-dialog"
        showCloseButton={phase !== 'printing' && phase !== 'saving'}
      >
        <DialogTitle>
          {phase === 'confirm' || phase === 'saving' ? 'Confirmer les étiquettes imprimées' : title}
        </DialogTitle>
        <DialogDescription>Vérifiez l’aperçu avant de lancer l’impression.</DialogDescription>
        {error && (
          <p className="label-error" role="alert">
            {error}
          </p>
        )}
        <details className="label-printer-settings">
          <summary>Réglages de l’imprimante</summary>
          <p>
            Brother QL-700, QL-600B ou QL-800, rouleau continu blanc 62 mm (DK-22205). Format 62 ×
            20 mm, échelle 100 %, marges nulles, coupe automatique à chaque étiquette.
          </p>
        </details>
        {phase === 'preparing' && !error && <p role="status">Préparation des étiquettes…</p>}
        {phase === 'printing' && (
          <p role="status" aria-live="polite">
            {progress} Gardez cette fenêtre ouverte.
          </p>
        )}
        {job &&
          phase === 'ready' &&
          (count ? (
            <>
              <p role="status">
                {count} exemplaire{count > 1 ? 's' : ''} sur {strips.length} bande
                {strips.length > 1 ? 's' : ''}.
                {job.remaining
                  ? ` ${job.remaining} autre${job.remaining > 1 ? 's' : ''} carte${job.remaining > 1 ? 's' : ''} suivront dans un prochain lot.`
                  : ''}
              </p>
              <label className="label-option">
                <input
                  type="checkbox"
                  checked={format === 'priceCondition'}
                  onChange={(event) => setFormat(event.target.checked ? 'priceCondition' : 'full')}
                />
                État et prix uniquement (sans QR code ni logo)
              </label>
              {format === 'full' && (
                <label className="label-option">
                  <input
                    type="checkbox"
                    checked={withLogo && !!logo}
                    disabled={!logo}
                    onChange={(event) => setWithLogo(event.target.checked)}
                  />
                  {logo
                    ? 'Afficher le logo (si l’espace le permet)'
                    : 'Logo indisponible : mise en page sans logo'}
                </label>
              )}
              <section className="label-preview" aria-label="Aperçu des bandes">
                {strips.map((strip) => (
                  <figure key={strip.index} className="label-preview-band">
                    <figcaption>
                      {strip.stickers
                        .map((sticker) =>
                          [sticker.entry.name, sticker.entry.identifier]
                            .filter(Boolean)
                            .join(' · '),
                        )
                        .join(' / ')}
                    </figcaption>
                    <LabelStrip strip={strip} className="label-preview-strip" />
                  </figure>
                ))}
              </section>
              <div className="label-actions">
                <Button type="button" variant="secondary" onClick={onClose}>
                  Annuler
                </Button>
                <Button type="button" variant="secondary" onClick={startPrint}>
                  Impression système…
                </Button>
                <Button
                  type="button"
                  disabled={!supportsBrotherUsb()}
                  onClick={() => void printBrother()}
                >
                  <FiPrinter aria-hidden="true" /> Imprimer avec la Brother QL-700
                </Button>
              </div>
              <p className="label-printer-settings">
                {supportsBrotherUsb()
                  ? 'USB direct, sans pilote : allumez la QL-700, désactivez Editor Lite et chargez le rouleau continu blanc 62 mm (DK-22205).'
                  : 'Pour la QL-700 sans pilote, ouvrez ce site en HTTPS dans Chrome ou Edge sur votre ordinateur. Safari et Firefox nécessitent l’impression système avec un pilote installé.'}
              </p>
            </>
          ) : (
            <>
              <p role="status">Aucune étiquette à imprimer.</p>
              <div className="label-actions">
                <Button type="button" onClick={onClose}>
                  Fermer
                </Button>
              </div>
            </>
          ))}
        {job && (phase === 'confirm' || phase === 'saving') && (
          <>
            <p>
              Sélectionnez uniquement les étiquettes réellement sorties de l’imprimante. Les autres
              resteront à imprimer.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={phase === 'saving'}
              onClick={() =>
                setPrinted(
                  printed.size === count
                    ? new Set()
                    : new Set(job.entries.map((entry) => entry.itemId)),
                )
              }
            >
              {printed.size === count ? 'Tout désélectionner' : 'Tout sélectionner'}
            </Button>
            <fieldset className="label-confirm-list" disabled={phase === 'saving'}>
              <legend className="sr-only">Étiquettes réellement imprimées</legend>
              {strips.map((strip) => (
                <div key={strip.index}>
                  <strong>Bande {strip.index + 1}</strong>
                  {strip.stickers.map((sticker, side) => (
                    <label key={sticker.entry.itemId}>
                      <input
                        type="checkbox"
                        checked={printed.has(sticker.entry.itemId)}
                        onChange={(event) =>
                          setPrinted((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(sticker.entry.itemId);
                            else next.delete(sticker.entry.itemId);
                            return next;
                          })
                        }
                      />
                      {side ? 'Droite' : 'Gauche'} · {sticker.entry.name}
                      {sticker.entry.identifier ? ` (${sticker.entry.identifier})` : ''} ·{' '}
                      {formatLabelPrice(sticker.entry.priceCents)} · {sticker.entry.condition}
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
            <div className="label-actions">
              <Button type="button" variant="ghost" disabled={phase === 'saving'} onClick={onClose}>
                Rien n’a été imprimé
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={phase === 'saving'}
                onClick={() => {
                  setError('');
                  setPhase('ready');
                }}
              >
                Revenir à l’aperçu
              </Button>
              <Button
                type="button"
                disabled={phase === 'saving' || !printed.size}
                onClick={() => void confirm()}
              >
                {phase === 'saving'
                  ? 'Enregistrement…'
                  : `Confirmer les étiquettes imprimées (${printed.size})`}
              </Button>
            </div>
          </>
        )}
        {strips.length > 0 &&
          createPortal(
            <div ref={printRoot} className="label-print-root" aria-hidden="true">
              <style>{printStyle}</style>
              {strips.map((strip) => (
                <LabelStrip key={strip.index} strip={strip} />
              ))}
            </div>,
            document.body,
          )}
      </DialogContent>
    </Dialog>
  );
}
