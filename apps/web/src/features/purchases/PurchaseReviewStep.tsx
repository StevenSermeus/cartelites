import { PurchasePaymentFields } from './PurchasePaymentFields';
import { purchasePaymentPayload } from '../../../../../packages/domain/src/purchasePayment';
import { useAuth } from '../../providers/AuthProvider';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePurchaseDraft } from './PurchaseDraftProvider';
import {
  purchaseEntriesTotal,
  purchaseEntryValue,
  purchaseEntryPayload,
} from '../../../../../packages/domain/src/purchaseEntry';
import { useOperation } from '../../hooks/useOperation';
import { useResource } from '../../hooks/useResource';
import type { Client } from '../../models';
import { formatMoney, formatDate, shopDateTimestamp } from '../../shopFormat';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { LoadState } from '../../components/workspace/LoadState';
import { OperationFeedback } from '../../components/forms/OperationFeedback';
export function PurchaseReviewStep() {
  const submissionLock = useRef(false);
  const { request } = useAuth(),
    [uploading, setUploading] = useState(false);
  const { draft, update, remove } = usePurchaseDraft(),
    navigate = useNavigate();
  const operation = useOperation<{ purchaseId: string; itemIds: string[] }>(`purchase:${draft.id}`);
  const client = useResource<Client>(
      draft.sellerId ? `/sellers/${encodeURIComponent(draft.sellerId)}` : null,
    ),
    [error, setError] = useState('');
  const total = purchaseEntriesTotal(draft.rows);
  const paymentDraft = draft.payment ?? { mode: '' as const, cash: '', day: draft.date };
  async function submit() {
    if (submissionLock.current) return;
    submissionLock.current = true;
    setError('');
    try {
      if (!draft.sellerId || !draft.rows.length || !client.data)
        throw new Error('Choisissez un contact et ajoutez au moins une carte.');
      const occurredAt = shopDateTimestamp(draft.date);
      if (!Number.isFinite(occurredAt)) throw new Error('La date du rachat est invalide.');
      const payload = draft.submittedPayload ?? {
        operationId: draft.id,
        sellerId: draft.sellerId,
        occurredAt,
        reference: draft.reference.trim() || `R-${Date.now()}`,
        buyerNote: draft.buyerNote,
        sellerNote: draft.sellerNote,
        payment: purchasePaymentPayload(paymentDraft, total),
        items: draft.rows.map((row) => ({
          ...purchaseEntryPayload(row),
          operationId: crypto.randomUUID(),
        })),
      };
      update({ submittedPayload: payload });
      const result = await operation.submit('/purchases', payload);
      if (result) {
        setUploading(true);
        for (const [index, row] of draft.rows.entries()) {
          if (!row.localPhoto) continue;
          const photo = row.localPhoto;
          if (!/^data:image\/(jpeg|png|webp);base64,/.test(photo.dataUrl))
            throw new Error('Photo du brouillon illisible. Le rachat est conservé.');
          const blob = await (await fetch(photo.dataUrl)).blob();
          const body = new FormData();
          body.append('purchaseId', result.purchaseId);
          body.append('itemId', result.itemIds[index]);
          body.append('operationId', photo.operationId);
          body.append('file', blob, photo.filename);
          await request('/attachments', { method: 'POST', body });
        }
        operation.release();
        remove(draft.id);
        navigate(`/admin/purchases/${encodeURIComponent(result.purchaseId)}?created=1`, {
          replace: true,
        });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Vérifiez les informations du rachat.');
    } finally {
      submissionLock.current = false;
      setUploading(false);
    }
  }
  return (
    <section className="detail-panel form-stack">
      {uploading && <p role="status">Rachat enregistré · envoi des photos…</p>}
      <LoadState loading={client.loading} error={client.error} retry={client.reload} />
      <h2>{client.data?.name ?? 'Contact à choisir'}</h2>
      <p>
        {formatDate(shopDateTimestamp(draft.date))} · {draft.rows.length} carte(s)
      </p>
      <div className="record-list">
        {draft.rows.map((row) => (
          <div className="record-row" key={row.key}>
            <span>
              <strong>{row.name}</strong>
              <small>
                {row.series} · {row.identifier}
              </small>
            </span>
            <span className="text-right">
              <strong>
                {purchaseEntryValue(row)
                  ? formatMoney(purchaseEntryValue(row)!.purchaseCents)
                  : 'Prix à corriger'}
              </strong>
              <small>
                {row.discountPercent} % de{' '}
                {purchaseEntryValue(row) ? formatMoney(purchaseEntryValue(row)!.marketCents) : '—'}
              </small>
            </span>
          </div>
        ))}
      </div>
      <p className="line-total">
        À verser au client :{' '}
        <strong>{total === null ? 'Prix à corriger' : formatMoney(total)}</strong>
      </p>
      <PurchasePaymentFields
        value={paymentDraft}
        onChange={(payment) => update({ payment })}
        total={total}
        disabled={uploading || operation.busy || operation.frozen || !!draft.submittedPayload}
      />
      <fieldset disabled={operation.frozen || !!draft.submittedPayload} className="form-stack">
        <label>
          Note acheteur
          <Input
            maxLength={2000}
            value={draft.buyerNote}
            onChange={(event) => update({ buyerNote: event.target.value })}
          />
        </label>
        <label>
          Note vendeur
          <Input
            maxLength={2000}
            value={draft.sellerNote}
            onChange={(event) => update({ sellerNote: event.target.value })}
          />
        </label>
      </fieldset>
      <LoadState error={error} />
      <OperationFeedback
        state={operation.state}
        error={operation.error}
        release={() => {
          operation.release();
          update({ submittedPayload: undefined });
        }}
      />
      <p className="muted-note">
        Le dossier sera créé en attente. Vous pourrez vérifier le document, obtenir les signatures
        et valider le rachat depuis son détail.
      </p>
      <div className="step-actions">
        {!operation.frozen && !draft.submittedPayload && (
          <Button asChild variant="outline">
            <Link to="/admin/purchases/new/cards">Modifier les cartes</Link>
          </Button>
        )}
        <Button
          disabled={
            uploading || operation.busy || !draft.rows.length || total === null || !client.data
          }
          onClick={() => void submit()}
        >
          {operation.busy
            ? 'Création…'
            : operation.state === 'confirmed'
              ? 'Terminer l’envoi des photos'
              : operation.state === 'unknown'
                ? 'Reprendre la même création'
                : 'Créer le dossier de rachat'}
        </Button>
      </div>
    </section>
  );
}
