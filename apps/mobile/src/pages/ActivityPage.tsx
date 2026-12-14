import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import { ActivityScreen } from '../features/activity/ActivityScreen';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PurchasesPage } from './PurchasesPage';
export function ActivityPage({ id = 'activity' }: { id?: 'activity' | 'purchaseHistory' }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  if (id === 'purchaseHistory') return <PurchasesPage historyOnly />;
  return (
    <ScreenLayout>
      <PageHeading title="Activité" description="Retrouvez les opérations de votre boutique." />
      <ActivityScreen
        active
        onOpen={async (entry, isCurrent) => {
          if (!isCurrent()) return;
          const row = entry.record;
          if (entry.source === 'exchanges') navigation.navigate('exchanges', { id: row._id });
          else if (entry.source === 'purchases') navigation.navigate('PurchaseDetail', { id: row._id });
          else if (entry.source === 'sales') navigation.navigate('SaleDetail', { id: row._id });
          else if (entry.source === 'consignments' || row.consignmentId)
            navigation.navigate('DepositDetail', { id: row.consignmentId ?? row._id });
          else if (entry.source === 'payments') navigation.navigate('payouts');
          else navigation.navigate('inventory');
        }}
      />
    </ScreenLayout>
  );
}
