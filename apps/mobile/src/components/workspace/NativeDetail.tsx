import { useIsFocused } from '@react-navigation/native';
import { BackdropSafeArea } from './BackdropSafeArea';
import type { ReactNode } from 'react';
import { Modal, Pressable, View, Text } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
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
      <BackdropSafeArea>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 8,
            flexDirection: 'row',
            alignItems: 'center',
            borderBottomWidth: 1,
            borderColor: colors.hairline,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retour"
            onPress={onClose}
            style={{ minWidth: 96, minHeight: 44, flexDirection: 'row', alignItems: 'center' }}
          >
            <ChevronLeft size={24} color={colors.primary} />
            <Text style={{ color: colors.primary, fontSize: 16 }}>Retour</Text>
          </Pressable>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              flex: 1,
              textAlign: 'center',
              color: colors.foreground,
              fontSize: 17,
              fontWeight: '600',
            }}
          >
            {title}
          </Text>
          <View style={{ minWidth: 96 }} />
        </View>
        {children}
      </BackdropSafeArea>
    </Modal>
  );
}
