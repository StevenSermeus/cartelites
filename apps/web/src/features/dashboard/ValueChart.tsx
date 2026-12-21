import { useMemo, useState } from 'react';
import {
  type BreakdownDay,
  type CapitalEntry,
  dayRange,
  valueTimeline,
} from '../../../../../packages/domain/src/dailyBreakdown';
import { Button } from '../../components/ui/button';
import { formatMoney } from '../../shopFormat';
import { DayChart } from './DailyBreakdown';

const ranges = [
  [30, '30 jours'],
  [90, '90 jours'],
  [365, '12 mois'],
] as const;
const signed = (cents: number) => `${cents > 0 ? '+' : ''}${formatMoney(cents)}`;

export default function ValueChart({
  days,
  entries,
  stockValueCents,
  stockUnits,
  cashFlowCents,
  impliedCapitalCents,
  today,
}: {
  days: (BreakdownDay & { cashIn?: number; cashOut?: number })[];
  entries: CapitalEntry[];
  stockValueCents: number;
  stockUnits: number;
  cashFlowCents: number;
  impliedCapitalCents: number | null;
  today: string;
}) {
  const [range, setRange] = useState<number>(90);
  const rows = useMemo(
    () =>
      valueTimeline(
        days,
        entries,
        { stockValueCents, stockUnits, cashFlowCents },
        impliedCapitalCents,
        dayRange(today, range),
      ),
    [days, entries, stockValueCents, stockUnits, cashFlowCents, impliedCapitalCents, today, range],
  );
  const first = rows[0],
    last = rows[rows.length - 1];
  const created = last.createdCents - first.createdCents;
  return (
    <div className="dashboard-activity">
      <header className="dashboard-section-heading">
        <h2>Valeur de la boutique</h2>
        <fieldset className="dashboard-segmented" aria-label="Période de la valeur">
          {ranges.map(([r, label]) => (
            <Button
              key={r}
              variant="ghost"
              size="sm"
              aria-pressed={range === r}
              onClick={() => setRange(r)}
            >
              {label}
            </Button>
          ))}
        </fieldset>
      </header>
      <dl className="dashboard-stat-strip">
        <div title="Variation de (cash + stock − capital) sur la période">
          <dt>Valeur créée sur la période</dt>
          <dd className={created < 0 ? 'dashboard-value-negative' : ''}>{signed(created)}</dd>
        </div>
        <div title="Cash estimé + stock au coût, aujourd’hui">
          <dt>Cash + stock</dt>
          <dd>{formatMoney(last.valueCents)}</dd>
          <p>
            cash {formatMoney(last.cashCents)} · stock {formatMoney(last.stockCents)}
          </p>
        </div>
        <div title="Capital initial + apports − retraits">
          <dt>Capital apporté</dt>
          <dd>{formatMoney(last.capitalCents)}</dd>
          <p>{signed(last.capitalCents - first.capitalCents)} sur la période</p>
        </div>
        <div title="Cash + stock − capital apporté">
          <dt>Valeur créée au total</dt>
          <dd className={last.createdCents < 0 ? 'dashboard-value-negative' : ''}>
            {signed(last.createdCents)}
          </dd>
        </div>
      </dl>
      <DayChart
        rows={rows}
        title="Cash + stock face au capital apporté"
        note="L’écart entre les deux courbes est la valeur créée"
        series={[
          { label: 'Cash + stock', kind: 'line', tone: 'gain', value: (r) => r.valueCents },
          {
            label: 'Capital apporté',
            kind: 'line',
            tone: 'purchase',
            value: (r) => r.capitalCents,
          },
        ]}
      />
    </div>
  );
}
