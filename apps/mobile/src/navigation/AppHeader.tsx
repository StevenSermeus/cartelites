import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabHeaderProps } from '@react-navigation/bottom-tabs';
import { ChevronLeft, Plus, Search } from 'lucide-react-native';
import { CreateSheet } from './CreateSheet';
import { useAuth } from '../providers/AuthProvider';
import { usePalette } from '../theme/usePalette';
export function AppHeader({ route, navigation }: BottomTabHeaderProps) {
  const colors = usePalette(),
    insets = useSafeAreaInsets(),
    { width } = useWindowDimensions(),
    [creating, setCreating] = useState(false),
    { shopName } = useAuth();
  const name = shopName?.trim() || 'Cartélites';
  const shell = [
    styles.root,
    {
      paddingTop: insets.top + 6,
      paddingLeft: Math.max(16, insets.left),
      paddingRight: Math.max(12, insets.right),
      borderColor: colors.hairline,
    },
  ];
  if (route.name === 'more')
    return (
      <View style={shell}>
        {navigation.canGoBack() ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retour"
            onPress={() => navigation.goBack()}
            style={styles.back}
          >
            <ChevronLeft size={24} color={colors.primary} />
            <Text style={[styles.backLabel, { color: colors.primary }]}>Retour</Text>
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
        <Text accessibilityRole="header" style={[styles.centerTitle, { color: colors.foreground }]}>
          Boutique
        </Text>
        <View style={styles.back} />
      </View>
    );
  return (
    <View style={shell}>
      <Image
        source={require('../../assets/cartelites-icon.png')}
        style={styles.logo}
        accessibilityIgnoresInvertColors
      />
      <View style={styles.greeting}>
        <Text style={[styles.hello, { color: colors.muted }]}>Bonjour,</Text>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[styles.name, { color: colors.foreground }]}
        >
          {name}
        </Text>
      </View>
      {width >= 900 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Nouvel ajout"
          onPress={() => setCreating(true)}
          style={styles.iconButton}
        >
          <Plus size={24} color={colors.foreground} />
        </Pressable>
      )}
      <CreateSheet visible={creating} onClose={() => setCreating(false)} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Rechercher dans le stock"
        onPress={() => navigation.navigate('stock')}
        style={styles.iconButton}
      >
        <Search size={22} color={colors.foreground} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Boutique et réglages"
        onPress={() => navigation.navigate('more')}
        style={[styles.avatar, { backgroundColor: colors.selected, borderColor: colors.primary }]}
      >
        <Text style={[styles.initial, { color: colors.primary }]}>
          {name.charAt(0).toUpperCase()}
        </Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  logo: { width: 32, height: 32, borderRadius: 9 },
  greeting: { flex: 1, minWidth: 0 },
  hello: { fontSize: 12 },
  name: { fontSize: 16, fontWeight: '600' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  initial: { fontSize: 16, fontWeight: '700' },
  back: { minWidth: 90, minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  backLabel: { fontSize: 16 },
  centerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
});
