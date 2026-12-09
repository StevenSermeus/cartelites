/** TCGDex returns an asset base, not an image file. Never infer a card from its name. */
export function catalogueImageSources(
  image: string | undefined,
  quality: 'low' | 'high' = 'low',
): string[] {
  if (!image) return [];
  let url: URL;
  try {
    url = new URL(image);
  } catch {
    return [];
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return [];
  if (url.hostname !== 'assets.tcgdex.net') return [image];
  const base = url.pathname.replace(/\/(?:low|high)\.(?:webp|png|jpg)\/?$/, '').replace(/\/$/, '');
  return ['webp', 'png'].map((extension) => {
    const source = new URL(url);
    source.pathname = `${base}/${quality}.${extension}`;
    return source.href;
  });
}
