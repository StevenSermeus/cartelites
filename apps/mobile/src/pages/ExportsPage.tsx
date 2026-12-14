import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Download } from 'lucide-react-native';
import { Button } from 'heroui-native/button';
import {
  collectExport,
  exportCsv,
  type ExportResource,
} from '../../../../packages/domain/src/exportCsv';
import { request, shareCsvFile } from '../data/apiRepository';
import { captureAccountScope } from '../auth/session';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { usePalette } from '../theme/usePalette';
const groups: { title: string; resources: [ExportResource, string][] }[] = [
  {
    title: 'Ventes, rachats et reversements',
    resources: [
      ['exchanges', 'Échanges'],
      ['purchases', 'Rachats'],
      ['sales', 'Ventes et encaissements'],
      ['payments', 'Reversements'],
    ],
  },
  {
    title: 'Stock et dépôts',
    resources: [
      ['stock', 'Stock disponible'],
      ['stockLots', 'Lots et coûts restants'],
      ['consignments', 'Dépôts-ventes'],
    ],
  },
  { title: 'Répertoire', resources: [['contacts', 'Contacts']] },
];
export function ExportsPage({ id: _id }: { id?: 'exports' }) {
  const [busy, setBusy] = useState<ExportResource | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [help, setHelp] = useState(false),
    colors = usePalette();
  async function download(resource: ExportResource) {
    if (busy) return;
    setBusy(resource);
    setError('');
    setMessage('');
    try {
      const scope = await captureAccountScope();
      const rows = await collectExport(request, resource, scope.assertActive);
      await shareCsvFile(
        `${resource}-${new Date().toISOString().slice(0, 10)}.csv`,
        exportCsv(rows),
        scope,
      );
      scope.assertActive();
      setMessage(`${rows.length} ligne(s) préparée(s) pour le partage.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Export impossible.');
    } finally {
      setBusy(null);
    }
  }
  return (
    <ScreenLayout>
      <PageHeading
        title="Exports"
        description="Préparez vos données comptables et de gestion au format CSV."
      />
      <Text style={{ color: colors.muted }}>Période : tout l’historique, sans filtre de date.</Text>
      {groups.map((group) => (
        <View key={group.title} style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: '600' }}>
            {group.title}
          </Text>
          <View
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 14,
              overflow: 'hidden',
              backgroundColor: colors.surface,
            }}
          >
            {group.resources.map(([resource, label], index) => (
              <Pressable
                key={resource}
                accessibilityRole="button"
                accessibilityLabel={`Exporter ${label} au format CSV`}
                accessibilityState={{ disabled: !!busy, busy: busy === resource }}
                disabled={!!busy}
                onPress={() => void download(resource)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  minHeight: 48,
                  padding: 12,
                  borderTopWidth: index ? 1 : 0,
                  borderColor: colors.border,
                  opacity: busy && busy !== resource ? 0.5 : 1,
                  backgroundColor: pressed ? colors.selected : colors.surface,
                })}
              >
                <Text style={{ flex: 1, color: colors.foreground }}>
                  {busy === resource ? 'Préparation…' : label}
                </Text>
                <Download size={18} color={colors.muted} />
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <Button
        variant="secondary"
        accessibilityState={{ expanded: help }}
        onPress={() => setHelp(!help)}
      >
        <Button.Label>{help ? 'Masquer l’aide' : 'À propos du fichier CSV'}</Button.Label>
      </Button>
      {help && (
        <Text style={{ color: colors.muted }}>
          L’export couvre tout l’historique de la rubrique. Les montants portant le suffixe « Cents
          » sont exprimés en centimes ; les valeurs inconnues restent vides. Le classeur Excel
          complet est disponible sur le site web.
        </Text>
      )}
      <LoadState error={error} />
      {!!message && (
        <Text accessibilityRole="text" style={{ color: colors.foreground }}>
          {message}
        </Text>
      )}
    </ScreenLayout>
  );
}
