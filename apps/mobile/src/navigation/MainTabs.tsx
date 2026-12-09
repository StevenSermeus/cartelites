import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pages, primaryPages } from '@tcg-marge/navigation';
import type { MainTabs as MainTabParams } from './types';
import { WorkspacePage } from './WorkspacePage';
import { HeaderActions } from '../components/workspace/HeaderActions';
import { usePalette } from '../theme/usePalette';
import { pageIcon } from './icons';
const Tabs = createBottomTabNavigator<MainTabParams>();
export function MainTabs() {
  const colors = usePalette(),
    { width } = useWindowDimensions(),
    insets = useSafeAreaInsets();
  const wide = width >= 900;
  return (
    <Tabs.Navigator
      backBehavior="history"
      screenOptions={({ route }) => ({
        headerTitle: 'Cartélites',
        headerTitleAlign: 'left',
        headerShadowVisible: false,
        headerRight: () => <HeaderActions />,
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.foreground,
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarActiveBackgroundColor: colors.selected,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: wide
          ? { width: 190, backgroundColor: colors.surface, borderRightColor: colors.border }
          : {
              height: 66 + insets.bottom,
              paddingTop: 6,
              paddingBottom: Math.max(6, insets.bottom),
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
            },
        tabBarItemStyle: { borderRadius: 12, marginHorizontal: 3 },
        tabBarIcon: ({ color, size }) => {
          const Icon = pageIcon(route.name);
          return <Icon size={size} color={color} />;
        },
      })}
    >
      {primaryPages.map((id) => (
        <Tabs.Screen key={id} name={id} options={{ title: pages[id].title }}>
          {() => <WorkspacePage id={id} />}
        </Tabs.Screen>
      ))}
    </Tabs.Navigator>
  );
}
