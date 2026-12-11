import { createContext, useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Plus } from 'lucide-react-native';
import { pages, type PrimaryPage } from '@tcg-marge/navigation';
import { pageIcon } from './icons';
import { CreateSheet } from './CreateSheet';
import { useCart } from '../features/sales/CartProvider';
import { usePalette } from '../theme/usePalette';
const BAR_HEIGHT = 66;
const tabLabels: Partial<Record<PrimaryPage, string>> = { home: 'Accueil' };
/** Space screens must leave below their content so it can scroll past the floating bar. */
export const TabBarInset = createContext(0);
export function useTabBarInset() {
  const insets = useSafeAreaInsets();
  return BAR_HEIGHT + Math.max(insets.bottom, 12) + 8;
}
function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setVisible(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}
export function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const colors = usePalette(),
    insets = useSafeAreaInsets(),
    keyboard = useKeyboardVisible(),
    { cart } = useCart(),
    [creating, setCreating] = useState(false);
  const tabs = state.routes.filter((route) => route.name !== 'more'),
    middle = Math.ceil(tabs.length / 2);
  const renderTab = (route: (typeof state.routes)[number]) => {
    const focused = state.routes[state.index]?.key === route.key,
      id = route.name as PrimaryPage,
      Icon = pageIcon(id),
      color = focused ? colors.foreground : colors.muted,
      badge = id === 'sell' ? cart.rows.length : 0;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={badge ? `${pages[id].title}, ${badge} au panier` : pages[id].title}
        onPress={() => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        }}
        style={styles.tab}
      >
        <View>
          <Icon size={22} color={color} strokeWidth={focused ? 2.2 : 1.8} />
          {badge > 0 && (
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.badgeText, { color: colors.onPrimary }]}>{badge}</Text>
            </View>
          )}
        </View>
        <Text
          numberOfLines={1}
          style={[styles.label, { color, fontWeight: focused ? '700' : '500' }]}
        >
          {tabLabels[id] ?? pages[id].title}
        </Text>
        <View style={[styles.dot, { backgroundColor: focused ? colors.primary : 'transparent' }]} />
      </Pressable>
    );
  };
  return (
    <>
      {!keyboard && (
        <View
          pointerEvents="box-none"
          style={[
            styles.wrap,
            {
              bottom: Math.max(insets.bottom, 12),
              left: Math.max(12, insets.left),
              right: Math.max(12, insets.right),
            },
          ]}
        >
          <View
            accessibilityRole="tablist"
            style={[
              styles.bar,
              {
                backgroundColor: colors.dark ? 'rgba(36,38,43,0.97)' : 'rgba(255,255,255,0.97)',
                borderColor: colors.border,
              },
            ]}
          >
            {tabs.slice(0, middle).map(renderTab)}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Nouvel ajout"
              onPress={() => setCreating(true)}
              style={({ pressed }) => [
                styles.plus,
                { backgroundColor: colors.primary, transform: [{ scale: pressed ? 0.94 : 1 }] },
              ]}
            >
              <Plus size={28} color={colors.onPrimary} strokeWidth={2.4} />
            </Pressable>
            {tabs.slice(middle).map(renderTab)}
          </View>
        </View>
      )}
      <CreateSheet visible={creating} onClose={() => setCreating(false)} />
    </>
  );
}
const styles = StyleSheet.create({
  wrap: { position: 'absolute', alignItems: 'center' },
  bar: {
    width: '100%',
    maxWidth: 520,
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 56 },
  label: { fontSize: 10.5 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  plus: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 4,
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '700' },
});
