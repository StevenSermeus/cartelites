import assert from 'node:assert/strict';
import test from 'node:test';
import { cutePokemon, popularPokemon, pokemonPopularityBonus as bonus } from '../src/pokemonPopularity';
import { catalogueRecommendationScore as score } from '../src/catalogueRanking';

test('curated dataset contains 60 unique vote entries in descending order and 15 extra cute picks', () => {
  assert.equal(popularPokemon.length, 60);
  assert.equal(new Set(popularPokemon.map(([fr]) => fr)).size, 60);
  assert.equal(new Set([...popularPokemon, ...cutePokemon].map(([fr]) => fr)).size, 75);
  for (let i = 1; i < popularPokemon.length; i++) assert.ok(popularPokemon[i - 1][2] >= popularPokemon[i][2]);
  for (const [fr, en] of [...popularPokemon, ...cutePokemon]) {
    assert.ok(bonus({ name: fr }) > 0);
    assert.equal(bonus({ name: fr }), bonus({ name: en }));
  }
});

test('matches French/English card names, accents and suffixes without partial-name boosts', () => {
  assert.equal(bonus({ name: 'Méga-Dracaufeu ex' }), 24);
  assert.equal(bonus({ name: 'Amphinobi-ex' }), bonus({ name: 'Greninja ex' }));
  assert.equal(bonus({ name: 'ÉVOLI AR 123/456' }), 20);
  assert.equal(bonus({ name: 'Goupix d’Alola' }), 16);
  for (const name of ['Mewtwox', 'Pikachus', 'Draco', 'Inconnu']) assert.equal(bonus({ name }), 0);
  assert.equal(bonus({ name: 'Pikachu', tcg: 'riftbound' }), 0);
  assert.equal(bonus({ name: 'Coffret Pikachu', productType: 'sealed' }), 0);
  assert.equal(bonus({ name: 'Pikachu & Dracaufeu' }), 24);
});

test('popularity lifts comparable cards while affordability, AR and aging retain influence', () => {
  const now=200*86400000;
  const card={name:'Inconnu',stockedAt:now,salePriceCents:2000,productType:'card',tcg:'pokemon'};
  assert.ok(score({...card,name:'Pikachu'},now)>score(card,now));
  assert.ok(score({...card,variant:'AR'},now)>score({...card,name:'Dracaufeu'},now));
  assert.ok(score({...card,variant:'AR'},now)>score({...card,name:'Dracaufeu',variant:'AR',salePriceCents:20000},now));
  assert.ok(score({...card,stockedAt:now-150*86400000},now)>score({...card,name:'Dracaufeu',variant:'AR'},now));
});
