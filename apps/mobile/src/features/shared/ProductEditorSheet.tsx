import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SheetHeader } from '../../components/flow/SheetHeader';
import { BackdropSafeArea } from '../../components/workspace/BackdropSafeArea';
import { MotionModal } from './MotionModal';

export function ProductEditorSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <MotionModal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <BackdropSafeArea>
        <SheetHeader
          title={title}
          backLabel="Fermer"
          onBack={onClose}
          action={{ label: 'OK', onPress: onClose }}
        />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </BackdropSafeArea>
    </MotionModal>
  );
}
