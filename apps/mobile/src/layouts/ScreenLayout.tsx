import type { ReactNode, Ref, ComponentRef } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';
import { usePalette } from '../theme/usePalette';
export function ScreenLayout({
  children,
  search,
  footer,
  scrollRef,
}: {
  children: ReactNode;
  search?: ReactNode;
  footer?: ReactNode;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const colors = usePalette(),
    insets = useSafeAreaInsets(),
    headerHeight = useHeaderHeight();
  const { width } = useWindowDimensions();
  const padding = width >= 700 ? 32 : 16;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <View
        style={[
          styles.body,
          {
            paddingLeft: Math.max(padding, insets.left),
            paddingRight: Math.max(padding, insets.right),
          },
        ]}
      >
        {search && <View style={styles.search}>{search}</View>}
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, { paddingBottom: Math.max(28, insets.bottom) }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
        {footer && (
          <View
            style={[
              styles.footer,
              { borderColor: colors.border, paddingBottom: Math.max(12, insets.bottom) },
            ]}
          >
            {footer}
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  body: { flex: 1, width: '100%', maxWidth: 1000, alignSelf: 'center' },
  search: { paddingTop: 10, paddingBottom: 4 },
  content: { paddingTop: 10, gap: 10 },
  footer: { paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
