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

type Diagnostic = {
  resultCents: number;
  grossProfitCents: number;
  unpaidSalesCents: number;
  expensesCents: number;
  purchaseGapCents: number;
  excludedStockCents: number;
  exchangesCents: number;
  depositorOverpaidCents: number;
  otherCents: number;
  unpaidSaleCount: number;
  unknownStockCostCount: number;
  excludedStockUnits: number;
  unpricedStockUnits: number;
  giftCount: number;
  excludedItems: { itemId: string; name: string; quantity: number; costCents: number }[];
  purchaseGaps: {
    purchaseId: string;
    reference: string;
    day: string;
    paidCents: number;
    itemsCents: number;
    unknownCostCount: number;
  }[];
};
type Data = { summary: CapitalSummary; days: DashboardCashDay[]; capitalDiagnostic?: Diagnostic };
const signedMoney = (cents: number) => `${cents > 0 ? '+' : ''}${formatMoney(cents)}`;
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
            {o.resultCents !== null && !!data.capitalDiagnostic?.excludedStockCents && (
              <p>
                Hors articles exclus de la valorisation :{' '}
                <strong>
                  {signedMoney(o.resultCents - data.capitalDiagnostic.excludedStockCents)}
                </strong>
                .
              </p>
            )}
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
        {data.capitalDiagnostic && <CapitalDiagnostic d={data.capitalDiagnostic} />}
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

function CapitalDiagnostic({ d }: { d: Diagnostic }) {
  const lines: { label: string; help: string; value: number; link?: [string, string] }[] = [
    {
      label: 'Résultat brut des ventes',
      help: 'Marges sur le stock vendu + commissions dépôt-vente − cadeaux et ventes sous le coût.',
      value: d.grossProfitCents,
    },
    {
      label: 'Ventes pas encore encaissées',
      help: `${d.unpaidSaleCount} vente(s) sorties du stock sans paiement enregistré.`,
      value: d.unpaidSalesCents,
      link: ['/admin/sales/history', 'Voir les ventes'],
    },
    {
      label: 'Rachats payés au-delà des articles saisis',
      help: 'Montant réglé en caisse supérieur au total des prix d’achat des articles du rachat.',
      value: d.purchaseGapCents,
    },
    {
      label: 'Stock exclu de la valorisation',
      help: `${d.excludedStockUnits} article(s) payés mais comptés à 0 € dans le stock.`,
      value: d.excludedStockCents,
    },
    {
      label: 'Échanges',
      help: 'Soulte reçue − soulte payée + coût des articles reçus − coût des articles donnés.',
      value: d.exchangesCents,
    },
    {
      label: 'Frais saisis',
      help: 'Frais payés enregistrés dans le bilan.',
      value: d.expensesCents,
    },
    {
      label: 'Trop versé aux déposants',
      help: 'Reversements supérieurs à ce qui leur était dû.',
      value: d.depositorOverpaidCents,
      link: ['/admin/consignments/payouts', 'Voir les reversements'],
    },
    {
      label: 'Écart non expliqué',
      help: 'Opérations datées dans le futur, articles de rachats annulés, coûts de vente incohérents…',
      value: d.otherCents,
    },
  ];
  return (
    <section className="dashboard-chart-panel">
      <h3>Diagnostic de l’écart</h3>
      <p className="dashboard-chart-note">
        Décomposition de « Stock + trésorerie − capital ». Le capital s’annule : seul ce que la
        boutique a gagné, perdu ou pas encore encaissé reste.
      </p>
      <dl className="dashboard-financial-rows">
        {lines
          .filter((line) => line.value !== 0 || line.label === 'Résultat brut des ventes')
          .map((line) => (
            <div key={line.label}>
              <dt>
                {line.label}
                <small>
                  {line.help}
                  {line.link && (
                    <>
                      {' '}
                      <Link to={line.link[0]}>{line.link[1]}</Link>
                    </>
                  )}
                </small>
              </dt>
              <dd className={line.value < 0 ? 'dashboard-value-negative' : ''}>
                {signedMoney(line.value)}
              </dd>
            </div>
          ))}
        <div className="dashboard-financial-total">
          <dt>Total = Stock + trésorerie − capital</dt>
          <dd className={d.resultCents < 0 ? 'dashboard-value-negative' : ''}>
            {signedMoney(d.resultCents)}
          </dd>
        </div>
      </dl>
      {(d.unknownStockCostCount > 0 || d.unpricedStockUnits > 0 || d.giftCount > 0) && (
        <ul className="dashboard-chart-note">
          {d.unknownStockCostCount > 0 && (
            <li>
              {d.unknownStockCostCount} article(s) en stock sans coût d’achat : comptés 0 € dans le
              stock.
            </li>
          )}
          {d.unpricedStockUnits > 0 && (
            <li>
              {d.unpricedStockUnits} article(s) en stock sans prix de vente.{' '}
              <Link to="/admin/stock?price=missing">Voir les articles sans prix</Link>
            </li>
          )}
          {d.giftCount > 0 && <li>{d.giftCount} cadeau(x) déduit(s) du résultat brut.</li>}
        </ul>
      )}
      {d.excludedItems.length > 0 && (
        <details open>
          <summary>Articles exclus de la valorisation ({d.excludedStockUnits})</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Article</th>
                  <th>Coût d’achat</th>
                </tr>
              </thead>
              <tbody>
                {d.excludedItems.map((item) => (
                  <tr key={item.itemId}>
                    <td>
                      <Link to={`/admin/stock/${item.itemId}`}>{item.name}</Link>
                      {item.quantity > 1 && ` × ${item.quantity}`}
                    </td>
                    <td>{formatMoney(item.costCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="dashboard-chart-note">
            Payés par la boutique mais comptés 0 € dans le stock.{' '}
            <Link to="/admin/stock?valuation=excluded">Les voir dans le stock</Link>
          </p>
        </details>
      )}
      {d.purchaseGaps.length > 0 && (
        <details>
          <summary>Rachats à vérifier ({d.purchaseGaps.length})</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Rachat</th>
                  <th>Payé</th>
                  <th>Articles saisis</th>
                  <th>Écart</th>
                </tr>
              </thead>
              <tbody>
                {d.purchaseGaps.map((p) => (
                  <tr key={p.purchaseId}>
                    <td>
                      <Link to={`/admin/purchases/${p.purchaseId}`}>{p.reference}</Link> ·{' '}
                      {formatDate(new Date(`${p.day}T12:00:00Z`))}
                      {p.unknownCostCount > 0 && ` · ${p.unknownCostCount} sans coût`}
                    </td>
                    <td>{formatMoney(p.paidCents)}</td>
                    <td>{formatMoney(p.itemsCents)}</td>
                    <td>{signedMoney(p.paidCents - p.itemsCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
