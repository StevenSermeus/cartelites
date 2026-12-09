import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import {
  stockFilterChoices,
  type StockFilterValues,
} from '../../../../../packages/domain/src/stockFilters';
import { SelectionField } from '../../components/forms/SelectionField';
import { useResource } from '../../hooks/useResource';
import { LoadState } from '../../components/workspace/LoadState';
import { catalogueGrades } from '../../../../../packages/domain/src/catalogueFilters';
import { NativeDetail } from '../../components/workspace/NativeDetail';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { usePalette } from '../../theme/usePalette';
export function StockFilters({
  value,
  onChange,
}: {
  value: StockFilterValues;
  onChange: (value: StockFilterValues) => void;
}) {
  const [open, setOpen] = useState(false),
    colors = usePalette();
  const options = useResource<{ series: string[]; companies: string[] }>(
    open ? '/stock/filter-options' : null,
  );
  const count = Object.values(value).filter((value) => value && value !== 'all').length;
  return (
    <>
      <Button variant="secondary" onPress={() => setOpen(true)}>
        <Button.Label>{`Filtres${count ? ` (${count})` : ''}`}</Button.Label>
      </Button>
      {open && (
        <NativeDetail id="stock-filters" title="Filtres du stock" onClose={() => setOpen(false)}>
          <ScreenLayout
            footer={
              <Button onPress={() => setOpen(false)}>
                <Button.Label>Afficher les résultats</Button.Label>
              </Button>
            }
          >
            {stockFilterChoices.map((field) => (
              <View key={field.key} style={{ gap: 8 }}>
                <Text style={{ color: colors.foreground, fontWeight: '600' }}>{field.label}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {field.options.map(([key, label]) => {
                    const selected = (value[field.key] || 'all') === key;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="radio"
                        accessibilityLabel={`${field.label} : ${label}`}
                        accessibilityState={{ checked: selected }}
                        onPress={() => onChange({ ...value, [field.key]: key })}
                        style={{
                          minHeight: 44,
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: selected ? colors.foreground : colors.border,
                          backgroundColor: selected ? colors.selected : colors.surface,
                          justifyContent: 'center',
                          maxWidth: '100%',
                        }}
                      >
                        <Text
                          style={{
                            color: colors.foreground,
                            fontSize: 15,
                            lineHeight: 22,
                            fontWeight: selected ? '600' : '400',
                          }}
                        >{`${selected ? '✓ ' : ''}${label}`}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
            {[
              { key: 'series', label: 'Série / extension', values: options.data?.series ?? [] },
              {
                key: 'gradingCompany',
                label: 'Société de gradation',
                values: options.data?.companies ?? [],
              },
              { key: 'gradingGrade', label: 'Note', values: catalogueGrades },
            ].map((field) => (
              <SelectionField
                key={field.key}
                label={field.label}
                value={value[field.key] || ''}
                onChange={(choice) => onChange({ ...value, [field.key]: choice })}
                options={[
                  { value: '', label: 'Toutes' },
                  ...(value[field.key] && !field.values.includes(value[field.key])
                    ? [{ value: value[field.key], label: value[field.key] }]
                    : []),
                  ...field.values.map((option) => ({
                    value: option,
                    label:
                      field.key === 'gradingGrade'
                        ? option === 'A'
                          ? 'A — Authentifié'
                          : option.replace('.', ',')
                        : option,
                  })),
                ]}
              />
            ))}
            <LoadState loading={options.loading} error={options.error} retry={options.reload} />
            <Button variant="secondary" onPress={() => onChange({})}>
              <Button.Label>Réinitialiser les filtres</Button.Label>
            </Button>
          </ScreenLayout>
        </NativeDetail>
      )}
    </>
  );
}
