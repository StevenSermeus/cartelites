import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog';

/** Selection follows the photo identity when realtime updates reorder or remove photos. */
export function ProductGallery({
  name,
  images,
  referenceImages = [],
  publicView = false,
}: {
  name: string;
  images: string[];
  referenceImages?: string[];
  publicView?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const sourceFor = (url: string) =>
    catalogueImageSources(url, 'high').find((source) => !failed.has(source));
  const preferred = selected && images.includes(selected) ? selected : images[0];
  const current =
    preferred && sourceFor(preferred) ? preferred : images.find((url) => sourceFor(url));
  const source = current ? sourceFor(current) : undefined;
  const index = current ? images.indexOf(current) : -1;
  const move = (direction: number) => {
    if (images.length) setSelected(images[(index + direction + images.length) % images.length]);
  };
  const picture = () =>
    source ? (
      <img
        key={source}
        src={source}
        alt={`${name}, vue ${index + 1}`}
        onError={() => setFailed((previous) => new Set(previous).add(source))}
      />
    ) : (
      <span>Image indisponible</span>
    );

  return (
    <div className="product-gallery">
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            className="product-gallery-main product-gallery-open"
            aria-label={`Agrandir l’image de ${name}`}
            disabled={!current}
          >
            {picture()}
            {current && <span className="product-gallery-hint">Agrandir</span>}
          </button>
        </DialogTrigger>
        <DialogContent
          className={
            publicView ? 'product-photo-dialog public-product-photo-dialog' : 'product-photo-dialog'
          }
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              move(event.key === 'ArrowLeft' ? -1 : 1);
            }
          }}
        >
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>
            {current && referenceImages.includes(current)
              ? 'Illustration de référence du catalogue ; elle ne montre pas l’état de cet exemplaire.'
              : 'Photo de cet exemplaire.'}
            {images.length > 1 ? ' Utilisez les flèches pour changer de vue.' : ''}
          </DialogDescription>
          <div className="product-photo-enlarged">{picture()}</div>
          <div className="product-photo-navigation">
            {images.length > 1 && (
              <Button
                variant="secondary"
                disabled={images.length < 2}
                onClick={() => move(-1)}
                aria-label="Image précédente"
              >
                ←
              </Button>
            )}
            <span role="status">
              {images.length
                ? `Image ${index + 1} sur ${images.length}`
                : 'Aucune image disponible'}
            </span>
            {images.length > 1 && (
              <Button
                variant="secondary"
                disabled={images.length < 2}
                onClick={() => move(1)}
                aria-label="Image suivante"
              >
                →
              </Button>
            )}
          </div>
          {failed.size > 0 && (
            <Button variant="secondary" onClick={() => setFailed(new Set())}>
              Réessayer de charger l’image
            </Button>
          )}
        </DialogContent>
      </Dialog>
      {current && referenceImages.includes(current) && (
        <p className="gallery-reference-note">
          {current.includes('tcgdex.net')
            ? 'Illustration de référence TCGDex'
            : 'Illustration du catalogue'}{' '}
          · ne montre pas l’état de cet exemplaire.
        </p>
      )}
      {images.length > 1 && (
        <div className="product-gallery-thumbs" role="group" aria-label="Images du produit">
          {images.map((url, position) => (
            <Button
              key={url}
              variant={url === current ? 'default' : 'secondary'}
              aria-pressed={url === current}
              aria-label={`Afficher l’image ${position + 1}`}
              onClick={() => setSelected(url)}
            >
              {position + 1}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
