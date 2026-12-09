import { StyleSheet, Switch, Text, View } from 'react-native';
import {
  recognitionCatalogs,
  recognitionLanguageLabels,
  type RecognitionLanguage,
} from '@tcg-marge/domain';
import { usePalette } from '../../theme/usePalette';

const flags: Record<RecognitionLanguage, string> = {
  en: '🇺🇸', ja: '🇯🇵', 'zh-Hans': '🇨🇳', ko: '🇰🇷', 'zh-Hant': '🇹🇼',
  th: '🇹🇭', id: '🇮🇩', fr: '🇫🇷', de: '🇩🇪', it: '🇮🇹', es: '🇪🇸',
  pt: '🇵🇹', 'es-419': '🇲🇽', nl: '🇳🇱', ru: '🇷🇺', pl: '🇵🇱',
};
const descriptions: Partial<Record<RecognitionLanguage, string>> = {
  'zh-Hans': 'Éditions de Chine continentale, imprimées en chinois simplifié.',
  'zh-Hant': 'Éditions de Taïwan et de Hong Kong, imprimées en chinois traditionnel.',
  'es-419': 'Éditions en espagnol destinées à l’Amérique latine.',
};
const languages = Object.keys(recognitionCatalogs) as RecognitionLanguage[];

export function ScannerLanguageSettings({ selected, disabled, onToggle }: {
  selected: readonly RecognitionLanguage[];
  disabled: boolean;
  onToggle: (language: RecognitionLanguage) => void;
}) {
  const colors = usePalette();
  const border = colors.dark ? colors.border : '#ded8ca';
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.foreground }]}>
        Langues
      </Text>
      <View style={[styles.panel, { borderColor: border, backgroundColor: colors.dark ? colors.surface : '#fffdf8' }]}>
        {languages.map((language, index) => {
          const label = recognitionLanguageLabels[language];
          const description = descriptions[language];
          return (
            <View key={language} style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: border }]}>
              <Text accessible={false} style={styles.flag}>{flags[language]}</Text>
              <View style={styles.copy}>
                <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
                {!!description && <Text style={[styles.description, { color: colors.muted }]}>{description}</Text>}
              </View>
              <Switch
                accessibilityLabel={label}
                accessibilityHint="Activer ou désactiver cette langue pour la reconnaissance des cartes."
                value={selected.includes(language)}
                disabled={disabled}
                onValueChange={() => onToggle(language)}
                trackColor={{ false: colors.dark ? '#56595f' : '#c7c7c7', true: '#41876a' }}
                thumbColor="#ffffff"
                ios_backgroundColor={colors.dark ? '#56595f' : '#c7c7c7'}
              />
            </View>
          );
        })}
      </View>
      <Text style={[styles.note, { color: colors.muted }]}>
        Préférences mémorisées sur cet appareil. Pour les rachats et dépôts-ventes, seuls le français,
        l’anglais, le japonais et les deux écritures chinoises sont pris en charge.
        Une carte dans une autre langue sera refusée, même si sa reconnaissance est activée.
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: 12, marginTop: 16 },
  heading: { fontSize: 28, fontWeight: '700' },
  panel: { borderWidth: 1, borderRadius: 24, overflow: 'hidden', paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingVertical: 16 },
  flag: { fontSize: 25, width: 32, textAlign: 'center' },
  copy: { flex: 1, gap: 4 },
  label: { fontSize: 18, fontWeight: '600' },
  description: { fontSize: 14, lineHeight: 20 },
  note: { fontSize: 13, lineHeight: 19 },
});
