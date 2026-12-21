import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  type CapitalSummary,
  capitalOverview,
  type DashboardCashDay,
  type DashboardCashEntry,
} from '../../../../packages/domain/src/dashboardCash';
import { Button } from '../components/ui/button';
import { PageHeading } from '../components/workspace/PageHeading';
import '../features/dashboard/dashboard.css';
import { realtime } from '../realtime';
import { formatDate, formatMoney, shopDateInput } from '../shopFormat';

type Data = { summary: CapitalSummary; days: DashboardCashDay[] };
type Finance = { entries: DashboardCashEntry[] };
const money = (cents: number | null) => (cents === null ? 'Indisponible' : formatMoney(cents));

export function CapitalPage() {
  const [data, setData] = useState<Data | null>(null);
  const [finance, setFinance] = useState<Finance | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry intentionally reattaches failed subscriptions.
  useEffect(() => {
    setError('');
    const stop = realtime.subscribe<Data>('readModels:dashboardSummary', {}, setData, (e) =>
      setError(e.message),
    );
    const stopFinance = realtime.subscribe<Finance>('dashboardFinance:read', {}, setFinance, (e) =>
      setError(e.message),
    );
    return () => {
      stop();
      stopFinance();
    };
  }, [retry]);
  const heading = (
    <PageHeading
      title="Capital investi"
      description="L’argent mis dans la boutique face au stock et à la trésorerie."
    />
  );
  if (!data || !finance)
    return (
      <>
        {heading}
        <section className="dashboard-workspace" role={error ? 'alert' : 'status'}>
          <p>{error || 'Chargement…'}</p>
          {error && <Button onClick={() => setRetry((n) => n + 1)}>Réessayer</Button>}
        </section>
      </>
    );
  const o = capitalOverview(data.summary, data.days, finance.entries, shopDateInput());
  const entered = o.enteredCapitalCents !== null;
  const lowDay = o.impliedCapitalDay
    ? formatDate(new Date(`${o.impliedCapitalDay}T12:00:00Z`))
    : null;
  return (
    <>
      {heading}
      <div className="dashboard-page dashboard-workspace">
        <dl className="dashboard-stat-strip">
          <div>
            <dt>Capital de départ déduit</dt>
            <dd>{money(o.impliedCapitalCents)}</dd>
            <p>
              Minimum apporté pour que le cash enregistré ne passe jamais sous zéro
              {lowDay ? ` · point le plus bas le ${lowDay}` : ''}.
            </p>
          </div>
          <div>
            <dt>Stock actuel au coût d’achat</dt>
            <dd>{money(o.stockValueCents)}</dd>
            <p>Hors dépôt-vente.</p>
          </div>
          <div>
            <dt>Trésorerie nette</dt>
            <dd
              className={
                o.netCashCents !== null && o.netCashCents < 0 ? 'dashboard-value-negative' : ''
              }
            >
              {money(o.netCashCents)}
            </dd>
            <p>Capital + flux − frais, reversements dus et TVA collectée.</p>
          </div>
          <div>
            <dt>Stock + trésorerie − capital</dt>
            <dd
              className={
                o.resultCents !== null && o.resultCents < 0 ? 'dashboard-value-negative' : ''
              }
            >
              {o.resultCents === null
                ? 'Indisponible'
                : `${o.resultCents > 0 ? '+' : ''}${formatMoney(o.resultCents)}`}
            </dd>
            <p>
              Calculé avec le capital {entered ? 'saisi' : 'déduit'}
              {o.holdingsCents !== null && o.baseCapitalCents
                ? ` · valeur actuelle ${Math.round((o.holdingsCents / o.baseCapitalCents) * 100)} % du capital`
                : ''}
              .
            </p>
          </div>
        </dl>
        {entered && (
          <p role="status">
            Capital saisi : {formatMoney(o.enteredCapitalCents ?? 0)} (capital initial + apports −
            retraits). Il remplace le capital déduit dans le calcul.
          </p>
        )}
        <section className="dashboard-chart-panel">
          <h3>Comment c’est calculé</h3>
          <p className="dashboard-chart-note">
            Chaque jour, depuis la première opération, les encaissements (ventes payées, échanges
            reçus) sont ajoutés et les décaissements (rachats payés, factures fournisseur, échanges
            payés, reversements, frais saisis) sont retirés. Le solde le plus bas indique ce que
            vous avez dû apporter au minimum. Un apport supérieur au besoin, un retrait personnel ou
            une opération non enregistrée n’y apparaissent pas : saisissez votre capital réel dans
            le <Link to="/admin/dashboard">bilan de la boutique</Link> pour le remplacer. Le stock
            est compté au coût d’achat, pas au prix de revente.
          </p>
        </section>
      </div>
    </>
  );
}
