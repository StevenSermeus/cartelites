import {
  type BreakdownDay,
  monthValue,
  shiftDay,
} from '../../../../../packages/domain/src/dailyBreakdown';
import { dashboardCash } from '../../../../../packages/domain/src/dashboardCash';
import DailyBreakdown from './DailyBreakdown';
import ValueChart from './ValueChart';
import './dashboard.css';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  estimatedStockCash,
  type StockAgeBucket,
} from '../../../../../packages/domain/src/stockCashPotential';
import { Button } from '../../components/ui/button';
import { realtime } from '../../realtime';
import { shopCurrency, shopTimezone } from '../../shopFormat';

type Summary = {
  cashInCents?: number;
  cashOutCents?: number;
  cashFlowCents?: number;
  stockValueCents?: number;
  stockUnits?: number;
  dueCents: number;
  vatCollectedCents?: number;
  unknownStockCostCount?: number;
  excludedStockUnits?: number;
  pendingCents?: number;
  unknownCents?: number;
  impliedCapitalCents?: number;
};
type Day = BreakdownDay & { cashIn?: number; cashOut?: number };
type Data = { summary: Summary; days: Day[]; stockAging?: StockAgeBucket[] };
type CashEntry = {
  _id: string;
  kind: 'opening' | 'contribution' | 'withdrawal' | 'expense';
  amountCents: number;
  day: string;
  note: string;
  cancelledAt?: number;
};
type Settings = {
  reserveCents: number;
  commitmentsCents: number;
  discountPercent: number;
  feesPercent: number;
  revision: number;
};
type Finance = { entries: CashEntry[]; settings: Settings | null };
type Row = { key: string; label: string; spent: number; recovered: number };
type Field = 'spent' | 'recovered';
type Tone = 'sales' | 'purchase' | 'margin';
const toneClasses = {
  sales: {
    dot: 'dashboard-dot-sales',
    line: 'dashboard-line-sales',
    point: 'dashboard-point-sales',
  },
  purchase: {
    dot: 'dashboard-dot-purchase',
    line: 'dashboard-line-purchases',
    point: 'dashboard-point-purchase',
  },
  margin: {
    dot: 'dashboard-dot-gain',
    line: 'dashboard-line-margin',
    point: 'dashboard-point-margin',
  },
};
const euro = (cents: number) =>
  new Intl.NumberFormat('fr-BE', {
    style: 'currency',
    currency: shopCurrency,
    maximumFractionDigits: 0,
  }).format(cents / 100);
const dayKey = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: shopTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
const defaults: Settings = {
  reserveCents: 0,
  commitmentsCents: 0,
  discountPercent: 0,
  feesPercent: 0,
  revision: 0,
};
export default function DashboardInsights() {
  const [data, setData] = useState<Data | null>(null);
  const [finance, setFinance] = useState<Finance | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<'day' | 'month'>('month');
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
  const today = dayKey(new Date());
  const settings = finance?.settings ?? defaults;
  const s = data?.summary;
  const { expenses, expenseTotal, capital, monthlyCash, hasCapital } = dashboardCash(
    finance?.entries ?? [],
    data?.days ?? [],
    today,
  );
  const futureCash = (data?.days ?? [])
    .filter((d) => d.key > today)
    .reduce((n, d) => n + (d.cashIn ?? 0) - (d.cashOut ?? 0), 0);
  const available =
    s?.cashFlowCents === undefined
      ? null
      : capital +
        s.cashFlowCents -
        futureCash -
        expenseTotal -
        s.dueCents -
        (s.vatCollectedCents ?? 0) -
        settings.reserveCents -
        settings.commitmentsCents;
  const aging = data?.stockAging;
  const potential = aging?.reduce(
    (n, b) => n + estimatedStockCash(b.askingCents, settings.discountPercent, settings.feesPercent),
    0,
  );
  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const [year, month, day] = today.split('-').map(Number);
    return Array.from({ length: period === 'day' ? 30 : 12 }, (_, i) => {
      const date =
        period === 'day'
          ? new Date(Date.UTC(year, month - 1, day - 29 + i, 12))
          : new Date(Date.UTC(year, month - 12 + i, 1, 12));
      const key = dayKey(date).slice(0, period === 'day' ? 10 : 7);
      let recovered = data.summary.cashInCents ?? 0,
        spent = (data.summary.cashOutCents ?? 0) + expenseTotal;
      for (const d of data.days)
        if (d.key > today || d.key.slice(0, key.length) > key) {
          recovered -= d.cashIn ?? 0;
          spent -= d.cashOut ?? 0;
        }
      for (const e of expenses) if (e.day.slice(0, key.length) > key) spent -= e.amountCents;
      return {
        key,
        label: date.toLocaleDateString('fr-BE', {
          timeZone: shopTimezone,
          month: 'short',
          ...(period === 'day' ? { day: 'numeric' } : { year: '2-digit' }),
        }),
        recovered,
        spent,
      };
    });
  }, [data, expenses, expenseTotal, period, today]);
  if (!data || !finance)
    return (
      <section className="dashboard-workspace" role={error ? 'alert' : 'status'}>
        <p>{error || 'Chargement du bilan…'}</p>
        {error && <Button onClick={() => setRetry((n) => n + 1)}>Réessayer</Button>}
      </section>
    );
  const month = today.slice(0, 7);
  const previousMonth = shiftDay(`${month}-01`, -1).slice(0, 7);
  const monthly = (prefix: string) =>
    data.days
      .filter((d) => d.key.startsWith(prefix) && d.key <= today)
      .reduce(
        (n, d) => ({
          sales: n.sales + (d.revenue ?? 0),
          profit: n.profit + (d.gains ?? 0) - (d.losses ?? 0),
          units: n.units + (d.soldUnits ?? 0),
        }),
        { sales: 0, profit: 0, units: 0 },
      );
  const current = monthly(month),
    previous = monthly(previousMonth);
  const stockNow = { stockValueCents: s?.stockValueCents ?? 0, stockUnits: s?.stockUnits ?? 0 };
  const value = monthValue(data.days, expenses, stockNow, month, today),
    previousValue = monthValue(data.days, expenses, stockNow, previousMonth, today);
  const signed = (cents: number) => `${cents > 0 ? '+' : ''}${euro(cents)}`;
  const unpriced = aging?.reduce((n, b) => n + b.unpricedUnits, 0) ?? 0;
  const unpaid = (s?.pendingCents ?? 0) + (s?.unknownCents ?? 0);
  const alerts: [string, string][] = [
    ...(unpriced
      ? [[`${unpriced} article(s) sans prix`, '/admin/stock?price=missing'] as [string, string]]
      : []),
    ...(s?.excludedStockUnits
      ? [
          [`${s.excludedStockUnits} en collection`, '/admin/stock?valuation=excluded'] as [
            string,
            string,
          ],
        ]
      : []),
    ...(s?.unknownStockCostCount
      ? [[`${s.unknownStockCostCount} sans coût d’achat`, '/admin/stock'] as [string, string]]
      : []),
    ...(unpaid
      ? [[`${euro(unpaid)} à encaisser`, '/admin/sales/history'] as [string, string]]
      : []),
  ];
  return (
    <div className="dashboard-page dashboard-workspace">
      {error && (
        <div role="alert" className="dashboard-notice">
          {error}
          <Button onClick={() => setRetry((n) => n + 1)}>Réessayer</Button>
        </div>
      )}
      <dl className="dashboard-stat-strip">
        <Kpi
          label="Cash pour acheter"
          value={hasCapital && available !== null ? euro(available) : '—'}
          negative={available !== null && available < 0}
          sub={hasCapital ? undefined : <Link to="/admin/settings/finance">Saisir le capital</Link>}
          hint="Capital + flux − frais, reversements dus, TVA, réserve et engagements"
        />
        <Kpi
          label="Valeur créée ce mois"
          value={signed(value.createdCents)}
          negative={value.createdCents < 0}
          sub={`cash ${signed(monthlyCash)} · stock ${signed(value.stockDeltaCents)} · ${trend(value.createdCents, previousValue.createdCents)}`}
          hint="Cash généré + variation de la valeur du stock au coût. Un rachat payé ne change rien ; les marges l’augmentent."
        />
        <Kpi
          label="Stock au coût"
          value={s?.stockValueCents === undefined ? '—' : euro(s.stockValueCents)}
          sub={`${signed(value.stockDeltaCents)} ce mois · ${s?.stockUnits ?? 0} articles`}
          hint="Coût d’achat du stock restant, hors dépôt-vente et collection"
        />
        <Kpi
          label="Revente estimée"
          value={potential === undefined ? '—' : euro(potential)}
          sub={`−${settings.discountPercent} % décote · −${settings.feesPercent} % frais`}
          hint="Prix de vente du stock après décote et frais"
        />
      </dl>
      <dl className="dashboard-stat-strip">
        <Kpi
          label="Ventes ce mois"
          value={euro(current.sales)}
          sub={`${current.units} articles · ${trend(current.sales, previous.sales)}`}
          hint="Toutes les ventes du mois, payées ou non"
        />
        <Kpi
          label="Bénéfice ce mois"
          value={euro(current.profit)}
          negative={current.profit < 0}
          sub={trend(current.profit, previous.profit)}
          hint="Marges + commissions − cadeaux, hors TVA"
        />
        <Kpi label="À reverser" value={euro(s?.dueCents ?? 0)} hint="Montant dû aux déposants" />
        <Kpi
          label="TVA collectée"
          value={euro(s?.vatCollectedCents ?? 0)}
          hint="TVA sur les ventes fournisseur"
        />
      </dl>
      {alerts.length > 0 && (
        <div className="dashboard-alerts">
          {alerts.map(([label, to]) => (
            <Link key={label} to={to}>
              {label}
            </Link>
          ))}
        </div>
      )}
      {s?.cashFlowCents !== undefined && (
        <ValueChart
          days={data.days}
          entries={finance.entries}
          stockValueCents={s.stockValueCents ?? 0}
          stockUnits={s.stockUnits ?? 0}
          cashFlowCents={s.cashFlowCents}
          impliedCapitalCents={s.impliedCapitalCents ?? null}
          today={today}
        />
      )}
      <DailyBreakdown
        days={data.days}
        stockValueCents={s?.stockValueCents}
        stockUnits={s?.stockUnits}
        today={today}
      />
      <div className="dashboard-activity">
        <header className="dashboard-section-heading">
          <h2>Entrées et sorties de cash</h2>
          <fieldset className="dashboard-segmented" aria-label="Période du graphique">
            {(['day', 'month'] as const).map((p) => (
              <Button
                key={p}
                variant="ghost"
                size="sm"
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
              >
                {p === 'day' ? '30 jours' : '12 mois'}
              </Button>
            ))}
          </fieldset>
        </header>
        <ActivityChart
          rows={rows}
          title="Cumul"
          first="recovered"
          second="spent"
          labels={['Encaissé', 'Décaissé']}
          note="Par date de paiement"
        />
        <StockPotentialChart buckets={aging} settings={settings} />
      </div>
    </div>
  );
}
const trend = (now: number, before: number) =>
  before === 0
    ? 'mois dernier : —'
    : `${now >= before ? '+' : ''}${Math.round(((now - before) / Math.abs(before)) * 100)} % vs mois dernier`;
function Kpi({
  label,
  value,
  sub,
  hint,
  negative,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  hint: string;
  negative?: boolean;
}) {
  return (
    <div title={hint}>
      <dt>{label}</dt>
      <dd className={negative ? 'dashboard-value-negative' : ''}>{value}</dd>
      {sub && <p>{sub}</p>}
    </div>
  );
}
function StockPotentialChart({
  buckets,
  settings,
}: {
  buckets?: StockAgeBucket[];
  settings: Settings;
}) {
  const max = Math.max(
    1,
    ...(buckets ?? []).flatMap((b) => [
      b.costCents,
      estimatedStockCash(b.askingCents, settings.discountPercent, settings.feesPercent),
    ]),
  );
  return (
    <section className="dashboard-chart-panel">
      <h3>Stock par ancienneté</h3>
      {!buckets ? (
        <p role="status">Ancienneté du stock indisponible.</p>
      ) : !buckets.some((b) => b.units) ? (
        <p>Aucun stock en propre à valoriser.</p>
      ) : (
        <>
          <div className="dashboard-legend">
            <span>
              <i className="dashboard-dot dashboard-dot-purchase" />
              Coût d’achat
            </span>
            <span>
              <i className="dashboard-dot dashboard-dot-sales" />
              Cash potentiel estimé
            </span>
          </div>
          <div className="dashboard-aging">
            {buckets.map((b) => {
              const estimate = estimatedStockCash(
                b.askingCents,
                settings.discountPercent,
                settings.feesPercent,
              );
              return (
                <div key={b.label}>
                  <strong>{b.label}</strong>
                  <div className="dashboard-age-bar">
                    <span
                      style={{
                        width: `${(b.costCents / max) * 100}%`,
                        background: 'var(--dashboard-purchases)',
                      }}
                    />
                    <small>
                      Coût : {euro(b.costCents)}
                      {b.unknownCostUnits ? ' (partiel)' : ''}
                    </small>
                  </div>
                  <div className="dashboard-age-bar">
                    <span
                      style={{
                        width: `${(estimate / max) * 100}%`,
                        background: 'var(--dashboard-sales)',
                      }}
                    />
                    <small>
                      Potentiel : {euro(estimate)}
                      {b.unpricedUnits ? ' (partiel)' : ''}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function ActivityChart({
  rows,
  title,
  first,
  second,
  labels,
  tones = ['sales', 'purchase'],
  note = 'Par date d’opération',
  extra,
}: {
  rows: Row[];
  title: string;
  first: Field;
  second?: Field;
  labels: string[];
  tones?: [Tone, Tone?];
  note?: string;
  extra?: { label: string; value: (row: Row) => string };
}) {
  const firstTone = toneClasses[tones[0]];
  const secondTone = toneClasses[tones[1] ?? 'purchase'];
  const hasValues = rows.some((row) => row[first] || (second && row[second]));
  const chartRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(900);
  useEffect(() => {
    if (!hasValues || !chartRef.current) return;
    const observer = new ResizeObserver((entries) =>
      setChartWidth(Math.max(240, entries[0].contentRect.width)),
    );
    observer.observe(chartRef.current);
    return () => observer.disconnect();
  }, [hasValues]);
  const values = rows.flatMap((row) => (second ? [row[first], row[second]] : [row[first]]));
  const low = Math.min(0, ...values);
  const high = values.some((value) => value !== 0) ? Math.max(0, ...values) : 100;
  const span = high - low || 1;
  const width = chartWidth;
  const height = 250;
  const left = 64;
  const right = 30;
  const top = 14;
  const bottom = 38;
  const x = (i: number) =>
    left + (rows.length <= 1 ? 0 : (i * (width - left - right)) / (rows.length - 1));
  const y = (v: number) => top + ((high - v) / span) * (height - top - bottom);
  const ticks = Array.from({ length: 5 }, (_, i) => low + (span * i) / 4);
  const line = (field: Field) =>
    rows.map((row, i) => `${i ? 'L' : 'M'}${x(i)},${y(row[field])}`).join(' ');
  const labelStep = Math.ceil((rows.length - 1) / (width < 500 ? 3 : 6));
  return (
    <section className="dashboard-chart-panel">
      <div className="dashboard-panel-heading">
        <h3>{title}</h3>
        <div className="dashboard-legend">
          {labels.map((label, i) => (
            <span key={label}>
              <i className={`dashboard-dot ${i ? secondTone.dot : firstTone.dot}`} />
              {label}
            </span>
          ))}
        </div>
      </div>
      {!hasValues ? (
        <div className="dashboard-empty">
          <strong>Aucune activité sur cette période</strong>
          <p>Les opérations enregistrées apparaîtront ici.</p>
        </div>
      ) : (
        <>
          <p className="dashboard-chart-note">
            {note} · montants en {shopCurrency}
          </p>
          <div className="dashboard-svg-wrap" ref={chartRef}>
            <svg
              className="dashboard-chart"
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${title}, montants en ${shopCurrency}`}
            >
              {ticks.map((tick) => (
                <g key={tick}>
                  <line
                    className={Math.abs(tick) < 0.001 ? 'dashboard-zero' : 'dashboard-gridline'}
                    x1={left}
                    x2={width - right}
                    y1={y(tick)}
                    y2={y(tick)}
                  />
                  <text
                    className="dashboard-axis-label"
                    x={left - 8}
                    y={y(tick) + 4}
                    textAnchor="end"
                  >
                    {new Intl.NumberFormat('fr-BE', {
                      style: 'currency',
                      currency: shopCurrency,
                      maximumFractionDigits: 0,
                    }).format(tick / 100)}
                  </text>
                </g>
              ))}
              <line className="dashboard-zero" x1={left} x2={width - right} y1={y(0)} y2={y(0)} />
              {rows.map((row, i) => (
                <g key={row.key}>
                  <title>
                    {row.label}: {labels[0]} {euro(row[first])}
                    {second ? `, ${labels[1]} ${euro(row[second])}` : ''}
                  </title>
                  <circle className={firstTone.point} cx={x(i)} cy={y(row[first])} r="3.5" />
                  {second && (
                    <circle className={secondTone.point} cx={x(i)} cy={y(row[second])} r="3.5" />
                  )}
                  {((i % labelStep === 0 && i < rows.length - labelStep / 2) ||
                    i === rows.length - 1) && (
                    <text
                      className="dashboard-axis-label"
                      x={x(i)}
                      y={height - 9}
                      textAnchor="middle"
                    >
                      {row.label}
                    </text>
                  )}
                </g>
              ))}
              <path className={`dashboard-line ${firstTone.line}`} d={line(first)} />
              {second && <path className={`dashboard-line ${secondTone.line}`} d={line(second)} />}
            </svg>
          </div>
          <details>
            <summary>Voir les montants détaillés</summary>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Période</th>
                    {labels.map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                    {extra && <th>{extra.label}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td>{euro(row[first])}</td>
                      {second && <td>{euro(row[second])}</td>}
                      {extra && <td>{extra.value(row)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
