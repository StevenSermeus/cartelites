import {
  purchasePaymentPayload,
  type PurchasePaymentDraft,
} from '../../../../../packages/domain/src/purchasePayment';
import { Input } from '../../components/ui/input';
import { formatMoney } from '../../shopFormat';

export function PurchasePaymentFields({
  value,
  onChange,
  total,
  disabled,
}: {
  value: PurchasePaymentDraft;
  onChange: (value: PurchasePaymentDraft) => void;
  total: number | null;
  disabled: boolean;
}) {
  let payment: ReturnType<typeof purchasePaymentPayload>;
  let error = '';
  try {
    payment = purchasePaymentPayload(value, total);
  } catch (reason) {
    if (value.mode) error = (reason as Error).message;
  }
  return (
    <fieldset disabled={disabled} className="form-stack">
      <legend>Paiement du rachat</legend>
      <p>Comment avez-vous payé le vendeur ?</p>
      <div className="step-actions">
        {(
          [
            ['cash', 'Espèces'],
            ['bank', 'Virement / banque'],
            ['mixed', 'Mixte'],
            ['later', 'À renseigner'],
          ] as const
        ).map(([mode, label]) => (
          <label key={mode}>
            <input
              type="radio"
              name="purchase-payment"
              checked={value.mode === mode}
              onChange={() => onChange({ ...value, mode })}
            />{' '}
            {label}
          </label>
        ))}
      </div>
      {value.mode && value.mode !== 'later' && (
        <>
          <label>
            Date du paiement
            <Input
              type="date"
              value={value.day}
              onChange={(e) => onChange({ ...value, day: e.target.value })}
            />
          </label>
          {value.mode === 'mixed' && (
            <label>
              Espèces payées (€)
              <Input
                inputMode="decimal"
                value={value.cash}
                onChange={(e) => onChange({ ...value, cash: e.target.value })}
              />
              <small>Le reste est calculé automatiquement en virement / banque.</small>
            </label>
          )}
          {payment && (
            <p role="status">
              Espèces : <strong>{formatMoney(payment.cashCents)}</strong> · Virement / banque :{' '}
              <strong>{formatMoney(payment.bankCents)}</strong>
            </p>
          )}
          <p>
            Le paiement sera enregistré avec le dossier et pris en compte dans Caisse après
            validation du rachat.
          </p>
        </>
      )}
      {value.mode === 'later' && (
        <p>Aucune sortie ne sera comptée tant que le paiement n’est pas renseigné dans Caisse.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
