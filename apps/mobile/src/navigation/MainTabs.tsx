import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { View, useWindowDimensions } from 'react-native';
import { pages, primaryPages } from '@tcg-marge/navigation';
import type { MainTabs as MainTabParams } from './types';
import { SegmentedTab } from './SegmentedTab';
import { AppHeader } from './AppHeader';
import { FloatingTabBar, TabBarInset, useTabBarInset } from './FloatingTabBar';
import { usePalette } from '../theme/usePalette';
import { Backdrop, BackdropPainted } from '../components/workspace/Backdrop';
import { pageIcon } from './icons';
const Tabs = createBottomTabNavigator<MainTabParams>();
export function MainTabs() {
  const colors = usePalette(),
    { width } = useWindowDimensions(),
    inset = useTabBarInset();
  const wide = width >= 900;
  return (
    <View style={{ flex: 1 }}>
      <Backdrop />
      <BackdropPainted.Provider value>
        <TabBarInset.Provider value={wide ? 0 : inset}>
          <Tabs.Navigator
            backBehavior="history"
            tabBar={wide ? undefined : (props) => <FloatingTabBar {...props} />}
            screenOptions={({ route }) => ({
              header: (props) => <AppHeader {...props} />,
              sceneStyle: { backgroundColor: 'transparent' },
              tabBarPosition: wide ? 'left' : 'bottom',
              tabBarActiveTintColor: colors.primary,
              tabBarInactiveTintColor: colors.muted,
              tabBarActiveBackgroundColor: colors.selected,
              tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
              tabBarStyle: {
                width: 190,
                backgroundColor: colors.surface,
                borderRightColor: colors.border,
              },
              tabBarItemStyle: { borderRadius: 12, marginHorizontal: 3 },
              tabBarIcon: ({ color, size }) => {
                const Icon = pageIcon(route.name);
                return <Icon size={size} color={color} />;
              },
            })}
          >
            {primaryPages.map((id) => (
              <Tabs.Screen
                key={id}
                name={id}
                options={{ title: id === 'more' ? 'Boutique' : pages[id].title }}
              >
                {() => <SegmentedTab id={id} />}
              </Tabs.Screen>
            ))}
          </Tabs.Navigator>
        </TabBarInset.Provider>
      </BackdropPainted.Provider>
    </View>
  );
}
