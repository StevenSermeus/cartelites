import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';

export function StartupLoading({ error, onRetry }: { error?: string; onRetry?: () => void }) {
  const { colors, dark, reduceMotion, shopName } = useTheme();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    pulse.setValue(0);
    if (reduceMotion || error) return;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }),
      Animated.timing(pulse, { toValue: 0, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse, reduceMotion, error]);

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: colors.background }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={styles.content}>
        <Animated.View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[
          styles.emblem, { backgroundColor: colors.accentSoft, transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] },
        ]}>
          <Ionicons name={error ? 'cloud-offline-outline' : 'layers-outline'} size={42} color={colors.accent} />
        </Animated.View>
        <Text style={[styles.title, { color: colors.text }]}>{shopName || 'Espace vendeur'}</Text>
        <Text accessibilityLiveRegion="polite" accessibilityRole={error ? 'alert' : undefined} style={[styles.message, { color: colors.secondary }]}>
          {error || 'Vérification de votre session…'}
        </Text>
        {!error && <View accessible accessibilityRole="progressbar" accessibilityLabel="Chargement de votre espace" accessibilityState={{ busy: true }} style={styles.dots}>
          {[0, 1, 2].map(index => <Animated.View key={index} style={[styles.dot, { backgroundColor: colors.accent, opacity: reduceMotion ? 1 : pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: index === 1 ? [0.4, 1, 0.4] : [1, 0.4, 1] }) }]} />)}
        </View>}
        {!!error && onRetry && <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.retry, { backgroundColor: colors.primary, opacity: pressed ? 0.75 : 1 }]}>
          <Text style={{ color: colors.onPrimary, fontWeight: '600' }}>Réessayer</Text>
        </Pressable>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { width: '100%', maxWidth: 420, alignItems: 'center', padding: 32, gap: 16 },
  emblem: { width: 96, height: 96, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { fontSize: 24, fontWeight: '700', textAlign: 'center' },
  message: { fontSize: 16, lineHeight: 24, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 8, marginTop: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  retry: { minHeight: 48, paddingHorizontal: 24, paddingVertical: 14, borderRadius: 12 },
});
