import { View, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PageId, PrimaryPage } from '@tcg-marge/navigation';
import type { MainTabs } from './types';
import { tabSegments } from './segments';
import { WorkspacePage } from './WorkspacePage';
import { SegmentedControl } from '../components/workspace/SegmentedControl';
import { CompactHeadings } from '../components/workspace/PageHeading';
import { useCart } from '../features/sales/CartProvider';
export function SegmentedTab({ id }: { id: PrimaryPage }) {
  const navigation = useNavigation<BottomTabNavigationProp<MainTabs>>(),
    route = useRoute<RouteProp<MainTabs>>(),
    insets = useSafeAreaInsets(),
    { width } = useWindowDimensions(),
    { cart } = useCart();
  const segments = tabSegments[id];
  if (!segments) return <WorkspacePage id={id} />;
  const current = segments.find((segment) => segment.id === route.params?.segment)?.id ?? id;
  const padding = width >= 700 ? 32 : 16;
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          width: '100%',
          maxWidth: 1000,
          alignSelf: 'center',
          paddingTop: 12,
          paddingLeft: Math.max(padding, insets.left),
          paddingRight: Math.max(padding, insets.right),
        }}
      >
        <SegmentedControl<PageId>
          value={current}
          options={segments.map((segment) => ({
            id: segment.id,
            label:
              segment.id === 'cart' && cart.rows.length
                ? `${segment.label} (${cart.rows.length})`
                : segment.label,
          }))}
          onChange={(segment) => navigation.setParams({ segment })}
        />
      </View>
      <CompactHeadings.Provider value>
        <WorkspacePage key={current} id={current} />
      </CompactHeadings.Provider>
    </View>
  );
}
