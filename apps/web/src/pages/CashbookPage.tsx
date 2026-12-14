import { CashCountFields } from '../components/forms/CashCountFields';
import {
  cashCountFromInputs,
  cashCountInputs,
  cashCountTotal,
} from '../../../../packages/domain/src/cashCount';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  type CashbookDay,
  type CashbookPurchase,
  moneyInput,
  moneyDraft,
  cashbookTotals,
} from '../../../../packages/domain/src/cashbook';
import { useResource } from '../hooks/useResource';
import { useAuth } from '../providers/AuthProvider';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatMoney, shopDateInput, shopTimezone } from '../shopFormat';
import './cashbook.css';
export function CashbookPage() {
  const [day, setDay] = useState(shopDateInput);
  const resource = useResource<CashbookDay>(day ? `/cashbook?day=${day}` : null);
  return (
    <div className="cashbook">
      <PageHeading
        title="Caisse"
        description="Suivez les encaissements, les rachats payés et les espèces attendues."
      />
      <div className="cashbook-toolbar">
        <label>
          Journée
          <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <Button variant="outline" onClick={resource.reload}>
          Actualiser
        </Button>
      </div>
      <p className="cashbook-help">
        Dates de paiement · {shopTimezone}. Banque = virements enregistrés. Les ventes annulées sont
        exclues.
      </p>
      <LoadState loading={resource.loading} error={resource.error} retry={resource.reload} />
      {resource.data && (
        <CashbookContent
          key={`${day}:${resource.data.settings?.revision ?? 0}`}
          data={resource.data}
          reload={resource.reload}
        />
      )}
    </div>
  );
}
function CashbookContent({ data: d, reload }: { data: CashbookDay; reload: () => void }) {
  return (
    <>
      <div className="cashbook-metrics">
        <article>
          <span>Espèces attendues</span>
          <strong>{d.expectedCashCents === null ? '—' : formatMoney(d.expectedCashCents)}</strong>
          <small>
            {d.settings
              ? 'Fond de caisse + entrées − sorties'
              : 'Renseignez le fond de caisse ci-dessous.'}
          </small>
        </article>
        <article>
          <span>Flux net espèces</span>
          <strong>{formatMoney(d.cashNetCents)}</strong>
          <small>Ventes encaissées − rachats payés</small>
        </article>
        <article>
          <span>Flux net banque</span>
          <strong>{formatMoney(d.bankNetCents)}</strong>
          <small>Ventes encaissées − rachats payés</small>
        </article>
        <article>
          <span>Écart de caisse</span>
          <strong>{d.differenceCents === null ? '—' : formatMoney(d.differenceCents)}</strong>
          <small>Espèces comptées − espèces attendues</small>
        </article>
      </div>
      {(d.unknownSales > 0 || d.incompletePurchases > 0) && (
        <p role="status" className="cashbook-warning">
          Solde à vérifier : {d.unknownSales} vente(s) sans paiement renseigné et{' '}
          {d.incompletePurchases} rachat(s) à renseigner ou à revoir. Les paiements inconnus ne sont
          pas inclus.
        </p>
      )}
      <section className="cashbook-panel">
        <h2>Mouvements du jour</h2>
        <table>
          <thead>
            <tr>
              <th>Opérations</th>
              <th>Espèces</th>
              <th>Banque</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Ventes encaissées</th>
              <td>{formatMoney(d.salesCashCents)}</td>
              <td>{formatMoney(d.salesBankCents)}</td>
            </tr>
            <tr>
              <th>Rachats payés</th>
              <td>{formatMoney(d.purchasesCashCents)}</td>
              <td>{formatMoney(d.purchasesBankCents)}</td>
            </tr>
            <tr>
              <th>Compléments d’échange reçus</th>
              <td>{formatMoney(d.exchangesCashReceivedCents ?? 0)}</td>
              <td>{formatMoney(d.exchangesBankReceivedCents ?? 0)}</td>
            </tr>
            <tr>
              <th>Compléments d’échange versés</th>
              <td>{formatMoney(d.exchangesCashPaidCents ?? 0)}</td>
              <td>{formatMoney(d.exchangesBankPaidCents ?? 0)}</td>
            </tr>
            <tr>
              <th>Net</th>
              <td>{formatMoney(d.cashNetCents)}</td>
              <td>{formatMoney(d.bankNetCents)}</td>
            </tr>
          </tbody>
        </table>
        <p>
          {d.pendingSales} vente(s) du jour à encaisser, exclue(s) du solde.{' '}
          <Link to="/admin/sales/history">Voir les paiements des ventes</Link>
        </p>
      </section>
      <DayForm data={d} reload={reload} />
      <section className="cashbook-panel">
        <h2>Paiements des rachats</h2>
        <p>
          Rachats actifs de cette journée et paiements effectués ce jour. Pour régler un ancien
          rachat, ouvrez sa journée puis indiquez la date réelle du paiement.
        </p>
        {!d.purchases.length && <p>Aucun rachat pour cette journée.</p>}
        {d.purchases.map((p) => (
          <PurchasePayment
            key={`${p.id}:${JSON.stringify(p.payment)}`}
            purchase={p}
            reload={reload}
          />
        ))}
      </section>
    </>
  );
}
function DayForm({ data, reload }: { data: CashbookDay; reload: () => void }) {
  const { request } = useAuth(),
    s = data.settings;
  const [opening, setOpening] = useState(s ? moneyDraft(s.openingCents) : '');
  const [added, setAdded] = useState(moneyDraft(s?.addedCents ?? 0));
  const [removed, setRemoved] = useState(moneyDraft(s?.removedCents ?? 0));
  const [counted, setCounted] = useState(s?.countedCents == null ? '' : moneyDraft(s.countedCents));
  const [useCounts, setUseCounts] = useState(s?.cashCount != null);
  const [counts, setCounts] = useState(() => cashCountInputs(s?.cashCount));
  let countError = '',
    countTotal: number | null = null;
  try {
    countTotal = cashCountTotal(cashCountFromInputs(counts));
  } catch {
    countError = 'Indiquez des quantités entières positives ou nulles, sans montant excessif.';
  }
  let previewDifference: number | null = null;
  try {
    previewDifference = cashbookTotals(
      data.salesCashCents + (data.exchangesCashReceivedCents ?? 0),
      data.salesBankCents + (data.exchangesBankReceivedCents ?? 0),
      data.purchasesCashCents + (data.exchangesCashPaidCents ?? 0),
      data.purchasesBankCents + (data.exchangesBankPaidCents ?? 0),
      {
        openingCents: moneyInput(opening),
        addedCents: moneyInput(added),
        removedCents: moneyInput(removed),
        countedCents: useCounts ? countTotal : counted.trim() ? moneyInput(counted) : null,
        revision: 0,
      },
    ).differenceCents;
  } catch {}

  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      className="cashbook-panel"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          if (useCounts && countError) throw Error(countError);
          await request('/cashbook/day', {
            method: 'POST',
            body: JSON.stringify({
              day: data.day,
              openingCents: moneyInput(opening),
              addedCents: moneyInput(added),
              removedCents: moneyInput(removed),
              countedCents: useCounts ? countTotal : counted.trim() ? moneyInput(counted) : null,
              cashCount: useCounts ? cashCountFromInputs(counts) : null,
              revision: s?.revision ?? 0,
            }),
          });
          reload();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Enregistrement impossible.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Fond de caisse et comptage</h2>
      <p>
        Indiquez les espèces présentes au début de la journée. Les autres entrées et sorties sont
        des totaux du jour : apport, retrait bancaire, remboursement ou reversement à un déposant.
        Ne ressaisissez pas les ventes et rachats déjà comptés.
      </p>
      <p className="cashbook-help">
        Un apport personnel se saisit dans « Autres entrées » : il augmente les espèces attendues et
        ne constitue pas une vente.
      </p>
      <fieldset disabled={busy} className="cashbook-fields">
        <label>
          Espèces au début (€)
          <Input
            inputMode="decimal"
            required
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
          />
        </label>
        <label>
          Autres entrées d’espèces (€)
          <Input
            inputMode="decimal"
            required
            value={added}
            onChange={(e) => setAdded(e.target.value)}
          />
        </label>
        <label>
          Autres sorties d’espèces (€)
          <Input
            inputMode="decimal"
            required
            value={removed}
            onChange={(e) => setRemoved(e.target.value)}
          />
        </label>
        {!useCounts && (
          <label>
            Espèces comptées (€), facultatif
            <Input
              inputMode="decimal"
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
            />
          </label>
        )}
      </fieldset>
      <fieldset disabled={busy} className="cash-count-section">
        <legend>Comptage des espèces</legend>
        <label>
          <input
            type="checkbox"
            checked={useCounts}
            onChange={(e) => {
              if (!e.target.checked && countTotal !== null) setCounted(moneyDraft(countTotal));
              setUseCounts(e.target.checked);
            }}
          />{' '}
          Compter par billets et pièces
        </label>
        {useCounts && (
          <>
            <p>
              Indiquez le nombre de chaque coupure. Une case vide vaut zéro. Le détail sera
              sauvegardé avec la journée.
            </p>
            <CashCountFields values={counts} onChange={setCounts} />
            {countError ? (
              <p role="alert">{countError}</p>
            ) : (
              <p role="status">
                Total compté : <strong>{formatMoney(countTotal!)}</strong>
              </p>
            )}
          </>
        )}
        {previewDifference !== null && (
          <p role="status">
            Écart après enregistrement : <strong>{formatMoney(previewDifference)}</strong>
          </p>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy || (useCounts && !!countError)} type="submit">
        {busy ? 'Enregistrement…' : 'Enregistrer la caisse'}
      </Button>
    </form>
  );
}
function PurchasePayment({
  purchase: p,
  reload,
}: {
  purchase: CashbookPurchase;
  reload: () => void;
}) {
  const { request } = useAuth();
  const [day, setDay] = useState(p.payment?.day ?? p.day),
    [cash, setCash] = useState(p.payment ? moneyDraft(p.payment.cashCents) : '');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  let bank: number | null = null;
  try {
    const n = moneyInput(cash);
    if (p.totalCents !== null && n <= p.totalCents) bank = p.totalCents - n;
  } catch {}
  return (
    <form
      className="cashbook-purchase"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          if (bank === null)
            throw Error('Indiquez les espèces payées, entre zéro et le total du rachat.');
          await request('/cashbook/purchase', {
            method: 'POST',
            body: JSON.stringify({
              purchaseId: p.id,
              revision: p.payment?.revision ?? 0,
              expectedTotalCents: p.totalCents,
              day,
              cashCents: moneyInput(cash),
              bankCents: bank,
            }),
          });
          reload();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Enregistrement impossible.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>
        <Link to={`/admin/purchases/${p.id}`}>{p.reference || 'Rachat'}</Link> ·{' '}
        {p.totalCents === null ? 'Coût inconnu' : formatMoney(p.totalCents)}
      </h3>
      <p>
        {p.needsReview
          ? 'Montant du rachat modifié : paiement à revoir.'
          : p.payment
            ? `Paiement renseigné le ${p.payment.day}`
            : 'Paiement non renseigné — exclu des totaux.'}
      </p>
      <fieldset disabled={busy || p.totalCents === null} className="cashbook-fields">
        <label>
          Date du paiement
          <Input type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label>
          Espèces payées (€)
          <Input
            inputMode="decimal"
            required
            value={cash}
            onChange={(e) => setCash(e.target.value)}
          />
        </label>
        <p>
          Banque : <strong>{bank === null ? '—' : formatMoney(bank)}</strong>
        </p>
      </fieldset>
      <div className="cashbook-toolbar">
        <Button
          type="button"
          variant="outline"
          disabled={busy || p.totalCents === null}
          onClick={() => setCash(moneyDraft(p.totalCents!))}
        >
          Tout en espèces
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || p.totalCents === null}
          onClick={() => setCash('0')}
        >
          Tout en banque
        </Button>
        <Button type="submit" disabled={busy || bank === null}>
          {busy ? 'Enregistrement…' : 'Enregistrer le paiement'}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
