import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogueGrades, matchesCatalogueGrade } from '../src/catalogueFilters';
test('catalogue offers half-point grades from 1 to 10 and authenticated A', () => {
  assert.equal(catalogueGrades.length, 20);
  assert.equal(catalogueGrades[0], '1');
  assert.equal(catalogueGrades[18], '10');
  assert.equal(catalogueGrades[19], 'A');
  assert.ok(catalogueGrades.includes('9.5'));
  assert.ok(!catalogueGrades.includes('0.5'));
});
test('grade filters distinguish whole, half grades and authentication', () => {
  assert.equal(matchesCatalogueGrade('10', '1'), false);
  assert.equal(matchesCatalogueGrade('9.5', '9'), false);
  assert.equal(matchesCatalogueGrade('9,5', '9.5'), true);
  assert.equal(matchesCatalogueGrade(' A ', 'a'), true);
  assert.equal(matchesCatalogueGrade(undefined, 'A'), false);
  assert.equal(matchesCatalogueGrade(undefined, ''), true);
});
