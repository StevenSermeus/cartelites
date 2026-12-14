import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import { useFinancialOperation } from '../hooks/useFinancialOperation';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ArrowDownUp, HandCoins, Handshake, ScanLine, UserPlus } from 'lucide-react-native';
import type { RootStack } from './types';
import { useOpenPage } from './useOpenPage';
import { MotionModal } from '../features/shared/MotionModal';
import { usePalette } from '../theme/usePalette';
export function CreateSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const drafts = usePurchaseDraft(), operation = useFinancialOperation('/purchases');
  const colors = usePalette(),
    insets = useSafeAreaInsets(),
    open = useOpenPage(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  const actions = [
    {
      label: 'Scanner une carte',
      hint: 'Reconnaître une carte avec l’appareil photo',
      Icon: ScanLine,
      run: () => navigation.navigate('CardScanner'),
    },
    {
      label: 'Nouveau rachat',
      hint: 'Choisir le vendeur puis estimer les cartes',
      Icon: HandCoins,
      run: () => {
        if (!drafts.ready || !operation.ready) { open('purchases'); return; }
        if (operation.frozen) { open('purchaseReview'); return; }
        drafts.start();
        open('purchaseContact');
      },
    },
    {
      label: 'Nouveau dépôt-vente',
      hint: 'Préparer un accord avec un déposant',
      Icon: Handshake,
      run: () => open('newDeposit'),
    },
    {
      label: 'Entrée de stock',
      hint: 'Réception fournisseur, don ou ajustement',
      Icon: ArrowDownUp,
      run: () => open('inventory'),
    },
    {
      label: 'Nouveau contact',
      hint: 'Client, vendeur ou fournisseur',
      Icon: UserPlus,
      run: () => navigation.navigate('ContactEditor', {}),
    },
  ];
  return (
    <MotionModal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fermer"
        onPress={onClose}
        style={styles.scrim}
      />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            paddingBottom: Math.max(16, insets.bottom),
          },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: colors.border }]} />
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: colors.foreground, borderColor: colors.border }]}
        >
          Nouvel ajout
        </Text>
        {actions.map(({ label, hint, Icon, run }, index) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={hint}
            onPress={() => {
              onClose();
              run();
            }}
            style={({ pressed }) => [
              styles.action,
              {
                borderColor: colors.border,
                borderBottomWidth: index < actions.length - 1 ? StyleSheet.hairlineWidth : 0,
                opacity: pressed ? 0.6 : 1,
              },
            ]}
          >
            <Icon size={22} color={colors.primary} />
            <View style={styles.words}>
              <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
              <Text style={[styles.hint, { color: colors.muted }]}>{hint}</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </MotionModal>
  );
}
const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  grabber: { width: 38, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: 8 },
  title: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginHorizontal: 22,
    paddingVertical: 15,
    minHeight: 64,
  },
  words: { flex: 1, gap: 2 },
  label: { fontSize: 16, fontWeight: '500' },
  hint: { fontSize: 13 },
});
