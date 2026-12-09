import { ItemThumbnail } from '../shared/ItemThumbnail';
import { Alert, Pressable } from 'react-native';
import { useMemo } from 'react';
import { saleConflictIssue } from '../../data/saleConflict';
import { SaleConflictFeedback } from './SaleConflictFeedback';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStack } from '../../navigation/types';
import { saleEntriesTotal, saleEntryPayload, saleEntryDescription } from '../../../../../packages/domain/src/saleEntry';
import { useCart } from './CartProvider';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { RecordCard } from '../../components/workspace/RecordCard';
import { LoadState } from '../../components/workspace/LoadState';
import { FormField } from '../../components/forms/FormField';
import { FinancialFeedback } from '../../components/forms/FinancialFeedback';
import { SalePaymentFields } from './SalePaymentFields';
import { SaleTicket } from './SaleTicket';
import { DateField } from '../shared/DateField';
import { buildSaleSettlement } from '../../data/salePayment';
import { shopDayTimestamp } from '../../data/shopCalendar';
import { formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
export function CartReview() {
  const { cart, update, reset } = useCart(),
    operation = useFinancialOperation<{ ids: string[] }>('/sales/bulk'),
    [error, setError] = useState(''),
    colors = usePalette(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    total = saleEntriesTotal(cart.rows);
  const conflict = useMemo(
    () =>
      saleConflictIssue(
        operation.failure,
        cart.rows.map((row) => ({
          itemId: row.itemId,
          name: row.name,
          quantity: Number(row.quantity),
        })),
      ),
    [operation.failure, cart.rows],
  );
  async function submit() {
    setError('');
    try {
      let payload: object;
      if (operation.attempt) payload = JSON.parse(operation.attempt.body);
      else {
        const occurredAt = shopDayTimestamp(cart.date);
        if (occurredAt === undefined || !cart.rows.length || total === null)
          throw new Error('Vérifiez la date, les quantités et les prix.');
        payload = {
          operationId: cart.id,
          items: cart.rows.map(saleEntryPayload),
          customerName: cart.customerName?.trim() || undefined,
          occurredAt,
          ...buildSaleSettlement(cart.payment, total),
        };
      }
      const result = await operation.submit(payload);
      if (result) {
        update({ confirmed: result.ids });
        await operation.release();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Vente non confirmée.');
    }
  }
  if (cart.confirmed)
    return (
      <ScreenLayout>
        <PageHeading
          title="Vente enregistrée"
          description="Le stock et les encaissements sont à jour."
        />
        <SaleTicket saleIds={cart.confirmed} />
        {cart.confirmed.map((id, index) => (
          <RecordCard
            key={id}
            title={cart.rows[index]?.name ?? 'Détail de vente'}
            onPress={() => navigation.navigate('SaleDetail', { id })}
          />
        ))}
        <Button onPress={reset}>
          <Button.Label>Préparer une autre vente</Button.Label>
        </Button>
        <LoadState error={error} />
      </ScreenLayout>
    );
  if (!cart.rows.length && !operation.attempt)
    return (
      <ScreenLayout>
        <PageHeading
          title="Votre panier est vide"
          description="Ajoutez des articles du stock pour préparer une vente."
        />
        <Button onPress={() => navigation.navigate('Workspace', { screen: 'sell' })}>
          <Button.Label>Choisir des articles</Button.Label>
        </Button>
      </ScreenLayout>
    );
  return (
    <ScreenLayout
      footer={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 105, gap: 2 }}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{cart.rows.length} article(s)</Text>
            <Text style={{ color: colors.foreground, fontSize: 18, fontWeight: '700' }}>
              {total === null ? 'Prix à corriger' : formatShopMoney(total / 100)}
            </Text>
          </View>
          <Button
            style={{ flexGrow: 1, minHeight: 48 }}
            isDisabled={
              operation.busy ||
              !operation.ready ||
              (!operation.attempt && (!cart.rows.length || total === null))
            }
            onPress={() => void submit()}
          >
            <Button.Label>
              {operation.busy
                ? 'Enregistrement…'
                : operation.attempt
                  ? 'Reprendre la même vente'
                  : 'Confirmer la vente'}
            </Button.Label>
          </Button>
        </View>
      }
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: colors.foreground, fontSize: 22, fontWeight: '700' }}
        >
          Panier
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: operation.frozen || !cart.rows.length }}
          disabled={operation.frozen || !cart.rows.length}
          style={{
            alignSelf: 'flex-end',
            minHeight: 44,
            paddingHorizontal: 10,
            justifyContent: 'center',
            opacity: operation.frozen ? 0.5 : 1,
          }}
          onPress={() =>
            Alert.alert('Vider le panier ?', 'Les articles seront retirés du panier.', [
              { text: 'Conserver', style: 'cancel' },
              { text: 'Vider', onPress: reset },
            ])
          }
        >
          <Text style={{ color: colors.muted, fontWeight: '600' }}>Vider le panier</Text>
        </Pressable>
      </View>
      {!cart.rows.length && (
        <Button
          variant="secondary"
          onPress={() => navigation.navigate('Workspace', { screen: 'sell' })}
        >
          <Button.Label>Rechercher un article</Button.Label>
        </Button>
      )}
      {cart.rows.map((row) => (
        <View
          key={row.itemId}
          style={{ padding: 12, borderRadius: 16, backgroundColor: colors.surface, gap: 8 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ItemThumbnail item={{_id:row.itemId,name:row.name,photos:row.details?.photos,catalogueImageUrl:row.details?.catalogueImageUrl}} style={{width:42,height:58,borderRadius:6}}/>
            <View style={{flex:1,gap:3}}><Text style={{color:colors.foreground,fontSize:16,fontWeight:'600'}}>{row.name}</Text>
              <Text style={{color:colors.muted,fontSize:12}}>{saleEntryDescription(row)}</Text>
              <Text style={{color:colors.muted,fontSize:12}}>{row.details?.purchaseReference || `Réf. ${row.itemId.slice(-8)}`}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Retirer ${row.name}`}
              accessibilityState={{ disabled: operation.frozen }}
              disabled={operation.frozen}
              style={{
                minHeight: 44,
                paddingHorizontal: 8,
                justifyContent: 'center',
                opacity: operation.frozen ? 0.5 : 1,
              }}
              onPress={() =>
                update({ rows: cart.rows.filter((value) => value.itemId !== row.itemId) })
              }
            >
              <Text style={{ color: colors.muted }}>Retirer</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <View style={{ flex: 1, minWidth: 100 }}>
              <FormField
                label="Quantité"
                keyboardType="number-pad"
                editable={!operation.frozen}
                value={row.quantity}
                onChangeText={(quantity) =>
                  update({
                    rows: cart.rows.map((value) =>
                      value.itemId === row.itemId ? { ...value, quantity } : value,
                    ),
                  })
                }
              />
            </View>
            <View style={{ flex: 2, minWidth: 140 }}>
              <FormField
                label="Prix unitaire"
                keyboardType="decimal-pad"
                editable={!operation.frozen}
                value={row.unitPrice.replace('.', ',')}
                onChangeText={(unitPrice) =>
                  update({
                    rows: cart.rows.map((value) =>
                      value.itemId === row.itemId ? { ...value, unitPrice } : value,
                    ),
                  })
                }
              />
            </View>
          </View>
        </View>
      ))}
      <FormField
        label="Client (facultatif)"
        maxLength={300}
        editable={!operation.frozen}
        value={cart.customerName ?? ''}
        onChangeText={(customerName) => update({ customerName })}
      />
      {!operation.frozen && (
        <DateField
          label="Date de la vente"
          value={cart.date}
          onChange={(date) => update({ date })}
        />
      )}
      <SalePaymentFields
        value={cart.payment}
        onChange={(payment) => update({ payment })}
        totalCents={total ?? 0}
        disabled={operation.frozen}
      />
      <LoadState error={error} />
      {conflict && (
        <SaleConflictFeedback
          issue={conflict}
          onRefreshStock={() => navigation.navigate('Workspace', { screen: 'sell' })}
          onReview={(itemId) => {
            if (itemId) navigation.navigate('StockDetail', { id: itemId });
          }}
        />
      )}
      <FinancialFeedback
        attempt={operation.attempt}
        error={operation.error}
        release={operation.release}
      />
    </ScreenLayout>
  );
}
