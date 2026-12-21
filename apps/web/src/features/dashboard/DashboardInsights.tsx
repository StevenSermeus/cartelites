import { dashboardCash } from '../../../../../packages/domain/src/dashboardCash';
import type { BreakdownDay } from '../../../../../packages/domain/src/dailyBreakdown';
import DailyBreakdown from './DailyBreakdown';
import './dashboard.css';
import { Button } from '../../components/ui/button';
import { shopCurrency, shopTimezone } from '../../shopFormat';
import { realtime } from '../../realtime';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  estimatedStockCash,
  type StockAgeBucket,
} from '../../../../../packages/domain/src/stockCashPotential';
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
  impliedCapitalCents?: number;
  impliedCapitalDay?: string | null;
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
const kindLabels = {
  opening: 'Capital initial',
  contribution: 'Apport de capital',
  withdrawal: 'Retrait de capital',
  expense: 'Frais payés',
};
type Props = {
  request: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  onOpenConsignments: () => void;
};
export default function DashboardInsights({ request, onOpenConsignments }: Props) {
  const [data, setData] = useState<Data | null>(null);
  const [finance, setFinance] = useState<Finance | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<'day' | 'month'>('month');
  const [busy, setBusy] = useState(false);
  const operation = useRef<string | null>(null);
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
  const baseCapital = hasCapital ? capital : (s?.impliedCapitalCents ?? null);
  const netCash =
    s?.cashFlowCents === undefined || baseCapital === null
      ? null
      : baseCapital +
        s.cashFlowCents -
        futureCash -
        expenseTotal -
        s.dueCents -
        (s.vatCollectedCents ?? 0);
  const holdings =
    netCash === null || s?.stockValueCents === undefined ? null : netCash + s.stockValueCents;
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
  if (!data || !finance)
    return (
      <section className="dashboard-workspace" role={error ? 'alert' : 'status'}>
        <p>{error || 'Chargement du bilan…'}</p>
        {error && <Button onClick={() => setRetry((n) => n + 1)}>Réessayer</Button>}
      </section>
    );
  return (
    <div className="dashboard-page dashboard-workspace">
      {error && (
        <div role="alert" className="dashboard-notice">
          {error}
          <Button onClick={() => setRetry((n) => n + 1)}>Réessayer</Button>
        </div>
      )}
      <section aria-label="Santé financière de la boutique">
        <div className="dashboard-section-label">
          <span>Cash et potentiel du stock</span>
          <span>{today}</span>
        </div>
        <dl className="dashboard-stat-strip">
          <div>
            <dt>Cash disponible pour acheter</dt>
            <dd className={available !== null && available < 0 ? 'dashboard-value-negative' : ''}>
              {hasCapital && available !== null ? euro(available) : 'À configurer'}
            </dd>
            <p>Capital + flux enregistrés − frais, reversements, TVA, réserve et engagements.</p>
          </div>
          <div>
            <dt>Cash généré ce mois-ci</dt>
            <dd className={monthlyCash < 0 ? 'dashboard-value-negative' : ''}>
              {euro(monthlyCash)}
            </dd>
            <p>Encaissements − décaissements et frais saisis. Apports de capital exclus.</p>
          </div>
          <div>
            <dt>Argent immobilisé en stock</dt>
            <dd>{s?.stockValueCents === undefined ? 'Indisponible' : euro(s.stockValueCents)}</dd>
            <p>Coût d’achat du stock restant, hors dépôt-vente.</p>
          </div>
          <div>
            <dt>Cash restant à récupérer · estimé</dt>
            <dd>{potential === undefined ? 'Indisponible' : euro(potential)}</dd>
            <p>
              Prix de vente du stock − décote {settings.discountPercent} % − frais estimés{' '}
              {settings.feesPercent} %. Avant impôts.
            </p>
          </div>
        </dl>
      </section>
      <section className="dashboard-chart-panel" aria-label="Capital investi et valeur actuelle">
        <div className="dashboard-panel-heading">
          <h3>Capital investi et valeur actuelle</h3>
        </div>
        <dl className="dashboard-financial-rows">
          {hasCapital && (
            <div>
              <dt>
                Capital saisi
                <small>Capital initial + apports − retraits, à ce jour.</small>
              </dt>
              <dd>{euro(capital)}</dd>
            </div>
          )}
          <div>
            <dt>
              Capital déduit des achats et ventes{hasCapital ? '' : ' · utilisé ci-dessous'}
              <small>
                Montant minimum à apporter pour que le cash enregistré ne passe jamais sous zéro
                {s?.impliedCapitalDay
                  ? `, atteint le ${new Date(`${s.impliedCapitalDay}T12:00:00Z`).toLocaleDateString('fr-BE', { timeZone: 'UTC' })}`
                  : ''}
                . Frais saisis inclus.
              </small>
            </dt>
            <dd>
              {s?.impliedCapitalCents === undefined ? 'Indisponible' : euro(s.impliedCapitalCents)}
            </dd>
          </div>
          <div>
            <dt>
              Stock actuel au coût d’achat
              <small>
                Hors dépôt-vente.
                {potential !== undefined &&
                  ` Revente estimée : ${euro(potential)} après décote et frais.`}
              </small>
            </dt>
            <dd>{s?.stockValueCents === undefined ? 'Indisponible' : euro(s.stockValueCents)}</dd>
          </div>
          <div>
            <dt>
              Trésorerie nette
              <small>
                Capital {hasCapital ? 'saisi' : 'déduit'} + flux enregistrés − frais, reversements
                dus et TVA collectée. Réserve et engagements non déduits.
              </small>
            </dt>
            <dd className={netCash !== null && netCash < 0 ? 'dashboard-value-negative' : ''}>
              {netCash === null ? 'Indisponible' : euro(netCash)}
            </dd>
          </div>
          <div className="dashboard-financial-total">
            <dt>
              Stock + trésorerie − capital {hasCapital ? 'saisi' : 'déduit'}
              <small>
                {holdings === null || baseCapital === null
                  ? 'Valeur actuelle indisponible.'
                  : `Valeur actuelle ${euro(holdings)}${baseCapital > 0 ? ` · ${Math.round((holdings / baseCapital) * 100)} % du capital` : ''}.`}{' '}
                Stock compté au coût, pas au prix de revente.
              </small>
            </dt>
            <dd
              className={
                holdings !== null && baseCapital !== null && holdings < baseCapital
                  ? 'dashboard-value-negative'
                  : ''
              }
            >
              {holdings === null || baseCapital === null
                ? 'Indisponible'
                : `${holdings >= baseCapital ? '+' : ''}${euro(holdings - baseCapital)}`}
            </dd>
          </div>
        </dl>
      </section>
      {!!s?.unknownStockCostCount && (
        <p role="status">Coûts incomplets : {s.unknownStockCostCount} lot(s) sans coût connu.</p>
      )}
      {!!s?.excludedStockUnits && (
        <p role="status">{s.excludedStockUnits} article(s) exclus de la valorisation.</p>
      )}
      {!!aging?.some((b) => b.unpricedUnits) && (
        <p role="status">
          Estimation partielle : {aging.reduce((n, b) => n + b.unpricedUnits, 0)} article(s) sans
          prix de vente.
        </p>
      )}
      <DailyBreakdown
        days={data.days}
        stockValueCents={s?.stockValueCents}
        stockUnits={s?.stockUnits}
        today={today}
      />
      <div className="dashboard-activity">
        <header className="dashboard-section-heading">
          <div>
            <h2>Cash dépensé et cash récupéré</h2>
            <p>Flux cumulés de la boutique, hors apports et retraits de capital.</p>
          </div>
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
          title="L’argent récupéré couvre-t-il les sorties ?"
          first="recovered"
          second="spent"
          labels={['Encaissements cumulés', 'Décaissements cumulés']}
          note="Dates de paiement · achats, ventes, échanges, reversements et frais saisis inclus"
        />
        <StockPotentialChart buckets={aging} settings={settings} />
      </div>
      <details className="dashboard-finance-settings">
        <summary>Capital, frais et hypothèses</summary>
        <p>
          Le capital initial est celui disponible avant la première opération enregistrée. Ce n’est
          pas le solde bancaire actuel. Les apports ultérieurs sont ajoutés à leur date, sans
          augmenter le cash généré par l’activité. Les mouvements futurs restent exclus jusqu’à leur
          date.
        </p>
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
        <p>
          Les transferts entre banque et caisse ne sont pas des apports. Saisissez uniquement les
          frais réellement payés qui ne figurent pas déjà dans les achats ou reversements.
        </p>
        <div className="table-scroll">
          <table>
            <caption>Historique du capital et des frais</caption>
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
                      {e.cancelledAt !== undefined
                        ? ' · Annulé'
                        : e.day > today
                          ? ' · À venir'
                          : ''}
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
        <p>
          Les engagements sont hors reversements et TVA déjà déduits. La réserve et les engagements
          réduisent le budget d’achat, pas le cash généré. Estimation du stock basée sur les prix
          affichés, pas sur une cote actualisée automatiquement. Le coût d’achat déjà payé n’est pas
          déduit une seconde fois.
        </p>
        <Button variant="link" onClick={onOpenConsignments}>
          Voir les reversements
        </Button>
      </details>
      <p className="dashboard-chart-note">
        Ce bilan reflète les opérations enregistrées, pas un solde bancaire vérifié. Les frais non
        saisis et les impôts non calculés ne sont pas inclus. Le cash-flow n’est pas un bénéfice.
      </p>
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
      <h2>Cash potentiel du stock restant</h2>
      <p className="dashboard-chart-note">
        Par ancienneté d’acquisition · coût immobilisé et encaissement estimé à la revente.
      </p>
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
