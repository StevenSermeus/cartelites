import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Pdf from 'react-native-pdf';
import { labelLogo } from '../../../../../branding/labelLogoData';
import { createLabelPdf } from '../../../../../packages/domain/src/labelPdf';
import { labelPaper, type LabelFormat } from '../../../../../packages/domain/src/labelLayout';
import { formatLabelPrice } from '../../../../../packages/domain/src/cardLabels';
import { publicSiteUrl, type LabelJob } from '../../data/cardLabels';
import { useTheme } from '../../theme/useFeatureTheme';

/** Render the actual PDF generator, including its font metrics, QR and monochrome logo. */
export function LabelPreview({
  job,
  withLogo,
  format,
}: {
  job: LabelJob;
  withLogo: boolean;
  format: LabelFormat;
}) {
  const { colors } = useTheme();
  const [origin, setOrigin] = useState<string | null>(null);
  const [originError, setOriginError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [band, setBand] = useState(0);
  const [renderError, setRenderError] = useState(false);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (format !== 'full') return;
    let active = true;
    setOriginError(false);
    void publicSiteUrl().then(
      (value) => {
        if (active) setOrigin(value);
      },
      () => {
        if (active) setOriginError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [format, retry]);
  const total = Math.ceil(job.entries.length / 2);
  const current = Math.min(band, total - 1);
  const preview = useMemo(() => {
    if (format === 'full' && origin === null) return null;
    try {
      const { pdf } = createLabelPdf(
        job.entries.slice(current * 2, current * 2 + 2),
        origin ?? '',
        withLogo ? labelLogo : null,
        format,
      );
      // createLabelPdf emits ASCII (all text glyphs are hex encoded).
      return { source: { uri: `data:application/pdf;base64,${btoa(pdf)}`, cache: false } };
    } catch {
      return { error: true };
    }
  }, [job.entries, current, origin, withLogo, format]);
  useEffect(() => setRenderError(false), [preview]);
  const failed = (format === 'full' && originError) || preview?.error || renderError;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>
        Aperçu de l’étiquette
      </Text>
      <Text style={{ color: colors.secondary }}>
        Bande {current + 1} sur {total} · 62 × 20 mm · aperçu agrandi
      </Text>
      {failed ? (
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>
            Aperçu indisponible pour le moment.
          </Text>
          {originError && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setRetry((value) => value + 1)}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ color: colors.primary }}>Réessayer l’aperçu</Text>
            </Pressable>
          )}
        </View>
      ) : preview?.source ? (
        <View
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          style={{
            width: '100%',
            aspectRatio: labelPaper.stripWidth / labelPaper.stripHeight,
            backgroundColor: '#ffffff',
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          {width > 0 && (
            <Pdf
              key={preview.source.uri}
              source={preview.source}
              style={{
                width: width - 2,
                height: ((width - 2) * labelPaper.stripHeight) / labelPaper.stripWidth,
                backgroundColor: '#ffffff',
              }}
              trustAllCerts={false}
              fitPolicy={0}
              spacing={0}
              singlePage
              scrollEnabled={false}
              onError={() => setRenderError(true)}
            />
          )}
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel="Chargement de l’aperçu" />
      )}
      {job.entries.slice(current * 2, current * 2 + 2).map((entry, side) => (
        <Text key={entry.itemId} style={{ color: colors.secondary }}>
          {side ? 'Droite' : 'Gauche'} · {entry.name} · {formatLabelPrice(entry.priceCents)} ·{' '}
          {entry.condition}
          {entry.identifier ? ` · N° ${entry.identifier}` : ''} · Réf. {entry.publicId}
        </Text>
      ))}
      {total > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          {(['previous', 'next'] as const).map((direction) => {
            const disabled = direction === 'previous' ? current === 0 : current === total - 1;
            return (
              <Pressable
                key={direction}
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => setBand(current + (direction === 'previous' ? -1 : 1))}
                style={{ minHeight: 44, justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
              >
                <Text style={{ color: colors.primary }}>
                  {direction === 'previous' ? '‹ Bande précédente' : 'Bande suivante ›'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
