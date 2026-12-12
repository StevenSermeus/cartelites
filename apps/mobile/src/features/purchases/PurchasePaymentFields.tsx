import { Pressable, Text, View } from 'react-native';
import { FormField } from '../../components/forms/FormField';
import { DateField } from '../shared/DateField';
import { usePalette } from '../../theme/usePalette';
import { formatShopMoney, shopCurrency } from '../../theme/shopFormatting';
import { purchasePaymentPayload, type PurchasePaymentDraft } from '../../data/purchasePayment';
const choices = [
  { mode: 'cash', label: 'Espèces' },
  { mode: 'bank', label: 'Banque' },
  { mode: 'mixed', label: 'Mixte' },
  { mode: 'later', label: 'À renseigner' },
] as const;
export function PurchasePaymentFields({
  value,
  onChange,
  total,
  disabled,
}: {
  value: PurchasePaymentDraft;
  onChange: (value: PurchasePaymentDraft) => void;
  total: number | null;
  disabled: boolean;
}) {
  const colors = usePalette();
  let payment: ReturnType<typeof purchasePaymentPayload>;
  try {
    payment = purchasePaymentPayload(value, total);
  } catch {
    payment = undefined;
  }
  return (
    <View style={{ gap: 12 }}>
      <Text
        accessibilityRole="header"
        style={{ color: colors.foreground, fontWeight: '700', fontSize: 18 }}
      >
        Paiement du rachat
      </Text>
      <Text style={{ color: colors.muted }}>
        Comment avez-vous payé le vendeur ? Banque correspond à un virement.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {choices.map(({ mode, label }) => (
          <Pressable
            key={mode}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ selected: value.mode === mode, disabled }}
            disabled={disabled}
            onPress={() => onChange({ ...value, mode })}
            style={{
              minHeight: 44,
              padding: 12,
              borderWidth: 1,
              borderRadius: 12,
              borderColor: value.mode === mode ? colors.primary : colors.border,
              backgroundColor: value.mode === mode ? colors.selected : colors.surface,
              opacity: disabled ? 0.5 : 1,
            }}
          >
            <Text style={{ color: colors.foreground }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {value.mode && value.mode !== 'later' ? (
        <>
          <DateField
            label="Date du paiement"
            value={value.day}
            onChange={(day) => onChange({ ...value, day })}
            disabled={disabled}
          />
          {value.mode === 'mixed' && (
            <FormField
              label={`Espèces payées (${shopCurrency()})`}
              keyboardType="decimal-pad"
              value={value.cash}
              onChangeText={(cash) => onChange({ ...value, cash })}
              editable={!disabled}
            />
          )}
          {payment && (
            <Text style={{ color: colors.foreground }}>
              Espèces : {formatShopMoney(payment.cashCents / 100)} · Banque :{' '}
              {formatShopMoney(payment.bankCents / 100)}
            </Text>
          )}
          <Text style={{ color: colors.muted }}>
            Le paiement sera enregistré avec le dossier et comptabilisé dans Caisse après validation
            du rachat.
          </Text>
        </>
      ) : value.mode === 'later' ? (
        <Text style={{ color: colors.muted }}>
          Vous pourrez renseigner le paiement dans Caisse après validation. Aucun montant ne sera
          déduit tant que le paiement reste inconnu.
        </Text>
      ) : null}
    </View>
  );
}
