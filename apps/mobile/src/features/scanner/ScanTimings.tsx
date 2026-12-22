import { Text, View } from 'react-native';
import type { RecognitionTimings } from '../../../modules/cardcorpus-runtime/recognitionEngine';
import { usePalette } from '../../theme/usePalette';

export type ScanDebugReport = {
  captureMs?: number;
  /** From the scan request to the result, including pack pinning and engine settings. */
  analysisMs: number;
  cards: number;
  engine?: RecognitionTimings;
};
const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
const warmupLabel = { ready: 'prêt', running: 'en cours', cold: 'non préchauffé' } as const;

export function ScanTimings({ report }: { report: ScanDebugReport }) {
  const colors = usePalette();
  const stages = report.engine?.stages ?? [];
  const longest = Math.max(1, ...stages.map((stage) => stage.ms));
  return (
    <View
      accessibilityLabel="Durées du scan"
      style={{ gap: 10, padding: 14, borderRadius: 14, backgroundColor: colors.surface }}
    >
      <Text style={{ color: colors.foreground, fontWeight: '700' }}>Debug · durées du scan</Text>
      <Text style={{ color: colors.foreground }}>
        Analyse {seconds(report.analysisMs)}
        {report.captureMs !== undefined ? ` · capture ${seconds(report.captureMs)}` : ''} ·{' '}
        {report.cards} carte{report.cards > 1 ? 's' : ''}
      </Text>
      {report.engine && (
        <Text style={{ color: colors.muted }}>
          Moteur {seconds(report.engine.totalMs)} · préchauffage {warmupLabel[report.engine.warmup]}
        </Text>
      )}
      {stages.map((stage) => (
        <View key={stage.stage} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ flex: 1, color: colors.foreground }}>
              {stage.stage}
              {stage.count > 1 ? ` ×${stage.count}` : ''}
            </Text>
            <Text style={{ color: colors.foreground, fontVariant: ['tabular-nums'] }}>
              {Math.round(stage.ms)} ms
            </Text>
          </View>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.border }}>
            <View
              style={{
                height: 4,
                borderRadius: 2,
                width: `${(stage.ms / longest) * 100}%`,
                backgroundColor: colors.primary,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
