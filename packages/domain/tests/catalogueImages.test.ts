import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogueImageSources } from '../src/catalogueImages';

test('TCGDex base and stored thumbnails resolve the same exact edition at the requested quality', () => {
  const base = 'https://assets.tcgdex.net/fr/sv/sv03.5/006';
  assert.deepEqual(catalogueImageSources(base), [`${base}/low.webp`, `${base}/low.png`]);
  assert.deepEqual(catalogueImageSources(`${base}/low.webp`, 'high'), [
    `${base}/high.webp`,
    `${base}/high.png`,
  ]);
  assert.deepEqual(catalogueImageSources(`${base}/high.png`, 'high'), [
    `${base}/high.webp`,
    `${base}/high.png`,
  ]);
});

test('no invented image for missing artwork; photos and other providers keep their exact URL', () => {
  assert.deepEqual(catalogueImageSources(undefined), []);
  assert.deepEqual(catalogueImageSources('javascript:alert(1)'), []);
  const image = 'https://shop.example/attachments/photo/download?size=thumbnail';
  assert.deepEqual(catalogueImageSources(image, 'high'), [image]);
  const other = 'https://assets.tcgdex.net.example/photo.png';
  assert.deepEqual(catalogueImageSources(other), [other]);
});
