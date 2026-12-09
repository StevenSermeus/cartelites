import assert from 'node:assert/strict';
import test from 'node:test';
import { commitSearchQuery } from '../src/lib/searchQuery';

test('a delayed search respects a reset made after the search was scheduled', () => {
  let current = new URLSearchParams('gradingCompany=PCA&gradingGrade=9.5&min=30&max=117');
  const delayed = () => commitSearchQuery('zzzznomatch', () => current, next => { current = next; });
  current = new URLSearchParams();
  delayed();
  assert.equal(current.toString(), 'q=zzzznomatch');
});
test('pending search preserves newer filters, and clearing removes only the query', () => {
  let current = new URLSearchParams('q=old');
  const delayed = () => commitSearchQuery('mew', () => current, next => { current = next; });
  current = new URLSearchParams('q=old&series=Celebrations&size=24');
  delayed();
  assert.equal(current.get('series'), 'Celebrations');
  assert.equal(current.get('q'), 'mew');
  commitSearchQuery('', () => current, next => { current = next; });
  assert.equal(current.has('q'), false);
  assert.equal(current.get('size'), '24');
  assert.equal(current.get('series'), 'Celebrations');
});
