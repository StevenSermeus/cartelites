import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';
import { usePalette } from '../../theme/usePalette';

export function CatalogueThumbnail({
  image,
  name,
  size = 'regular',
}: {
  image?: string;
  name: string;
  size?: 'small' | 'regular' | 'large';
}) {
  const [failed, setFailed] = useState<string[]>([]),
    colors = usePalette();
  const uri = catalogueImageSources(image).find((url) => !failed.includes(url));
  const box = {
    small: { width: 40, height: 56 },
    regular: { width: 58, height: 80 },
    large: { width: 110, height: 153 },
  }[size];
  return uri ? (
    <Image
      source={{ uri }}
      accessibilityLabel={name}
      resizeMode="contain"
      style={{ ...box, borderRadius: size === 'small' ? 4 : 6 }}
      onError={() => setFailed((previous) => [...previous, uri])}
    />
  ) : (
    <View
      style={{
        ...box,
        borderRadius: 6,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: colors.selected,
      }}
    >
      <Text
        style={{ fontSize: size === 'small' ? 9 : 11, color: colors.muted, textAlign: 'center' }}
      >
        Sans visuel
      </Text>
    </View>
  );
}
