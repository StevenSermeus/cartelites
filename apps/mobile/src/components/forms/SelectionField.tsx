import { seriesKey } from '../../../../../packages/domain/src/seriesFilter';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { NativeDetail } from '../workspace/NativeDetail';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { FormField } from './FormField';
import { usePalette } from '../../theme/usePalette';

export function SelectionField({
  label,
  value,
  options,
  onChange,
  searchLabel,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  searchLabel?: string;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    colors = usePalette();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const positioned = useRef(false);
  const selected = options.find((option) => option.value === value);
  const visibleOptions = options.filter(
    (option) =>
      seriesKey(option.label).includes(seriesKey(search)) ||
      seriesKey(option.value).includes(seriesKey(search)),
  );
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.foreground, fontWeight: '600' }}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} : ${selected?.label ?? value}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setSearch('');
          positioned.current = false;
          setOpen(true);
        }}
        style={{
          minHeight: 48,
          padding: 12,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 12,
          backgroundColor: colors.surface,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <Text style={{ flex: 1, color: colors.foreground, fontSize: 16 }}>
          {selected?.label ?? value}
        </Text>
        <ChevronDown size={18} color={colors.muted} />
      </Pressable>
      {open && (
        <NativeDetail id={`choose-${label}`} title={label} onClose={() => setOpen(false)}>
          <ScreenLayout
            scrollRef={scroll}
            search={
              <View style={{ gap: 8 }}>
                {selected && (
                  <Text style={{ color: colors.muted }}>Sélection actuelle : {selected.label}</Text>
                )}
                {options.length > 8 && (
                  <FormField
                    label={searchLabel ?? `Rechercher dans ${label.toLocaleLowerCase('fr')}`}
                    value={search}
                    onChangeText={(text) => {
                      setSearch(text);
                      scroll.current?.scrollTo({ y: 0, animated: false });
                    }}
                  />
                )}
              </View>
            }
          >
            {visibleOptions.map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                onLayout={(event) => {
                  if (option.value !== value || positioned.current || search) return;
                  positioned.current = true;
                  const y = Math.max(0, event.nativeEvent.layout.y - 100);
                  requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: false }));
                }}
                accessibilityState={{ checked: option.value === value }}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                style={{
                  minHeight: 48,
                  padding: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  borderBottomWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text style={{ flex: 1, color: colors.foreground, fontSize: 16 }}>
                  {option.label}
                </Text>
                {option.value === value && <Check size={20} color={colors.foreground} />}
              </Pressable>
            ))}
            {!visibleOptions.length && (
              <Text style={{ color: colors.muted }}>
                Aucun choix ne correspond à cette recherche.
              </Text>
            )}
          </ScreenLayout>
        </NativeDetail>
      )}
    </View>
  );
}
