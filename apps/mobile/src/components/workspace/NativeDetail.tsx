import { useIsFocused } from '@react-navigation/native';
import type { ReactNode } from 'react';
import { Modal, View, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from 'heroui-native/button';
import { usePalette } from '../../theme/usePalette';
export function NativeDetail({
  title,
  children,
  onClose,
}: {
  id: string;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const colors = usePalette();
  const focused = useIsFocused();
  if (!focused) return null;
  return (
    <Modal visible animationType="none" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Button variant="secondary" onPress={onClose}>
            <Button.Label>Retour</Button.Label>
          </Button>
          <Text
            accessibilityRole="header"
            style={{ flex: 1, color: colors.foreground, fontSize: 18, fontWeight: '600' }}
          >
            {title}
          </Text>
        </View>
        {children}
      </SafeAreaView>
    </Modal>
  );
}
