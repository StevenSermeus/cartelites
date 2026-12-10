import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInitOptions } from '../scripts/catalog/init';

test('initializer defaults to both games and supports either game in both import modes', () => {
  assert.deepEqual(parseInitOptions([]), { native: false, games: ['pokemon', 'riftbound'] });
  assert.deepEqual(parseInitOptions(['--native']), { native: true, games: ['pokemon', 'riftbound'] });
  for (const game of ['pokemon', 'riftbound']) {
    assert.deepEqual(parseInitOptions(['--game', game]), { native: false, games: [game] });
    assert.deepEqual(parseInitOptions(['--native', '--game', game]), { native: true, games: [game] });
    assert.deepEqual(parseInitOptions(['--game=' + game, '--native']), { native: true, games: [game] });
  }
});
test('initializer rejects invalid, missing, duplicate and unknown options before any import', () => {
  for (const args of [['--game'], ['--game', 'other'], ['--game='], ['--games', 'pokemon'], ['--game', 'pokemon', '--game', 'riftbound'], ['--game', '--native'], ['--native', '--native']]) {
    assert.throws(() => parseInitOptions(args), /Usage:/);
  }
});
