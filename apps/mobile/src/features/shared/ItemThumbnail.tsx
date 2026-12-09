import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';
import { ImageIcon } from 'lucide-react-native';
import { useTheme } from '../../theme/useFeatureTheme';
import { useEffect, useState } from 'react';
import { Image, Text, View, type ImageStyle, type StyleProp } from 'react-native';
import { getApiBaseUrl, instanceFetch } from '../../auth/session';
import type { Item } from '../../data/apiRepository';
import { loadItemPhoto, photoDataUrl } from '../../data/itemPhoto';

export function ItemThumbnail({
  item,
  style,
  showSource = false,
}: {
  showSource?: boolean;
  item: Pick<Item, '_id' | 'name' | 'catalogueImageUrl'> & {
    photos?: { _id: string; filename: string; contentType?: string }[];
  };
  style: StyleProp<ImageStyle>;
}) {
  const { colors } = useTheme();
  const base = getApiBaseUrl();
  const photoKey = JSON.stringify(item.photos ?? []);
  const identity = `${base}:${item._id}:${photoKey}`;
  const [loaded, setLoaded] = useState<{ identity: string; uri: string } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    setLoaded(null);
    setFailed([]);
    void loadItemPhoto(JSON.parse(photoKey), async (path) => {
      // Fetch through the session layer: credentials never reach catalogue hosts.
      const response = await instanceFetch(path, {}, true);
      return photoDataUrl(response);
    }).then((uri) => {
      if (active && uri && base === getApiBaseUrl()) setLoaded({ identity, uri });
    });
    return () => {
      active = false;
    };
  }, [base, identity, photoKey]);
  const personal = loaded?.identity === identity ? loaded.uri : undefined;
  const uri = [personal, ...catalogueImageSources(item.catalogueImageUrl)].find(
    (source) => source && !failed.includes(source),
  );
  const visual = uri ? (
    <Image
      accessibilityLabel={`${uri === personal ? 'Photo' : 'Illustration de référence'} de ${item.name}`}
      source={{ uri }}
      style={style}
      resizeMode="contain"
      onError={() => setFailed((previous) => [...previous, uri])}
    />
  ) : (
    <View
      accessible
      accessibilityLabel={`Photo indisponible pour ${item.name}`}
      style={[
        style,
        {
          backgroundColor: colors.raised,
          borderRadius: 10,
          alignItems: 'center',
          justifyContent: 'center',
        },
      ]}
    >
      <ImageIcon size={26} color={colors.secondary} />
    </View>
  );
  if (!showSource) return visual;
  return (
    <View style={{ gap: 8 }}>
      {visual}
      {!!uri && (
        <Text style={{ color: colors.secondary, fontSize: 12, lineHeight: 18 }}>
          {uri === personal
            ? 'Photo de l’article'
            : 'Illustration du catalogue · ne montre pas l’état réel de cet article.'}
        </Text>
      )}
    </View>
  );
}
