import { useEffect, useRef, useState } from 'react';
import { type CatalogRecord, catalogImage } from '../../../../../packages/domain/src/localCatalog';
import { catalog } from '../../catalogClient';

/** Covers use only cards from the selected, published catalogue. */
export function CatalogCover({
  item,
  kind,
  index,
  version,
  onOpen,
}: {
  item: CatalogRecord;
  kind: 'series' | 'sets';
  index: number;
  version?: string;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [images, setImages] = useState<string[]>([]);
  const [logoFailed, setLogoFailed] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new published version must refresh the preview even when its IDs are unchanged.
  useEffect(() => {
    let active = true;
    setImages([]);
    setLogoFailed(false);
    const load = async () => {
      try {
        const set =
          kind === 'sets'
            ? { id: item.id }
            : (
                await catalog.browse('sets', {
                  gameId: item.gameId,
                  language: item.language,
                  seriesId: item.id,
                  size: 1,
                })
              ).items[0];
        if (!set || !active) return;
        const page = await catalog.search({
          gameId: item.gameId,
          language: item.language,
          setId: set.id,
          size: 3,
        });
        if (active)
          setImages(
            page.items
              .map((card) => catalogImage(card, 480) ?? catalogImage(card))
              .filter((url): url is string => Boolean(url)),
          );
      } catch {
        /* A missing preview never prevents browsing the catalogue. */
      }
    };
    if (typeof IntersectionObserver === 'undefined') {
      void load();
      return () => {
        active = false;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: '120px' },
    );
    if (ref.current) observer.observe(ref.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [item.id, item.gameId, item.language, kind, version]);
  const hasLogo = Boolean(item.logoUrl && !logoFailed);
  return (
    <button
      ref={ref}
      type="button"
      className={`catalog-cover catalog-cover-${kind}`}
      data-logo={hasLogo || undefined}
      onClick={onOpen}
      aria-label={`${kind === 'series' ? 'Explorer' : 'Voir les cartes de'} ${item.name}`}
    >
      {kind === 'series' && (
        <span className="catalog-cover-index">
          {String(index + 1).padStart(2, '0')} / COLLECTION
        </span>
      )}
      {hasLogo && (
        <img
          className="catalog-cover-logo"
          src={item.logoUrl}
          alt=""
          loading="lazy"
          onError={() => setLogoFailed(true)}
        />
      )}
      {images.length > 0 ? (
        <span className="catalog-cover-fan" aria-hidden="true">
          {images.map((url, position) => (
            <img
              key={url}
              src={url}
              alt=""
              loading="lazy"
              data-position={position}
              onError={(event) => {
                event.currentTarget.style.visibility = 'hidden';
              }}
            />
          ))}
        </span>
      ) : (
        !hasLogo && (
          <span className="catalog-cover-placeholder" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        )
      )}
      {kind === 'series' && (
        <span className="catalog-cover-arrow" aria-hidden="true">
          ↗
        </span>
      )}
    </button>
  );
}
