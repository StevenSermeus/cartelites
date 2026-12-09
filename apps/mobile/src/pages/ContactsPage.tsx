import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../navigation/types';
import type { Seller } from '../data/apiRepository';
import { usePagedData } from '../data/usePagedData';
import { usePageSearch } from '../providers/SearchProvider';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { RecordCard } from '../components/workspace/RecordCard';
import { Pagination } from '../components/workspace/Pagination';
import { LoadState } from '../components/workspace/LoadState';
export function ContactsPage({ id: _id }: { id?: 'contacts' }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    { query } = usePageSearch('contacts');
  const data = usePagedData<Seller>('/sellers', { search: query });
  return (
    <ScreenLayout search={<PageSearch id="contacts" label="Nom, e-mail ou téléphone" />}>
      <PageHeading
        title="Contacts"
        description="Retrouvez les personnes qui font vivre votre boutique."
      />
      <Button onPress={() => navigation.navigate('ContactEditor', {})}>
        <Button.Label>{'Nouveau contact'}</Button.Label>
      </Button>
      <LoadState
        loading={data.loading}
        error={data.error}
        retry={data.reload}
        empty={!data.loading && !data.items.length ? 'Aucun contact dans cette page.' : undefined}
      />
      {data.items.map((contact) => (
        <RecordCard
          key={contact._id}
          title={contact.name}
          description={[contact.email, contact.phone].filter(Boolean).join(' · ')}
          onPress={() => navigation.navigate('ContactDetail', { id: contact._id })}
        />
      ))}
      <Pagination
        page={data.page}
        hasPrevious={data.hasPrevious}
        hasNext={!!data.nextCursor && !data.isDone}
        previous={data.previous}
        next={data.next}
        busy={data.loading}
      />
    </ScreenLayout>
  );
}
