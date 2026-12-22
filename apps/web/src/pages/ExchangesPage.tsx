import { ReceiptSigning } from '../features/documents/ReceiptSigning';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  exchangeComplement,
  exchangeLinesPayload,
  exchangeDraftLine,
  emptyExchangeLine,
  exchangeTotals,
  updateExchangeDraftLine,
  type Exchange,
  type ExchangeDraftLine,
  type ExchangeLine,
} from '../../../../packages/domain/src/exchange';
import { moneyInput, moneyDraft } from '../../../../packages/domain/src/cashbook';
import { useAuth } from '../providers/AuthProvider';
import { useOperation } from '../hooks/useOperation';
import { useResource } from '../hooks/useResource';
import { useReadPage } from '../useReadPage';
import { ClientPicker } from '../features/contacts/ClientPicker';
import { ContactForm } from '../features/contacts/ContactForm';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { ReadPagination } from '../components/workspace/ReadPagination';
import { OperationFeedback } from '../components/forms/OperationFeedback';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import type { Item } from '../models';
import { formatMoney, formatDate } from '../shopFormat';
import './exchanges.css';
type Payload = {
  representative?: { name: string; capacity: string };
  sellerId: string;
  outgoing: ExchangeLine[];
  incoming: ExchangeLine[];
  direction: Exchange['direction'];
  cashCents: number;
  bankCents: number;
  occurredAt: number;
};
export function ExchangesPage() {
  const { request } = useAuth();
  const operation = useOperation<{ id: string }>('exchange:new');
  const initial = operation.current ? (JSON.parse(operation.current.body) as Payload) : undefined;
  const [params, setParams] = useSearchParams();
  const [sellerId, setSellerId] = useState(initial?.sellerId ?? '');
  const [representative, setRepresentative] = useState(
    initial?.representative ?? { name: '', capacity: '' },
  );
  const [companyClient, setCompanyClient] = useState(false);
  const [creating, setCreating] = useState(false),
    [search, setSearch] = useState('');
  const [outgoing, setOutgoing] = useState<ExchangeDraftLine[]>(
    initial?.outgoing.map(exchangeDraftLine) ?? [],
  );
  const [incoming, setIncoming] = useState<ExchangeDraftLine[]>(
    initial?.incoming.map(exchangeDraftLine) ?? [emptyExchangeLine()],
  );
  const [direction, setDirection] = useState<Exchange['direction']>(initial?.direction ?? 'none');
  const [cash, setCash] = useState(moneyDraft(initial?.cashCents ?? 0)),
    [bank, setBank] = useState(moneyDraft(initial?.bankCents ?? 0));
  const [paymentEdited, setPaymentEdited] = useState(!!initial);
  const [review, setReview] = useState<Payload | null>(null),
    [error, setError] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const history = useResource<{ items: Exchange[]; nextCursor: string | null }>(
    `/exchanges?size=20${cursors.length ? `&cursor=${encodeURIComponent(cursors.at(-1)!)}` : ''}`,
  );
  const detail = useResource<Exchange>(
    params.get('id') ? `/exchanges/${encodeURIComponent(params.get('id')!)}` : null,
  );
  const stock = useReadPage<Item>(
    request,
    '/stock',
    { search, status: 'available', size: '10' },
    !review && !operation.frozen,
  );
  const total = (rows: ExchangeDraftLine[]) => {
    try {
      return exchangeLinesPayload(rows).reduce((sum, row) => sum + row.valueCents, 0);
    } catch {
      return null;
    }
  };
  const givenValue = total(outgoing),
    receivedValue = total(incoming);
  useEffect(() => {
    if (paymentEdited || givenValue === null || receivedValue === null) return;
    const expected = exchangeComplement(givenValue, receivedValue);
    setDirection(expected.direction);
    setCash(moneyDraft(expected.cents));
    setBank('0.00');
  }, [givenValue, receivedValue, paymentEdited]);
  let paymentGap: number | null = null;
  try {
    if (givenValue !== null && receivedValue !== null) {
      const paid = direction === 'none' ? 0 : moneyInput(cash) + moneyInput(bank);
      paymentGap =
        givenValue +
        (direction === 'paid' ? paid : 0) -
        (receivedValue + (direction === 'received' ? paid : 0));
    }
  } catch {}
  function prepare() {
    setError('');
    try {
      if (!sellerId) throw Error('Sélectionnez un client.');
      if (companyClient && (!representative.name.trim() || !representative.capacity.trim()))
        throw Error('Indiquez le nom et la fonction du représentant de l’entreprise.');
      const payload = {
        representative: companyClient ? representative : undefined,
        sellerId,
        outgoing: exchangeLinesPayload(outgoing),
        incoming: exchangeLinesPayload(incoming),
        direction,
        cashCents: direction === 'none' ? 0 : moneyInput(cash),
        bankCents: direction === 'none' ? 0 : moneyInput(bank),
        occurredAt: Date.now(),
      };
      exchangeTotals(
        payload.outgoing,
        payload.incoming,
        direction,
        payload.cashCents,
        payload.bankCents,
      );
      setReview(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Échange invalide.');
    }
  }
  async function submit() {
    const result = await operation.submit('/exchanges', review ?? initial ?? {});
    if (!result) return;
    operation.release();
    setReview(null);
    setOutgoing([]);
    setIncoming([emptyExchangeLine()]);
    setSellerId('');
    setDirection('none');
    setCash('0.00');
    setBank('0.00');
    setPaymentEdited(false);
    setParams({ id: result.id });
    history.reload();
    stock.reload();
  }
  async function download(id: string) {
    setError('');
    try {
      const pdf = await request<{ filename: string; pdfBase64: string }>(
        `/exchanges/${encodeURIComponent(id)}/pdf`,
      );
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(pdf.pdfBase64), (c) => c.charCodeAt(0))], {
          type: 'application/pdf',
        }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = pdf.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Téléchargement impossible.');
    }
  }
  const update = (
    side: 'outgoing' | 'incoming',
    index: number,
    field: keyof ExchangeDraftLine,
    value: string,
  ) =>
    (side === 'outgoing' ? setOutgoing : setIncoming)((lines) =>
      lines.map((l, i) => (i === index ? updateExchangeDraftLine(l, field, value) : l)),
    );
  const lines = (side: 'outgoing' | 'incoming') =>
    (side === 'outgoing' ? outgoing : incoming).map((line, index) => (
      <article className="exchange-line" key={index}>
        {side === 'outgoing' ? (
          <strong>
            {line.name} · {line.series} {line.identifier}
          </strong>
        ) : (
          <>
            <label>
              Article reçu
              <Input
                value={line.name}
                onChange={(e) => update(side, index, 'name', e.target.value)}
                maxLength={300}
              />
            </label>
            <label>
              Type
              <select
                value={line.productType}
                onChange={(e) => update(side, index, 'productType', e.target.value)}
              >
                <option value="card">Carte</option>
                <option value="sealed">Scellé</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <div className="exchange-fields">
              <label>
                Série
                <Input
                  value={line.series}
                  onChange={(e) => update(side, index, 'series', e.target.value)}
                />
              </label>
              <label>
                Numéro / référence
                <Input
                  value={line.identifier}
                  onChange={(e) => update(side, index, 'identifier', e.target.value)}
                />
              </label>
            </div>
          </>
        )}
        <div className="exchange-fields">
          <label>
            Quantité
            <Input
              type="number"
              min="1"
              step="1"
              value={line.quantity}
              onChange={(e) => update(side, index, 'quantity', e.target.value)}
            />
          </label>
          <label>
            Valeur de trade du lot (€)
            <Input
              inputMode="decimal"
              disabled={!!line.estimate}
              value={line.estimate ? tradeDisplay(incoming, index) : line.value}
              onChange={(e) => update(side, index, 'value', e.target.value)}
            />
          </label>
        </div>
        {side === 'incoming' && (
          <>
            <details>
              <summary>Calculer avec une décote (facultatif)</summary>
              <div className="exchange-fields">
                <label>
                  Valeur estimée du lot (€)
                  <Input
                    inputMode="decimal"
                    value={line.estimate}
                    onChange={(e) => update(side, index, 'estimate', e.target.value)}
                  />
                </label>
                <label>
                  Décote (%)
                  <Input
                    inputMode="decimal"
                    value={line.discount}
                    onChange={(e) => update(side, index, 'discount', e.target.value)}
                  />
                </label>
              </div>
            </details>
            <label>
              Prix de vente prévu par unité (€)
              <Input
                inputMode="decimal"
                value={line.asking}
                onChange={(e) => update(side, index, 'asking', e.target.value)}
                placeholder="À définir"
              />
            </label>
            <label>
              Régime de TVA
              <select
                value={line.vatRegime}
                onChange={(e) => update(side, index, 'vatRegime', e.target.value)}
              >
                <option value="margin">Marge</option>
                <option value="other">Autre / TVA sur prix total</option>
              </select>
            </label>
            {line.vatRegime === 'other' && (
              <label>
                Taux de TVA (%)
                <Input
                  inputMode="decimal"
                  value={line.taxRate}
                  onChange={(e) => update(side, index, 'taxRate', e.target.value)}
                />
              </label>
            )}
          </>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            (side === 'outgoing' ? setOutgoing : setIncoming)((rows) =>
              rows.filter((_, i) => i !== index),
            )
          }
        >
          Retirer
        </Button>
      </article>
    ));
  return (
    <section className="exchange-page">
      <PageHeading
        title="Échanges"
        description="Un client, deux paniers et un éventuel complément."
      />
      <LoadState error={error} />
      {params.get('id') && (
        <section className="exchange-panel">
          <LoadState loading={detail.loading} error={detail.error} retry={detail.reload} />
          {detail.data && (
            <>
              <PageHeading
                title="Échange enregistré"
                description={`${detail.data.reference} · ${detail.data.client.name}`}
              />
              <ExchangeSummary value={detail.data} />
              <p role="status">
                {detail.data.signedReceiptId
                  ? 'Signatures enregistrées · original disponible'
                  : 'Signature obligatoire · dossier à compléter'}
              </p>
              <RepresentativeEditor
                key={detail.data._id}
                exchange={detail.data}
                onSaved={detail.reload}
              />
              {(!detail.data.client.vatNumber || detail.data.representative) && (
                <ReceiptSigning
                  kind="exchange"
                  targetId={detail.data._id}
                  request={request}
                  allowSigning={!detail.data.signedReceiptId}
                />
              )}
              <Button onClick={() => void download(detail.data!._id)}>
                {detail.data.signedReceiptId
                  ? 'Télécharger l’original signé'
                  : 'Télécharger l’aperçu non signé'}
              </Button>
            </>
          )}
          <Button variant="outline" onClick={() => setParams({})}>
            Fermer le détail
          </Button>
        </section>
      )}
      <fieldset disabled={operation.frozen || !!review} className="exchange-panel">
        <h2>1. Client obligatoire</h2>
        <ClientPicker
          clients={[]}
          value={sellerId}
          onChange={(id) => {
            setSellerId(id);
            setRepresentative({ name: '', capacity: '' });
          }}
          onResolved={(client) => setCompanyClient(!!client.vatNumber)}
          request={request}
          label="Rechercher le client"
          onCreate={() => setCreating(true)}
        />
        {companyClient && (
          <div className="exchange-fields">
            <label>
              Nom et prénom du représentant
              <Input
                value={representative.name}
                maxLength={200}
                onChange={(e) => setRepresentative((r) => ({ ...r, name: e.target.value }))}
              />
            </label>
            <label>
              Fonction dans la société
              <Input
                value={representative.capacity}
                maxLength={200}
                placeholder="Gérant, employé, mandataire…"
                onChange={(e) => setRepresentative((r) => ({ ...r, capacity: e.target.value }))}
              />
            </label>
          </div>
        )}
        {creating && (
          <ContactForm
            onSaved={(id) => {
              setSellerId(id);
              setCreating(false);
            }}
          />
        )}
      </fieldset>
      <fieldset disabled={operation.frozen || !!review} className="exchange-panel">
        <h2>2. Articles échangés</h2>
        <div className="exchange-columns">
          <section>
            <h3>Je donne · stock</h3>
            <Input
              aria-label="Rechercher dans le stock"
              placeholder="Nom, série ou numéro"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="record-list">
              {stock.items
                .filter(
                  (i) => i.origin !== 'consignment' && !outgoing.some((l) => l.itemId === i._id),
                )
                .map((item) => (
                  <Button
                    type="button"
                    variant="outline"
                    key={item._id}
                    onClick={() =>
                      setOutgoing((rows) => [
                        ...rows,
                        {
                          ...emptyExchangeLine(),
                          itemId: item._id,
                          name: item.name,
                          productType: item.productType ?? 'card',
                          series: item.series ?? '',
                          identifier: item.identifier ?? '',
                          unitPriceCents: item.askingPriceCents ?? undefined,
                          value:
                            item.askingPriceCents == null ? '' : moneyDraft(item.askingPriceCents),
                        },
                      ])
                    }
                  >
                    {item.name} · {item.identifier} ·{' '}
                    {item.askingPriceCents == null
                      ? 'Prix à définir'
                      : formatMoney(item.askingPriceCents)}{' '}
                    · Ajouter
                  </Button>
                ))}
            </div>
            <ReadPagination data={stock} />
            {lines('outgoing')}
          </section>
          <section>
            <h3>Je reçois · nouveaux articles</h3>
            {lines('incoming')}
            <Button
              type="button"
              variant="outline"
              disabled={incoming.length >= 100}
              onClick={() => setIncoming((rows) => [...rows, emptyExchangeLine()])}
            >
              Ajouter un article reçu
            </Button>
          </section>
        </div>
      </fieldset>
      <fieldset disabled={operation.frozen || !!review} className="exchange-panel">
        <h2>3. Complément de paiement</h2>
        <p>
          Je donne : {givenValue === null ? 'Valeurs à compléter' : formatMoney(givenValue)} · Je
          reçois : {receivedValue === null ? 'Valeurs à compléter' : formatMoney(receivedValue)}
        </p>
        {givenValue !== null && receivedValue !== null && (
          <p>
            {givenValue === receivedValue
              ? 'Les paniers sont équilibrés, aucun complément nécessaire.'
              : `Complément attendu : ${formatMoney(Math.abs(givenValue - receivedValue))} ${givenValue > receivedValue ? 'à recevoir' : 'à verser'}.`}
          </p>
        )}
        <label>
          Sens du complément
          <select
            value={direction}
            onChange={(e) => {
              setPaymentEdited(true);
              setDirection(e.target.value as Exchange['direction']);
            }}
          >
            <option value="none">Aucun complément</option>
            <option value="received">Je reçois de l’argent</option>
            <option value="paid">Je verse de l’argent</option>
          </select>
        </label>
        {direction !== 'none' && (
          <div className="exchange-fields">
            <label>
              Espèces (€)
              <Input
                inputMode="decimal"
                value={cash}
                onChange={(e) => {
                  setPaymentEdited(true);
                  setCash(e.target.value);
                }}
              />
            </label>
            <label>
              Virement (€)
              <Input
                inputMode="decimal"
                value={bank}
                onChange={(e) => {
                  setPaymentEdited(true);
                  setBank(e.target.value);
                }}
              />
            </label>
          </div>
        )}
        {paymentGap !== null && paymentGap !== 0 && (
          <p role="alert">
            Écart restant : {formatMoney(Math.abs(paymentGap))} — ajustez le complément ou les
            valeurs de trade.
          </p>
        )}
        {paymentEdited && (
          <Button type="button" variant="outline" onClick={() => setPaymentEdited(false)}>
            Reprendre le complément attendu
          </Button>
        )}
        <p>
          Les montants saisis seront enregistrés comme effectivement payés ou reçus à la validation.
        </p>
      </fieldset>
      {(review || initial) && (
        <section className="exchange-panel">
          <h2>Vérifier l’échange</h2>
          <ExchangeSummary value={review ?? initial!} />
          <p>
            Le coût réel des articles donnés, ajusté du complément, sera réparti entre les articles
            reçus. Le bordereau client ne contient pas vos coûts ni vos prix de revente.
          </p>
          {!operation.frozen && (
            <Button variant="outline" onClick={() => setReview(null)}>
              Modifier
            </Button>
          )}
        </section>
      )}
      <OperationFeedback
        state={operation.state}
        error={operation.error}
        release={operation.release}
      />
      <Button
        disabled={operation.busy || operation.state === 'rejected'}
        onClick={() => (review || operation.current ? void submit() : prepare())}
      >
        {operation.busy
          ? 'Enregistrement…'
          : operation.state === 'unknown'
            ? 'Reprendre le même échange'
            : review
              ? 'Valider l’échange'
              : 'Vérifier l’échange'}
      </Button>
      <section className="exchange-panel">
        <h2>Historique des échanges</h2>
        <LoadState loading={history.loading} error={history.error} retry={history.reload} />
        {history.data?.items.map((row) => (
          <Button key={row._id} variant="ghost" onClick={() => setParams({ id: row._id })}>
            {formatDate(row.occurredAt)} · {row.client.name} · {row.reference}
          </Button>
        ))}
        <div className="exchange-fields">
          <Button
            variant="outline"
            disabled={!cursors.length}
            onClick={() => setCursors((c) => c.slice(0, -1))}
          >
            Précédent
          </Button>
          <Button
            variant="outline"
            disabled={!history.data?.nextCursor}
            onClick={() => setCursors((c) => [...c, history.data!.nextCursor!])}
          >
            Suivant
          </Button>
        </div>
      </section>
    </section>
  );
}
function tradeDisplay(rows: ExchangeDraftLine[], index: number) {
  try {
    return moneyDraft(exchangeLinesPayload(rows)[index].valueCents);
  } catch {
    return '';
  }
}
function ExchangeSummary({
  value,
}: {
  value: Pick<Exchange, 'outgoing' | 'incoming' | 'direction' | 'cashCents' | 'bankCents'> &
    Partial<Exchange>;
}) {
  return (
    <div className="form-stack">
      {value.representative && (
        <p>
          Représentant : {value.representative.name} · {value.representative.capacity}
        </p>
      )}
      {value.client && (
        <p>
          {value.client.name} ·{' '}
          {value.client.vatNumber ? `Entreprise · TVA ${value.client.vatNumber}` : 'Particulier'}
        </p>
      )}
      {(['outgoing', 'incoming'] as const).map((side) => (
        <div key={side}>
          <h3>{side === 'outgoing' ? 'Donné' : 'Reçu'}</h3>
          {value[side].map((line, index) => (
            <div key={index}>
              <p>
                {line.quantity} × {line.name} — valeur de trade {formatMoney(line.valueCents)}
                {line.itemId && (
                  <>
                    {' '}
                    · <Link to={`/admin/stock/${line.itemId}`}>Fiche stock</Link>
                  </>
                )}
              </p>
              {line.costCents !== undefined && (
                <p>
                  Coût réel du lot : {formatMoney(line.costCents)}
                  {line.askingPriceCents !== undefined &&
                    ` · Vente prévue / unité : ${formatMoney(line.askingPriceCents)}`}
                  {line.sourceExchangeId && (
                    <>
                      {' '}
                      ·{' '}
                      <Link to={`/admin/exchanges?id=${line.sourceExchangeId}`}>
                        Échange précédent
                      </Link>
                    </>
                  )}
                </p>
              )}
            </div>
          ))}
          <strong>Total : {formatMoney(value[side].reduce((n, l) => n + l.valueCents, 0))}</strong>
        </div>
      ))}
      <p>
        {value.direction === 'none'
          ? 'Sans complément'
          : value.direction === 'received'
            ? 'Complément reçu'
            : 'Complément versé'}{' '}
        · Espèces : {formatMoney(value.cashCents)} · Virement : {formatMoney(value.bankCents)}
      </p>
      {value.transferredCostCents !== undefined && (
        <p>
          Coût transmis : {formatMoney(value.transferredCostCents)} · Gain déjà réalisé :{' '}
          {formatMoney(value.realizedGainCents ?? 0)}
        </p>
      )}
    </div>
  );
}

function RepresentativeEditor({ exchange, onSaved }: { exchange: Exchange; onSaved: () => void }) {
  const { request } = useAuth();
  const [value, setValue] = useState(exchange.representative ?? { name: '', capacity: '' });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!exchange.client.vatNumber || exchange.signedReceiptId) return null;
  return (
    <div className="form-stack">
      <p>Personne qui représente {exchange.client.name} pour cet échange.</p>
      <Input
        aria-label="Nom et prénom du représentant"
        placeholder="Nom et prénom"
        maxLength={200}
        value={value.name}
        onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))}
      />
      <Input
        aria-label="Fonction du représentant"
        placeholder="Fonction dans la société"
        maxLength={200}
        value={value.capacity}
        onChange={(e) => setValue((v) => ({ ...v, capacity: e.target.value }))}
      />
      <LoadState error={error} />
      <Button
        variant="outline"
        disabled={busy || !value.name.trim() || !value.capacity.trim()}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            await request(`/exchanges/${encodeURIComponent(exchange._id)}/representative`, {
              method: 'PATCH',
              body: JSON.stringify(value),
            });
            onSaved();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Modification impossible.');
          } finally {
            setBusy(false);
          }
        }}
      >
        Enregistrer le représentant
      </Button>
    </div>
  );
}
