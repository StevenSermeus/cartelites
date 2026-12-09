import { LoadState } from '../components/workspace/LoadState';
import { formatMoney } from '../shopFormat';
import { Share2, Printer, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import type { Item } from '../models';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { ReadPagination } from '../components/workspace/ReadPagination';
import { Button } from '../components/ui/button';
import {
  LabelPrintDialog,
  LabelStatusBadge,
  ShareCardDialog,
  type PrintRequest,
} from '../features/labels/CardLabels';
export function LabelsPage() {
  const { request } = useAuth(),
    [params] = useSearchParams(),
    [selected, setSelected] = useState<string[]>([]),
    [print, setPrint] = useState<PrintRequest | null>(null),
    [share, setShare] = useState<Item | null>(null),
    [message, setMessage] = useState('');
  const data = useReadPage<Item>(request, '/stock', { search: params.get('q') ?? '' }, true);
  return (
    <>
      <PageHeading
        title="Étiquettes"
        description="Choisissez les articles, vérifiez l’aperçu, puis imprimez."
      />
      <div className="sticky-search labels-sticky-controls">
        <PageSearch label="Rechercher un article à étiqueter" />
        <div className="labels-selection-toolbar">
          <label className="labels-select-page">
            <input
              type="checkbox"
              aria-label="Sélectionner cette page"
              checked={
                data.items.length > 0 && data.items.every((item) => selected.includes(item._id))
              }
              ref={(element) => {
                if (element)
                  element.indeterminate =
                    data.items.some((item) => selected.includes(item._id)) &&
                    !data.items.every((item) => selected.includes(item._id));
              }}
              disabled={!data.items.length}
              onChange={(event) =>
                setSelected((previous) =>
                  event.target.checked
                    ? [...new Set([...previous, ...data.items.map((item) => item._id)])].slice(
                        0,
                        500,
                      )
                    : previous.filter((id) => !data.items.some((item) => item._id === id)),
                )
              }
            />
            Cette page
          </label>
          <Button
            size="icon"
            variant="ghost"
            title="Effacer la sélection"
            aria-label="Effacer la sélection"
            disabled={!selected.length}
            onClick={() => setSelected([])}
          >
            <X aria-hidden="true" />
          </Button>
          <Button
            disabled={!selected.length}
            onClick={() => setPrint({ mode: 'items', itemIds: selected })}
          >
            <Printer aria-hidden="true" /> Aperçu ({selected.length})
          </Button>
        </div>
      </div>
      <details className="labels-batch-actions">
        <summary>Préparer un lot automatiquement</summary>
        <div className="actions">
          <Button variant="outline" onClick={() => setPrint({ mode: 'toPrint' })}>
            Préparer les nouvelles étiquettes
          </Button>
          <Button variant="outline" onClick={() => setPrint({ mode: 'toReprint' })}>
            Préparer les étiquettes modifiées
          </Button>
        </div>
      </details>
      <LoadState
        loading={data.busy}
        error={data.error}
        retry={data.reload}
        empty={
          !data.busy && !data.items.length
            ? 'Aucun article trouvé. Modifiez la recherche.'
            : undefined
        }
      />
      {message && <p role="status">{message}</p>}
      <div className="record-list labels-selection-list">
        {data.items.map((item) => (
          <div className="record-row labels-selection-row" key={item._id}>
            <label className="labels-selection-target">
              <input
                type="checkbox"
                aria-label={`Sélectionner ${item.name}`}
                checked={selected.includes(item._id)}
                disabled={!selected.includes(item._id) && selected.length >= 500}
                onChange={(event) =>
                  setSelected((previous) =>
                    event.target.checked
                      ? [...previous, item._id]
                      : previous.filter((id) => id !== item._id),
                  )
                }
              />
            </label>
            <span>
              <strong>{item.name}</strong>
              <small>
                {[
                  item.series,
                  item.identifier,
                  item.language,
                  item.gradingCompany,
                  item.gradingGrade,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <small>
                {item.askingPriceCents == null
                  ? 'Prix à définir'
                  : formatMoney(item.askingPriceCents)}{' '}
                · {item.purchaseReference || `Réf. ${item._id.slice(-8)}`}
              </small>
              <LabelStatusBadge item={item} />
            </span>
            <Button
              className="labels-share-action"
              variant="ghost"
              aria-label={`Partager le QR de ${item.name}`}
              title="Partager le QR"
              onClick={() => setShare(item)}
            >
              <Share2 aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>
      <ReadPagination data={data} />
      {print && (
        <LabelPrintDialog
          print={print}
          request={request}
          onClose={() => setPrint(null)}
          onRecorded={(text) => {
            setMessage(text);
            setSelected([]);
            data.reload();
          }}
        />
      )}
      {share && <ShareCardDialog item={share} request={request} onClose={() => setShare(null)} />}
    </>
  );
}
