import { DateField } from '../features/shared/DateField';
import { dateFilters } from '../data/dateFilters';
import { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Button } from 'heroui-native/button';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { RecordCard } from '../components/workspace/RecordCard';
import { Pagination } from '../components/workspace/Pagination';
import { LoadState } from '../components/workspace/LoadState';
import { NativeDetail } from '../components/workspace/NativeDetail';
import { usePageSearch } from '../providers/SearchProvider';
import { useResource } from '../hooks/useResource';
import { request, sharePdfFile } from '../data/apiRepository';
import { captureAccountScope } from '../auth/session';
import { ReceiptSigning } from '../features/documents/ReceiptSigning';
import { SaleTicket } from '../features/sales/SaleTicket';
import { ReceiptPdfViewer } from '../features/documents/ReceiptPdfViewer';
import { formatShopDate } from '../theme/shopFormatting';
import { usePalette } from '../theme/usePalette';
type Document = {
  id: string;
  kind: 'receipt' | 'consignment' | 'ticket';
  documentKind?: string;
  reference: string;
  createdAt: number;
  status: string;
  downloadPath?: string;
  targetId?: string;
  filename?: string;
  emailPath?: string;
  saleIds?: string[];
  emails?: { status: string; recipient?: string; createdAt: number }[];
};
const documentStatus = (status: string) =>
  (({ archived: 'Archivé', signed: 'Signé', prepared: 'Préparé' }) as Record<string, string>)[
    status
  ] ?? status;
type Page = { items: Document[]; nextCursor: string | null; isDone: boolean };
export function DocumentsPage({ id: _id }: { id?: 'documents' }) {
  const { query } = usePageSearch('documents'),
    [kind, setKind] = useState('all'),
    [status, setStatus] = useState('all'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    dates = dateFilters(from, to),
    key = JSON.stringify([query, kind, status, from, to]),
    [nav, setNav] = useState<{ key: string; cursors: (string | null)[] }>({ key, cursors: [null] }),
    cursors = nav.key === key ? nav.cursors : [null],
    params = new URLSearchParams({ kind, search: query, status });
  if (dates.from !== undefined) params.set('from', String(dates.from));
  if (dates.to !== undefined) params.set('to', String(dates.to));
  if (cursors.at(-1)) params.set('cursor', cursors.at(-1)!);
  const data = useResource<Page>(dates.error ? null : `/documents?${params}`),
    [selected, setSelected] = useState<Document | null>(null);
  return (
    <ScreenLayout search={<PageSearch id="documents" label="Contact ou référence du document" />}>
      <PageHeading
        title="Documents"
        description="Consultez les documents, signatures et statuts d’envoi."
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {[
          ['all', 'Tous'],
          ['receipt', 'Bordereaux'],
          ['consignment', 'Dépôts'],
          ['ticket', 'Tickets'],
        ].map(([value, label]) => (
          <Button
            key={value}
            variant={kind === value ? 'primary' : 'secondary'}
            onPress={() => setKind(value)}
          >
            <Button.Label>{label}</Button.Label>
          </Button>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {[
          ['all', 'Tous les états'],
          ['prepared', 'Préparés'],
          ['signed', 'Signés'],
          ['archived', 'Archivés'],
        ].map(([value, label]) => (
          <Button
            key={value}
            variant={value === status ? 'primary' : 'secondary'}
            onPress={() => setStatus(value)}
          >
            <Button.Label>{label}</Button.Label>
          </Button>
        ))}
      </View>
      <DateField label="Du" value={from} onChange={setFrom} />
      <DateField label="Au" value={to} onChange={setTo} />
      <LoadState error={dates.error} />
      <LoadState
        loading={data.loading}
        error={data.error}
        retry={data.reload}
        empty={data.data && !data.data.items.length ? 'Aucun document dans cette page.' : undefined}
      />
      {data.data?.items.map((row) => (
        <RecordCard
          key={`${row.kind}:${row.id}`}
          title={
            /^VEN-.{20,}$/.test(row.reference)
              ? `Ticket de vente · ${formatShopDate(row.createdAt)}`
              : row.reference
          }
          description={`${formatShopDate(row.createdAt)} · ${documentStatus(row.status)}`}
          onPress={() => setSelected(row)}
        />
      ))}
      <Pagination
        page={cursors.length}
        previous={() => setNav({ key, cursors: cursors.slice(0, -1) })}
        next={() => {
          if (data.data?.nextCursor) setNav({ key, cursors: [...cursors, data.data.nextCursor] });
        }}
        hasPrevious={cursors.length > 1}
        hasNext={!!data.data?.nextCursor && !data.data.isDone}
        busy={data.loading}
      />
      {selected && (
        <NativeDetail
          id={`document:${selected.id}`}
          title={selected.reference}
          onClose={() => setSelected(null)}
        >
          <DocumentDetail row={selected} />
        </NativeDetail>
      )}
    </ScreenLayout>
  );
}
function DocumentDetail({ row }: { row: Document }) {
  const [pdf, setPdf] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [ticketTools, setTicketTools] = useState(false),
    colors = usePalette();
  async function load(share = false) {
    if (!row.downloadPath || busy) return;
    setBusy(true);
    setError('');
    try {
      const scope = await captureAccountScope();
      const value = await request<{ pdfBase64?: string; filename?: string }>(row.downloadPath);
      scope.assertActive();
      if (!value.pdfBase64) throw new Error('PDF indisponible.');
      if (share)
        await sharePdfFile(
          value.filename ?? row.filename ?? `${row.reference}.pdf`,
          value.pdfBase64,
          scope,
        );
      else setPdf(value.pdfBase64);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }
  async function sendReceipt() {
    if (!row.emailPath || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await request<{ emailStatus?: string; status?: string }>(row.emailPath, {});
      const status = result.emailStatus ?? result.status ?? 'unknown';
      setNotice(
        status === 'accepted' || status === 'sent'
          ? 'Accepté par le service email. La livraison reste à confirmer.'
          : `Statut d’envoi : ${status}`,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Envoi non confirmé.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScreenLayout>
      <PageHeading
        title={
          /^VEN-.{20,}$/.test(row.reference)
            ? `Ticket de vente · ${formatShopDate(row.createdAt)}`
            : row.reference
        }
        description={documentStatus(row.status)}
      />
      {row.downloadPath && (
        <>
          <Button isDisabled={busy} onPress={() => void load()}>
            <Button.Label>Consulter le PDF</Button.Label>
          </Button>
          <Button variant="secondary" isDisabled={busy} onPress={() => void load(true)}>
            <Button.Label>Partager le PDF</Button.Label>
          </Button>
        </>
      )}
      {row.targetId && row.kind === 'receipt' && (
        <ReceiptSigning
          kind={
            row.documentKind === 'exchange' ? 'exchange' : row.documentKind === 'consignment'
              ? 'consignment'
              : row.documentKind === 'consignment_return'
                ? 'consignment_return'
                : 'purchase'
          }
          targetId={row.targetId}
        />
      )}
      <Text style={{ color: colors.foreground, fontWeight: '600' }}>Historique des envois</Text>
      {row.emails?.length ? (
        row.emails.map((email, index) => (
          <RecordCard
            // biome-ignore lint/suspicious/noArrayIndexKey: immutable server snapshot; email attempts have no public identifier.
            key={`${email.createdAt}:${index}`}
            title={
              email.status === 'accepted'
                ? 'Accepté par le service email'
                : email.status === 'delivered'
                  ? 'Livré'
                  : email.status === 'failed'
                    ? 'Échec'
                    : email.status
            }
            description={`${email.recipient ?? ''} · ${formatShopDate(email.createdAt)}`}
          />
        ))
      ) : (
        <Text style={{ color: colors.muted }}>Aucun envoi enregistré pour ce document.</Text>
      )}
      {row.kind === 'ticket' && !!row.saleIds?.length && (
        <>
          <Button
            variant="secondary"
            accessibilityState={{ expanded: ticketTools }}
            onPress={() => setTicketTools(!ticketTools)}
          >
            <Button.Label>
              {ticketTools ? 'Masquer les versions et envois' : 'Gérer les versions et envois'}
            </Button.Label>
          </Button>
          {ticketTools && <SaleTicket saleIds={row.saleIds} />}
        </>
      )}
      {row.kind === 'receipt' && row.emailPath && (
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() =>
            Alert.alert(
              'Envoyer le document ?',
              'L’original sera envoyé au contact enregistré dans le dossier.',
              [
                { text: 'Annuler', style: 'cancel' },
                { text: 'Envoyer', onPress: () => void sendReceipt() },
              ],
            )
          }
        >
          <Button.Label>Envoyer au contact</Button.Label>
        </Button>
      )}
      {!!notice && <Text style={{ color: colors.foreground }}>{notice}</Text>}
      <LoadState error={error} />
      {pdf && <ReceiptPdfViewer base64={pdf} onClose={() => setPdf(null)} />}
    </ScreenLayout>
  );
}
