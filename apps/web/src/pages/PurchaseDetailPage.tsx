import { ActivityBackLink } from '../components/workspace/ActivityBackLink';
import { useRef, useState } from 'react';
import { Link, useParams, useSearchParams, useLocation } from 'react-router';
import { useResource } from '../hooks/useResource';
import { useAuth } from '../providers/AuthProvider';
import type { Purchase } from '../models';
import { formatDate, formatMoney, shopDateInput, shopDateTimestamp } from '../shopFormat';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { PurchaseCorrectionEditor } from '../features/purchases/PurchaseCorrectionEditor';
import { ReceiptSigning } from '../features/documents/ReceiptSigning';
import { API } from '../realtime';
import { conditionLabel, languageLabel } from '../lib/cardLabels';
export function PurchaseDetailPage() {
  const location = useLocation();
  const contactOrigin =
    typeof location.state?.contactOrigin === 'string' ? location.state.contactOrigin : '';
  const contactSearch =
    typeof location.state?.contactSearch === 'string' ? location.state.contactSearch : '';
  const listPath =
    location.state?.purchaseListPath === '/admin/purchase-history'
      ? '/admin/purchase-history'
      : '/admin/purchases';
  const listSearch =
    typeof location.state?.purchaseListSearch === 'string' ? location.state.purchaseListSearch : '';
  const { id = '' } = useParams(),
    [params] = useSearchParams(),
    { request } = useAuth(),
    data = useResource<Purchase>(`/purchases/${encodeURIComponent(id)}`);
  const attachments = useResource<{ _id: string; filename: string }[]>(
    `/purchases/${encodeURIComponent(id)}/attachments`,
  );
  const [editing, setEditing] = useState(false),
    [action, setAction] = useState<'validate' | 'cancel' | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [date, setDate] = useState('');
  const lock = useRef(false);
  async function mutate(path: string, body?: BodyInit, method: 'POST' | 'PATCH' = 'POST') {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await request(path, { method, body: body ?? '{}' });
      data.reload();
      setAction(null);
      setDate('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement non confirmé.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function attach(file?: File) {
    if (!file || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('purchaseId', id);
      body.append('file', file);
      body.append('operationId', crypto.randomUUID());
      await request('/attachments', { method: 'POST', body });
      attachments.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Envoi impossible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const purchase = data.data;
  return (
    <>
      <ActivityBackLink
        fallback={
          contactOrigin
            ? `/admin/clients/${encodeURIComponent(contactOrigin)}`
            : `${listPath}${listSearch ? `?${listSearch}` : ''}`
        }
        fallbackState={contactOrigin ? { contactSearch } : undefined}
      >
        {contactOrigin ? '← Retour au contact' : '← Tous les rachats'}
      </ActivityBackLink>
      <LoadState loading={data.loading} error={data.error || error} retry={data.reload} />
      {purchase && (
        <>
          {params.has('created') && (
            <p role="status">
              Le dossier a été créé. Vérifiez le document et les signatures avant validation.
            </p>
          )}
          <PageHeading
            title={purchase.reference || 'Dossier de rachat'}
            description={`${purchase.sellerName} · ${formatDate(purchase.occurredAt)} · ${({ pending: 'À terminer', completed: 'Validé', active: 'Validé', cancelled: 'Annulé' } as Record<string, string>)[purchase.status] ?? purchase.status}`}
          />
          <section className="purchase-dossier-summary">
            <div>
              <span>Montant du rachat</span>
              <strong>
                {purchase.summary?.totalCostCents != null
                  ? formatMoney(purchase.summary.totalCostCents)
                  : 'Coût à compléter'}
              </strong>
              <small>{purchase.summary?.itemCount ?? purchase.items.length} article(s)</small>
            </div>
            <div>
              <span>Versement enregistré</span>
              <strong>
                {purchase.summary?.payment
                  ? formatMoney(purchase.summary.payment.totalCents)
                  : 'Non renseigné'}
              </strong>
              {purchase.summary?.payment && (
                <small>
                  Espèces {formatMoney(purchase.summary.payment.cashCents)} · Virement{' '}
                  {formatMoney(purchase.summary.payment.bankCents)}
                </small>
              )}
              {purchase.summary?.paymentNeedsReview && (
                <small role="status">
                  Le versement diffère du montant actuel : à vérifier dans le livre de caisse.
                </small>
              )}
            </div>
            <div>
              <span>Bénéfice potentiel brut</span>
              <strong>
                {purchase.summary?.potentialProfitCents != null
                  ? formatMoney(purchase.summary.potentialProfitCents)
                  : 'À compléter'}
              </strong>
              <small>
                {purchase.summary?.expectedSalesCents != null
                  ? `Ventes prévues : ${formatMoney(purchase.summary.expectedSalesCents)}`
                  : `${purchase.summary?.missingPrices ?? 0} prix de vente à renseigner`}
              </small>
              <small>Pour tout le rachat aux prix affichés, avant TVA et frais.</small>
            </div>
            <p>
              {purchase.status === 'pending'
                ? 'Vérifiez les articles, faites signer le document, puis validez le rachat pour mettre les cartes en stock.'
                : purchase.status === 'cancelled'
                  ? 'Ce dossier annulé reste consultable dans votre historique.'
                  : 'Le rachat est validé. Retrouvez ses articles et ses justificatifs ci-dessous.'}
            </p>
          </section>
          <div className="actions">
            <Button
              variant="outline"
              disabled={busy || purchase.status === 'cancelled'}
              onClick={() => setEditing(true)}
            >
              Corriger le rachat
            </Button>
            <ReceiptSigning
              kind="purchase"
              targetId={id}
              request={request}
              allowSigning={purchase.status !== 'cancelled'}
            />
            {purchase.status === 'pending' && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => setAction('validate')}>
                  Valider le rachat
                </Button>
                <Button disabled={busy} variant="ghost" onClick={() => setAction('cancel')}>
                  Annuler ce dossier
                </Button>
              </>
            )}
          </div>
          <div className="record-list">
            {purchase.items.map((item) => (
              <Link
                className="record-row"
                key={item._id}
                to={`/admin/stock/${encodeURIComponent(item._id)}`}
              >
                <span>
                  <strong>{item.name}</strong>
                  <small>{[item.series, item.identifier].filter(Boolean).join(' · ')}</small>
                  <small>
                    {[
                      languageLabel(item.language),
                      conditionLabel(item.condition),
                      [item.gradingCompany, item.gradingGrade].filter(Boolean).join(' '),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                <span>
                  {item.purchasePriceCents == null
                    ? 'Coût non renseigné'
                    : formatMoney(item.purchasePriceCents)}
                </span>
              </Link>
            ))}
          </div>
          <section className="detail-panel">
            <h2>Date et justificatifs</h2>
            <div className="actions">
              <Input
                type="date"
                aria-label="Date du rachat"
                value={date || shopDateInput(new Date(purchase.occurredAt))}
                onChange={(event) => setDate(event.target.value)}
              />
              <Button
                variant="outline"
                disabled={!date || busy}
                onClick={() =>
                  void mutate(
                    `/purchases/${encodeURIComponent(id)}`,
                    JSON.stringify({ occurredAt: shopDateTimestamp(date) }),
                    'PATCH',
                  )
                }
              >
                Enregistrer la date
              </Button>
            </div>
            <LoadState
              loading={attachments.loading}
              error={attachments.error}
              retry={attachments.reload}
            />
            {attachments.data?.map((file) => (
              <p key={file._id}>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={`${API}/attachments/${encodeURIComponent(file._id)}/download`}
                >
                  {file.filename}
                </a>
              </p>
            ))}
            <label className="form-stack">
              Ajouter un justificatif
              <Input
                type="file"
                disabled={busy}
                onChange={(event) => {
                  void attach(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
            </label>
          </section>
          <PurchaseCorrectionEditor
            purchaseId={editing ? id : null}
            request={request}
            onClose={() => setEditing(false)}
            onSaved={async () => data.reload()}
          />
          <Dialog
            open={!!action}
            onOpenChange={(open) => {
              if (!open && !busy) setAction(null);
            }}
          >
            <DialogContent>
              <DialogTitle>
                {action === 'validate' ? 'Valider ce rachat ?' : 'Annuler ce dossier ?'}
              </DialogTitle>
              <DialogDescription>
                {action === 'validate'
                  ? 'Les articles de ce dossier entreront dans le stock disponible. Vérifiez les informations et les justificatifs.'
                  : 'Le dossier restera dans l’historique avec son statut annulé.'}
              </DialogDescription>
              <LoadState error={error} />
              <Button
                disabled={busy}
                onClick={() => void mutate(`/purchases/${encodeURIComponent(id)}/${action}`)}
              >
                {busy ? 'Enregistrement…' : 'Confirmer'}
              </Button>
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  );
}
