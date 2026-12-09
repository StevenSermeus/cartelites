import { Pressable, Text } from 'react-native';
import type { Attachment } from '../../data/apiRepository';
import { useTheme } from '../../theme/useFeatureTheme';
import { ItemThumbnail } from './ItemThumbnail';

/** Private photos are loaded through the authenticated session, never a public URL. */
export function AttachmentTile({ file, onPress, disabled = false }: {
  file: Attachment;
  onPress(): void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const image = file.contentType?.startsWith('image/') ||
    (!file.contentType && /\.(jpe?g|png|webp|heic|avif)$/i.test(file.filename));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={image ? 'Ouvrir la photo' : `Ouvrir ${file.filename}`}
      disabled={disabled} onPress={onPress} style={{ minHeight: 48, paddingVertical: 8 }}>
      {image ? <ItemThumbnail item={{ _id: file._id, name: 'la pièce jointe', photos: [file] }}
        style={{ width: '100%', height: 190, borderRadius: 12 }} /> :
        <Text style={{ color: colors.accent }}>{file.filename}</Text>}
    </Pressable>
  );
}
