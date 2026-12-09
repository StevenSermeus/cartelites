export type PreviewPoint = readonly [number, number];
export type PreviewQuad = readonly [PreviewPoint, PreviewPoint, PreviewPoint, PreviewPoint];
/** Native coordinates already include preview crop and orientation. Preserve their order and space. */
export function previewQuad(value: unknown): PreviewQuad | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const points: PreviewPoint[] = [];
  for (const point of value) {
    if (
      !Array.isArray(point) ||
      point.length !== 2 ||
      point.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1)
    )
      return null;
    points.push([point[0], point[1]]);
  }
  let direction = 0;
  let doubleArea = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i],
      b = points[(i + 1) % 4],
      c = points[(i + 2) % 4];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-7 || (direction && Math.sign(cross) !== direction)) return null;
    direction = Math.sign(cross);
    doubleArea += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(doubleArea) < 1e-5) return null;
  return points as unknown as PreviewQuad;
}
