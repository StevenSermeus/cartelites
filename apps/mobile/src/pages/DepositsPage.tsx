import { useNavigation } from '@react-navigation/native';
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import { usePagedData } from '../data/usePagedData';
import type { Seller } from '../data/apiRepository';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { ConsignmentScreen } from '../features/consignments/ConsignmentScreen';
export function DepositsPage({
  id = 'deposits',
  detailId,
}: {
  id?: 'deposits' | 'newDeposit' | 'payouts';
  detailId?: string;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    sellers = usePagedData<Seller>('/sellers', {});
  return (
    <ScreenLayout>
      <ConsignmentScreen
        key={`${id}:${detailId ?? ''}`}
        initialTab={id === 'newDeposit' ? 'new' : id === 'payouts' ? 'payments' : 'history'}
        active
        sellers={sellers.items}
        openId={detailId}
        refreshStock={async () => {
          sellers.reload();
        }}
        onCreateClient={() => navigation.navigate('ContactEditor', {})}
      />
    </ScreenLayout>
  );
}
export function DepositDetailPage({ route }: NativeStackScreenProps<RootStack, 'DepositDetail'>) {
  return <DepositsPage detailId={route.params.id} />;
}
