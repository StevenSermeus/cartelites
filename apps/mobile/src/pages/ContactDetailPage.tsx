import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../navigation/types';
import type { Seller, Purchase } from '../data/apiRepository';
import { useResource } from '../hooks/useResource';
import { usePagedData } from '../data/usePagedData';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { RecordCard } from '../components/workspace/RecordCard';
import { Pagination } from '../components/workspace/Pagination';
import { LoadState } from '../components/workspace/LoadState';
import { formatShopDate } from '../theme/shopFormatting';
export function ContactDetailPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'ContactDetail'>) {
  const [linkError, setLinkError] = useState('');
  async function openContact(url: string) {
    setLinkError('');
    try {
      await Linking.openURL(url);
    } catch {
      setLinkError('Aucune application disponible pour ouvrir cette coordonnée.');
    }
  }
  const id = route.params.id,
    contact = useResource<Seller>(`/sellers/${encodeURIComponent(id)}`);
  const rows = usePagedData<Purchase>('/purchases', { sellerId: id }, !!contact.data);
  // Refresh after returning from the editor, without changing the saved list query.
  useFocusEffect(
    useCallback(() => {
      contact.reload();
    }, [contact.reload]),
  );
  return (
    <ScreenLayout>
      <LoadState loading={contact.loading} error={contact.error} retry={contact.reload} />
      {contact.data && (
        <>
          <PageHeading
            title={contact.data.name}
            description={
              [contact.data.vatNumber ? `Entreprise · TVA ${contact.data.vatNumber}` : "Particulier", contact.data.email, contact.data.phone, contact.data.address]
                .filter(Boolean)
                .join(' · ') || 'Coordonnées à compléter'
            }
          />
          {contact.data.phone && (
            <RecordCard
              title="Appeler"
              description={contact.data.phone}
              onPress={() => void openContact(`tel:${contact.data!.phone!.replace(/[^+\d]/g, '')}`)}
            />
          )}
          {contact.data.email && (
            <RecordCard
              title="Envoyer un e-mail"
              description={contact.data.email}
              onPress={() => void openContact(`mailto:${encodeURIComponent(contact.data!.email!)}`)}
            />
          )}
          <LoadState error={linkError} />
          <Button variant="secondary" onPress={() => navigation.navigate('ContactEditor', { id })}>
            <Button.Label>{'Modifier le contact'}</Button.Label>
          </Button>
          <PageHeading title="Rachats associés" description="Les dossiers de ce contact." />
          <LoadState
            loading={rows.loading}
            error={rows.error}
            retry={rows.reload}
            empty={
              !rows.loading && !rows.items.length ? 'Aucun rachat dans cette page.' : undefined
            }
          />
          {rows.items.map((row) => (
            <RecordCard
              key={row._id}
              title={row.reference || 'Rachat'}
              description={`${formatShopDate(row.occurredAt)} · ${row.status === 'active' ? 'Validé' : row.status === 'pending' ? 'À terminer' : 'Annulé'}`}
              onPress={() => navigation.navigate('PurchaseDetail', { id: row._id })}
            />
          ))}
          <Pagination
            page={rows.page}
            hasPrevious={rows.hasPrevious}
            hasNext={!!rows.nextCursor && !rows.isDone}
            previous={rows.previous}
            next={rows.next}
            busy={rows.loading}
          />
        </>
      )}
    </ScreenLayout>
  );
}
