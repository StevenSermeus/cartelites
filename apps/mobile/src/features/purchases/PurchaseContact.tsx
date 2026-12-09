import { FormField } from '../../components/forms/FormField';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../../navigation/types';
import { useOpenPage } from '../../navigation/useOpenPage';
import { PurchaseLayout } from '../../layouts/PurchaseLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { ClientPicker } from '../shared/ClientPicker';
import { DateField } from '../shared/DateField';
import { usePurchaseDraft } from './PurchaseDraftProvider';
export function PurchaseContact() {
  const drafts = usePurchaseDraft(),
    open = useOpenPage(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  return (
    <PurchaseLayout
      id="purchaseContact"
      actions={
        <Button
          isDisabled={!drafts.active.clientId || !drafts.active.date}
          onPress={() => open('purchaseCards')}
        >
          <Button.Label>Choisir les cartes</Button.Label>
        </Button>
      }
    >
      <PageHeading title="Nouveau rachat" description="Commencez par le contact et la date." />
      <ClientPicker
        clients={[]}
        value={drafts.active.clientId}
        label="Vendeur"
        onChange={drafts.setClientId}
        onResolved={(client) => drafts.setClientName(client.name)}
        onCreate={() => navigation.navigate('ContactEditor', { purchaseDraftId: drafts.active.id })}
      />
      <FormField
        label="Note de l’acheteur (facultative)"
        value={drafts.active.buyerNote}
        onChangeText={drafts.setBuyerNote}
      />
      <FormField
        label="Note du vendeur (facultative)"
        value={drafts.active.sellerNote}
        onChangeText={drafts.setSellerNote}
      />
      <DateField label="Date du rachat" value={drafts.active.date} onChange={drafts.setDate} />
    </PurchaseLayout>
  );
}
