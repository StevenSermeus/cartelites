import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';
import { ImageIcon as FiImage } from 'lucide-react';
import { useState } from 'react';
type Photo = { _id: string; filename: string; contentType?: string };
export function ItemThumbnail({
  name,
  catalogueImageUrl,
  photos,
  apiBase,
}: {
  name: string;
  catalogueImageUrl?: string;
  photos?: Photo[];
  apiBase: string;
}) {
  const sources = [
    ...(photos ?? [])
      .filter(
        (photo) =>
          photo.contentType?.startsWith('image/') ||
          /\.(jpe?g|png|webp|heic|avif)$/i.test(photo.filename),
      )
      .map(
        (photo) =>
          `${apiBase}/attachments/${encodeURIComponent(photo._id)}/download?size=thumbnail`,
      ),
    ...catalogueImageSources(catalogueImageUrl),
  ];
  const [failed, setFailed] = useState<string[]>([]);
  const src = sources.find((source) => !failed.includes(source));
  return (
    <div className="item-thumbnail">
      {src ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={() => setFailed((previous) => [...previous, src])}
        />
      ) : (
        <span role="img" aria-label={`Photo indisponible : ${name}`}>
          <FiImage aria-hidden="true" focusable="false" />
          <small>Sans photo</small>
        </span>
      )}
    </div>
  );
}
