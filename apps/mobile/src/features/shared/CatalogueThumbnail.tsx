import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';

export function CatalogueThumbnail({ image, name }: { image?: string; name: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const uri = catalogueImageSources(image).find((url) => !failed.includes(url));
  return uri ? (
    <Image source={{ uri }} accessibilityLabel={name} resizeMode="contain"
      style={{ width: 58, height: 80 }}
      onError={() => setFailed((previous) => [...previous, uri])} />
  ) : (
    <View style={{ width: 58, height: 80, justifyContent: 'center' }}>
      <Text style={{ fontSize: 11 }}>Sans visuel</Text>
    </View>
  );
}
