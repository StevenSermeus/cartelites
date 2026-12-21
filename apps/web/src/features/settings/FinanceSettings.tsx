import { useEffect, useRef, useState } from 'react';
import type { DashboardCashEntry } from '../../../../../packages/domain/src/dashboardCash';
import { Button } from '../../components/ui/button';
import '../dashboard/dashboard.css';
import { useAuth } from '../../providers/AuthProvider';
import { realtime } from '../../realtime';
import { formatMoney, shopCurrency, shopDateInput } from '../../shopFormat';

type CashEntry = DashboardCashEntry & { _id: string; note: string };
type Settings = {
  reserveCents: number;
  commitmentsCents: number;
  discountPercent: number;
  feesPercent: number;
  revision: number;
};
type Finance = { entries: CashEntry[]; settings: Settings | null };
const defaults: Settings = {
  reserveCents: 0,
  commitmentsCents: 0,
  discountPercent: 0,
  feesPercent: 0,
  revision: 0,
};
const euro = formatMoney;
const kindLabels = {
  opening: 'Capital initial',
  contribution: 'Apport de capital',
  withdrawal: 'Retrait de capital',
  expense: 'Frais payés',
};

export function FinanceSettings() {
  const { request } = useAuth();
  const [finance, setFinance] = useState<Finance | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const operation = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry intentionally reattaches failed subscriptions.
  useEffect(() => {
    setError('');
    return realtime.subscribe<Finance>('dashboardFinance:read', {}, setFinance, (e) =>
      setError(e.message),
    );
  }, [retry]);
  const today = shopDateInput();
  async function write(action: string, payload: unknown) {
    setBusy(true);
    setError('');
    try {
      await request(`/dashboard/finance/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement impossible.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!finance)
    return (
      <section className="dashboard-workspace" role={error ? 'alert' : 'status'}>
        <p>{error || 'Chargement…'}</p>
        {error && <Button onClick={() => setRetry((n) => n + 1)}>Réessayer</Button>}
      </section>
    );
  const settings = finance.settings ?? defaults;
  return (
    <div className="dashboard-workspace dashboard-finance-settings">
      {error && (
        <div role="alert" className="dashboard-notice">
          {error}
        </div>
      )}
      <h3>Capital et frais payés</h3>
      <form
        className="dashboard-finance-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            values = new FormData(form);
          operation.current ??= crypto.randomUUID();
          const ok = await write('add', {
            operationId: operation.current,
            kind: values.get('kind'),
            day: values.get('day'),
            amountCents: Math.round(Number(values.get('amount')) * 100),
            note: values.get('note'),
          });
          if (ok) {
            operation.current = null;
            form.reset();
          }
        }}
        onChange={() => {
          operation.current = null;
        }}
      >
        <label>
          Mouvement
          <select
            name="kind"
            defaultValue={
              finance.entries.some((e) => e.kind === 'opening' && e.cancelledAt === undefined)
                ? 'contribution'
                : 'opening'
            }
            disabled={busy}
          >
            {Object.entries(kindLabels).map(([key, label]) => (
              <option
                key={key}
                value={key}
                disabled={
                  key === 'opening' &&
                  finance.entries.some((e) => e.kind === 'opening' && e.cancelledAt === undefined)
                }
              >
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date
          <input name="day" type="date" required defaultValue={today} disabled={busy} />
        </label>
        <label>
          Montant ({shopCurrency})
          <input
            name="amount"
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            required
            disabled={busy}
          />
        </label>
        <label>
          Note
          <input name="note" maxLength={300} placeholder="Ex. apport personnel" disabled={busy} />
        </label>
        <Button type="submit" disabled={busy}>
          Enregistrer le mouvement
        </Button>
      </form>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Mouvement</th>
              <th>Montant</th>
              <th>Note</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {[...finance.entries]
              .sort((a, b) => b.day.localeCompare(a.day))
              .map((e) => (
                <tr key={e._id}>
                  <td>{e.day}</td>
                  <td>
                    {kindLabels[e.kind]}
                    {e.cancelledAt !== undefined ? ' · Annulé' : e.day > today ? ' · À venir' : ''}
                  </td>
                  <td>{euro(e.amountCents)}</td>
                  <td>{e.note}</td>
                  <td>
                    {e.cancelledAt === undefined && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void write('cancel', { id: e._id })}
                      >
                        Annuler
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <h3>Hypothèses du bilan</h3>
      <form
        key={settings.revision}
        className="dashboard-finance-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const v = new FormData(e.currentTarget);
          await write('save', {
            reserveCents: Math.round(Number(v.get('reserve')) * 100),
            commitmentsCents: Math.round(Number(v.get('commitments')) * 100),
            discountPercent: Number(v.get('discount')),
            feesPercent: Number(v.get('fees')),
            revision: settings.revision,
          });
        }}
      >
        <label>
          Réserve de sécurité ({shopCurrency})
          <input
            name="reserve"
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            defaultValue={settings.reserveCents / 100}
            required
          />
        </label>
        <label>
          Autres paiements à venir ({shopCurrency})
          <input
            name="commitments"
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            defaultValue={settings.commitmentsCents / 100}
            required
          />
        </label>
        <label>
          Décote sur les prix de vente (%)
          <input
            name="discount"
            type="number"
            min="0"
            max="100"
            step="0.1"
            defaultValue={settings.discountPercent}
            required
          />
        </label>
        <label>
          Frais de revente estimés (%)
          <input
            name="fees"
            type="number"
            min="0"
            max="100"
            step="0.1"
            defaultValue={settings.feesPercent}
            required
          />
        </label>
        <Button type="submit" disabled={busy}>
          Enregistrer les hypothèses
        </Button>
      </form>
    </div>
  );
}
