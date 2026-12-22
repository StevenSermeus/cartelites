import { useEffect, useRef } from 'react';
import { Animated, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { AlertCircle, RotateCcw, X } from 'lucide-react-native';
import type { ScanJob } from './useScanQueue';
import { MarketPricePanel } from '../stock/MarketPricePanel';
import {
  canonicalCardmarketFinish,
} from '../../../../../packages/domain/src/cardmarketLinks';
import { scanMarketReferenceCondition } from '../../../../../packages/domain/src/marketAutoPrice';

const CHIP = {
  height: 84,
  minWidth: 250,
  maxWidth: 300,
  borderRadius: 18,
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.28)',
  backgroundColor: 'rgba(0,0,0,0.55)',
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 12,
  paddingHorizontal: 12,
};
const THUMB = { width: 44, height: 62, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.12)' };

function SkeletonChip() {
  const pulse = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.8, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const shade = { opacity: pulse };
  const bar = (width: number | `${number}%`) => (
    <Animated.View
      style={[{ height: 10, width, borderRadius: 5, backgroundColor: '#ffffff' }, shade]}
    />
  );
  return (
    <View
      style={[CHIP, { width: 260 }]}
      accessibilityLabel="Reconnaissance en cours"
      accessibilityRole="progressbar"
    >
      <Animated.View style={[THUMB, { backgroundColor: '#ffffff' }, shade]} />
      <View style={{ flex: 1, gap: 8 }}>
        {bar('90%')}
        {bar('65%')}
        {bar('35%')}
      </View>
    </View>
  );
}

function MessageChip({
  photoUri,
  message,
  onRetry,
  onRemove,
}: {
  photoUri: string;
  message: string;
  onRetry?: () => void;
  onRemove: () => void;
}) {
  return (
    <View style={CHIP}>
      <Image source={{ uri: photoUri }} resizeMode="cover" style={THUMB} />
      <AlertCircle size={18} color="#ffffff" />
      <Text numberOfLines={3} style={{ flex: 1, color: '#ffffff', fontSize: 13 }}>
        {message}
      </Text>
      {onRetry && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Relancer"
          onPress={onRetry}
          hitSlop={8}
        >
          <RotateCcw size={20} color="#ffffff" />
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Retirer cette photo"
        onPress={onRemove}
        hitSlop={8}
      >
        <X size={20} color="#ffffff" />
      </Pressable>
    </View>
  );
}

/** Bottom strip of the camera screen: newest first, one chip per recognized card. */
export function ScanCarousel({
  jobs,
  onOpen,
  onRetry,
  onRemove,
}: {
  jobs: ScanJob[];
  onOpen: () => void;
  onRetry: (id: number) => void;
  onRemove: (id: number) => void;
}) {
  if (!jobs.length) return null;
  const latestRecognizedJob = [...jobs].reverse().find((job) => !!job.result?.cards.length);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}
    >
      {[...jobs].reverse().flatMap((job) => {
        if (job.status === 'queued' || job.status === 'running')
          return [<SkeletonChip key={job.id} />];
        if (job.status === 'error')
          return [
            <MessageChip
              key={job.id}
              photoUri={job.photo.uri}
              message={job.error ?? 'La reconnaissance a échoué.'}
              onRetry={() => onRetry(job.id)}
              onRemove={() => onRemove(job.id)}
            />,
          ];
        const cards = job.result?.cards ?? [];
        if (!cards.length)
          return [
            <MessageChip
              key={job.id}
              photoUri={job.photo.uri}
              message="Aucune carte détectée · reprenez une photo nette, sans reflet"
              onRemove={() => onRemove(job.id)}
            />,
          ];
        return cards.map((card, index) => {
          const topCandidate = card.candidates[0];
          const top = topCandidate?.card;
          const language = top?.reference.printedLanguage;
          const showPrice = job.id === latestRecognizedJob?.id && index === 0 && !!top;
          return (
            <Pressable
              key={`${job.id}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Vérifier ${top?.name ?? 'la carte'}`}
              onPress={onOpen}
              style={[CHIP, showPrice && { height: 104 }]}
            >
              <Image
                source={{ uri: top?.image ?? job.photo.uri }}
                resizeMode="cover"
                style={THUMB}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={{ color: '#ffffff', fontWeight: '700' }}>
                  {top?.name ?? 'Carte inconnue'}
                </Text>
                <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13 }}>
                  {[top?.setName, top?.printedNumber, language?.toUpperCase()]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <Text style={{ color: '#ffd166', fontSize: 13, fontWeight: '600' }}>
                  {card.quality === 'back' ? 'Dos de carte' : 'À confirmer'}
                </Text>
                {showPrice && top && (
                  <MarketPricePanel
                    name={top.name}
                    identifier={top.printedNumber}
                    series={top.setName}
                    language={top.reference.printedLanguage}
                    catalogueReference={top.reference}
                    productType="card"
                    tcg="pokemon"
                    defaultFinish={canonicalCardmarketFinish(topCandidate?.finish) ?? undefined}
                    autoPrice={{ condition: scanMarketReferenceCondition }}
                    compact
                  />
                )}
              </View>
            </Pressable>
          );
        });
      })}
    </ScrollView>
  );
}
