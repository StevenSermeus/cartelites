import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import type { Item } from '../../data/apiRepository';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { FinancialFeedback } from '../../components/forms/FinancialFeedback';
import { NativeDetail } from '../../components/workspace/NativeDetail';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { RecordCard } from '../../components/workspace/RecordCard';
import { usePalette } from '../../theme/usePalette';
export function BulkVisibility({ items, onSaved }: { items: Item[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [message, setMessage] = useState(''),
    colors = usePalette();
  const op = useFinancialOperation<{ updatedCount: number }>('/stock/visibility');
  async function save(hidden: boolean) {
    const result = await op.submit({ operationId: Crypto.randomUUID(), itemIds: selected, hidden });
    if (result) {
      setMessage(`${result.updatedCount} article(s) mis à jour.`);
      setSelected([]);
      await op.release();
      onSaved();
    }
  }
  const actions = (
    <View style={{ gap: 8 }}>
      <Button isDisabled={op.frozen || !selected.length} onPress={() => void save(false)}>
        <Button.Label>Afficher la sélection</Button.Label>
      </Button>
      <Button
        isDisabled={op.frozen || !selected.length}
        variant="secondary"
        onPress={() => void save(true)}
      >
        <Button.Label>Masquer la sélection</Button.Label>
      </Button>
      {op.attempt && (
        <Button isDisabled={op.busy} onPress={() => void save(false)}>
          <Button.Label>Vérifier la même opération</Button.Label>
        </Button>
      )}
      <FinancialFeedback {...op} />
      <Text style={{ color: colors.foreground }}>{message}</Text>
    </View>
  );
  return (
    <>
      <Button variant="secondary" onPress={() => setOpen(true)}>
        <Button.Label>{`Visibilité en lot (${selected.length})`}</Button.Label>
      </Button>
      {open && (
        <NativeDetail id="bulk-visibility" title="Visibilité en lot" onClose={() => setOpen(false)}>
          <ScreenLayout footer={actions}>
            <Text style={{ color: colors.muted }}>
              Les articles masqués restent vendables en boutique. Maximum 500 articles par
              opération.
            </Text>
            <Button
              isDisabled={op.frozen}
              variant="secondary"
              onPress={() =>
                setSelected((previous) =>
                  [...new Set([...previous, ...items.map((item) => item._id)])].slice(0, 500),
                )
              }
            >
              <Button.Label>Sélectionner cette page</Button.Label>
            </Button>
            <Button isDisabled={op.frozen} variant="secondary" onPress={() => setSelected([])}>
              <Button.Label>Effacer la sélection</Button.Label>
            </Button>
            {items.map((item) => (
              <RecordCard
                key={item._id}
                title={item.name}
                checked={selected.includes(item._id)}
                description={
                  item.hiddenFromCatalogue ? 'Masqué du catalogue' : 'Visible dans le catalogue'
                }
                value={selected.includes(item._id) ? 'Sélectionné' : 'Sélectionner'}
                onPress={
                  op.frozen
                    ? undefined
                    : () =>
                        setSelected((previous) =>
                          previous.includes(item._id)
                            ? previous.filter((id) => id !== item._id)
                            : previous.length < 500
                              ? [...previous, item._id]
                              : previous,
                        )
                }
              />
            ))}
          </ScreenLayout>
        </NativeDetail>
      )}
    </>
  );
}
