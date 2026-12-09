import { ActivityIndicator, Text, View } from 'react-native';
import type { PackProgress } from './packs/core';
import { usePalette } from '../../theme/usePalette';

/** The bar measures transferred bytes only; verification and activation have no invented percentage. */
export function PackInstallProgress({
  progress,
  restoring = false,
}: {
  progress: PackProgress | null;
  restoring?: boolean;
}) {
  const colors = usePalette();
  const total =
    progress && Number.isFinite(progress.total) && progress.total > 0 ? progress.total : 0;
  const completed =
    total && progress && Number.isFinite(progress.completed)
      ? Math.min(total, Math.max(0, progress.completed))
      : 0;
  const percentage = total ? (completed / total) * 100 : 0;
  const label = restoring
    ? 'Restauration du pack…'
    : !progress
      ? 'Préparation du téléchargement…'
      : progress.phase === 'verifying'
        ? 'Vérification des fichiers…'
        : progress.phase === 'installing'
          ? 'Installation du pack…'
          : 'Téléchargement du pack…';
  const amount = (bytes: number) => (bytes / 1048576).toFixed(1).replace('.', ',');
  const detail = total
    ? `${amount(completed)} / ${amount(total)} Mo · ${(Math.floor(percentage * 10) / 10).toFixed(1).replace('.', ',')} %`
    : 'Connexion au serveur…';
  return (
    <View
      style={{ gap: 10, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <ActivityIndicator size="small" color={colors.primary} accessible={false} />
        <Text style={{ color: colors.foreground, fontWeight: '600', flex: 1 }}>{label}</Text>
      </View>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityState={{ busy: true }}
        accessibilityValue={
          total ? { min: 0, max: 100, now: Math.floor(percentage), text: detail } : { text: label }
        }
        style={{ height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.border }}
      >
        {total > 0 && (
          <View
            style={{
              height: '100%',
              width: `${percentage}%`,
              backgroundColor: colors.primary,
              borderRadius: 5,
            }}
          />
        )}
      </View>
      <Text style={{ color: colors.muted }}>
        {restoring && !progress ? 'Vérification de la version précédente…' : detail}
      </Text>
      {!restoring && (
        <Text style={{ color: colors.muted }}>
          Si l’app est fermée, les données téléchargées sont conservées. Vous pourrez reprendre le
          téléchargement à votre retour.
        </Text>
      )}
      {progress?.phase === 'verifying' && (
        <Text style={{ color: colors.muted }}>
          Les fichiers téléchargés sont contrôlés avant leur installation.
        </Text>
      )}
      {progress?.phase === 'installing' && (
        <Text style={{ color: colors.muted }}>
          Les fichiers sont téléchargés. Activation de la nouvelle version…
        </Text>
      )}
    </View>
  );
}
