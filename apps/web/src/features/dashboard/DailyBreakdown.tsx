import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type BreakdownDay,
  type DailyRow,
  dailyBreakdown,
  dayRange,
  shiftDay,
} from '../../../../../packages/domain/src/dailyBreakdown';
import { Button } from '../../components/ui/button';
import { formatMoney, shopCurrency } from '../../shopFormat';

const ranges = [7, 30, 90] as const;
/** The dashboard read model only returns the latest year of day buckets. */
const historyDays = 365;
const compact = (cents: number) =>
  new Intl.NumberFormat('fr-BE', {
    style: 'currency',
    currency: shopCurrency,
    maximumFractionDigits: 0,
  }).format(cents / 100);
const signed = (cents: number) => (cents > 0 ? `+${formatMoney(cents)}` : formatMoney(cents));
const dayLabel = (key: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString('fr-BE', { timeZone: 'UTC', ...options });

type Series = {
  label: string;
  kind: 'bar' | 'line';
  tone: 'sales' | 'gain' | 'purchase';
  value: (row: DailyRow) => number;
};

export default function DailyBreakdown({
  days,
  stockValueCents,
  stockUnits,
  today,
}: {
  days: BreakdownDay[];
  stockValueCents?: number;
  stockUnits?: number;
  today: string;
}) {
  const [range, setRange] = useState<(typeof ranges)[number]>(30);
  const [selected, setSelected] = useState(today);
  const first = shiftDay(today, -historyDays);
  const current = useMemo(
    () => ({ stockValueCents: stockValueCents ?? 0, stockUnits: stockUnits ?? 0 }),
    [stockValueCents, stockUnits],
  );
  const rows = useMemo(
    () => dailyBreakdown(days, current, dayRange(today, range)),
    [days, current, today, range],
  );
  const day = useMemo(
    () => dailyBreakdown(days, current, [selected])[0],
    [days, current, selected],
  );
  const select = (key: string) => setSelected(key < first ? first : key > today ? today : key);
  const stockKnown = stockValueCents !== undefined;
  return (
    <div className="dashboard-activity">
      <header className="dashboard-section-heading">
        <div>
          <h2>Breakdown par jour</h2>
          <p>Valeur du stock, ventes et bénéfice jour par jour. Cliquez un jour pour son résumé.</p>
        </div>
        <fieldset className="dashboard-segmented" aria-label="Période du breakdown">
          {ranges.map((r) => (
            <Button
              key={r}
              variant="ghost"
              size="sm"
              aria-pressed={range === r}
              onClick={() => setRange(r)}
            >
              {r} jours
            </Button>
          ))}
        </fieldset>
      </header>
      <section className="dashboard-chart-panel dashboard-day-summary" aria-live="polite">
        <div className="dashboard-day-picker">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Jour précédent"
            disabled={selected <= first}
            onClick={() => select(shiftDay(selected, -1))}
          >
            <ChevronLeft />
          </Button>
          <input
            type="date"
            aria-label="Jour à résumer"
            value={selected}
            min={first}
            max={today}
            onChange={(e) => e.target.value && select(e.target.value)}
          />
          <Button
            variant="ghost"
            size="sm"
            aria-label="Jour suivant"
            disabled={selected >= today}
            onClick={() => select(shiftDay(selected, 1))}
          >
            <ChevronRight />
          </Button>
          {selected !== today && (
            <Button variant="link" size="sm" onClick={() => setSelected(today)}>
              Aujourd’hui
            </Button>
          )}
          <h3>
            {dayLabel(selected, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </h3>
        </div>
        <div className="dashboard-day-columns">
          <dl className="dashboard-financial-rows">
            <div className="dashboard-financial-total">
              <dt>Bénéfice brut du jour</dt>
              <dd className={day.profitCents < 0 ? 'dashboard-value-negative' : ''}>
                {signed(day.profitCents)}
              </dd>
            </div>
            <div>
              <dt>
                Ventes
                <small>
                  {day.soldUnits} article{day.soldUnits > 1 ? 's' : ''} vendu
                  {day.soldUnits > 1 ? 's' : ''} · dont encaissé {formatMoney(day.paidSalesCents)}
                </small>
              </dt>
              <dd>{formatMoney(day.revenueCents)}</dd>
            </div>
            <div>
              <dt>Coût d’achat des articles vendus</dt>
              <dd>{formatMoney(day.soldCostCents)}</dd>
            </div>
            <div>
              <dt>Commissions dépôt-vente</dt>
              <dd>{formatMoney(day.commissionCents)}</dd>
            </div>
            <div>
              <dt>
                Pertes
                <small>Ventes sous le coût et cadeaux</small>
              </dt>
              <dd>{day.lossCents ? `−${formatMoney(day.lossCents)}` : formatMoney(0)}</dd>
            </div>
          </dl>
          <dl className="dashboard-financial-rows">
            <div className="dashboard-financial-total">
              <dt>Valeur du stock en fin de journée</dt>
              <dd>{stockKnown ? formatMoney(day.stockEndCents) : 'Indisponible'}</dd>
            </div>
            <div>
              <dt>Valeur en début de journée</dt>
              <dd>{stockKnown ? formatMoney(day.stockStartCents) : 'Indisponible'}</dd>
            </div>
            <div>
              <dt>Variation du jour</dt>
              <dd className={day.stockDeltaCents < 0 ? 'dashboard-value-negative' : ''}>
                {signed(day.stockDeltaCents)}
              </dd>
            </div>
            <div>
              <dt>Achats du jour</dt>
              <dd>{formatMoney(day.purchaseCents)}</dd>
            </div>
            <div>
              <dt>Articles en stock</dt>
              <dd>
                {day.unitsStart} → {day.unitsEnd}
              </dd>
            </div>
          </dl>
        </div>
      </section>
      <DayChart
        rows={rows}
        selected={selected}
        onSelect={select}
        title="Valeur du stock par jour"
        note="Coût d’achat du stock en propre en fin de journée, hors dépôt-vente"
        series={[
          {
            label: 'Valeur du stock',
            kind: 'line',
            tone: 'purchase',
            value: (r) => r.stockEndCents,
          },
        ]}
      />
      <DayChart
        rows={rows}
        selected={selected}
        onSelect={select}
        title="Ventes et bénéfice par jour"
        note="Par date de vente, payée ou non · bénéfice hors TVA collectée, commissions incluses, cadeaux déduits"
        series={[
          { label: 'Ventes', kind: 'bar', tone: 'sales', value: (r) => r.revenueCents },
          { label: 'Bénéfice brut', kind: 'bar', tone: 'gain', value: (r) => r.profitCents },
        ]}
      />
    </div>
  );
}

function DayChart({
  rows,
  series,
  selected,
  onSelect,
  title,
  note,
}: {
  rows: DailyRow[];
  series: Series[];
  selected: string;
  onSelect: (key: string) => void;
  title: string;
  note: string;
}) {
  const values = rows.flatMap((row) => series.map((s) => s.value(row)));
  const empty = values.every((v) => v === 0);
  const chartRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    if (empty || !chartRef.current) return;
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(240, entries[0].contentRect.width)),
    );
    observer.observe(chartRef.current);
    return () => observer.disconnect();
  }, [empty]);
  const hasBars = series.some((s) => s.kind === 'bar');
  const low = hasBars ? Math.min(0, ...values) : Math.min(...values);
  const high = Math.max(hasBars ? 0 : low, ...values);
  const pad = hasBars ? 0 : (high - low) * 0.1 || Math.max(100, Math.abs(high) * 0.1);
  const min = low - pad;
  const max = high + pad || 100;
  const span = max - min || 1;
  const height = 240;
  const left = 64;
  const right = 12;
  const top = 12;
  const bottom = 34;
  const column = (width - left - right) / rows.length;
  const cx = (i: number) => left + column * (i + 0.5);
  const y = (v: number) => top + ((max - v) / span) * (height - top - bottom);
  const ticks = Array.from({ length: 5 }, (_, i) => min + (span * i) / 4);
  const bars = series.filter((s) => s.kind === 'bar');
  const barWidth = Math.max(1, Math.min(18, (column * 0.75) / Math.max(1, bars.length)));
  const labelStep = Math.max(1, Math.ceil(rows.length / (width < 500 ? 4 : 8)));
  return (
    <section className="dashboard-chart-panel">
      <div className="dashboard-panel-heading">
        <h3>{title}</h3>
        <div className="dashboard-legend">
          {series.map((s) => (
            <span key={s.label}>
              <i className={`dashboard-dot dashboard-dot-${s.tone}`} />
              {s.label}
            </span>
          ))}
        </div>
      </div>
      <p className="dashboard-chart-note">
        {note} · montants en {shopCurrency}
      </p>
      {empty ? (
        <div className="dashboard-empty">
          <strong>Aucune donnée sur cette période</strong>
        </div>
      ) : (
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
                  className="dashboard-gridline"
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
                  {compact(tick)}
                </text>
              </g>
            ))}
            {min < 0 && max > 0 && (
              <line className="dashboard-zero" x1={left} x2={width - right} y1={y(0)} y2={y(0)} />
            )}
            {rows.map((row, i) => (
              <g key={row.key}>
                {row.key === selected && (
                  <rect
                    className="dashboard-day-selected"
                    x={left + column * i}
                    y={top}
                    width={column}
                    height={height - top - bottom}
                  />
                )}
                {bars.map((s, b) => {
                  const v = s.value(row);
                  return (
                    <rect
                      key={s.label}
                      className={`dashboard-bar-${s.tone}`}
                      x={cx(i) - (barWidth * bars.length) / 2 + barWidth * b}
                      y={Math.min(y(v), y(0))}
                      width={barWidth}
                      height={Math.abs(y(v) - y(0))}
                    />
                  );
                })}
                {((rows.length - 1 - i) % labelStep === 0 || row.key === selected) && (
                  <text
                    className="dashboard-axis-label"
                    x={cx(i)}
                    y={height - 10}
                    textAnchor="middle"
                    fontWeight={row.key === selected ? 600 : undefined}
                  >
                    {dayLabel(row.key, { day: 'numeric', month: 'short' })}
                  </text>
                )}
              </g>
            ))}
            {series
              .filter((s) => s.kind === 'line')
              .map((s) => (
                <g key={s.label}>
                  <path
                    className={`dashboard-line dashboard-stroke-${s.tone}`}
                    d={rows.map((r, i) => `${i ? 'L' : 'M'}${cx(i)},${y(s.value(r))}`).join(' ')}
                  />
                  {rows.map((r, i) => (
                    <circle
                      key={r.key}
                      className={`dashboard-bar-${s.tone}`}
                      cx={cx(i)}
                      cy={y(s.value(r))}
                      r={r.key === selected ? 5 : rows.length > 45 ? 0 : 3}
                    />
                  ))}
                </g>
              ))}
            {rows.map((row, i) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: the date picker above is the accessible way to choose a day.
              <rect
                key={row.key}
                className="dashboard-day-hit"
                x={left + column * i}
                y={top}
                width={column}
                height={height - top}
                onClick={() => onSelect(row.key)}
              >
                <title>
                  {dayLabel(row.key, { weekday: 'short', day: 'numeric', month: 'short' })} :{' '}
                  {series.map((s) => `${s.label} ${formatMoney(s.value(row))}`).join(', ')}
                </title>
              </rect>
            ))}
          </svg>
        </div>
      )}
    </section>
  );
}
