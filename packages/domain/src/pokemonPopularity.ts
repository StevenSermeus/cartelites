/** Historical fan vote, not card sales: https://pokemon2020.pokemon.com/fr-fr/
 * Top 60 reconstructed by sorting the published regional results by votes.
 * FR/EN aliases are explicit: do not infer popularity from substrings (Mew/Mewtwo).
 */
export const popularPokemon = [
  ['Amphinobi', 'Greninja', 140559],
  ['Lucario', 'Lucario', 102259],
  ['Mimiqui', 'Mimikyu', 99077],
  ['Dracaufeu', 'Charizard', 93968],
  ['Noctali', 'Umbreon', 67062],
  ['Nymphali', 'Sylveon', 66029],
  ['Carchacrok', 'Garchomp', 61877],
  ['Rayquaza', 'Rayquaza', 60939],
  ['Gardevoir', 'Gardevoir', 60596],
  ['Ectoplasma', 'Gengar', 60214],
  ['Lanssorien', 'Dragapult', 57973],
  ['Tyranocif', 'Tyranitar', 56834],
  ['Bulbizarre', 'Bulbasaur', 56015],
  ['Salarsen', 'Toxtricity', 55032],
  ['Lugia', 'Lugia', 53268],
  ['Brindibou', 'Rowlet', 52367],
  ['Exagide', 'Aegislash', 51517],
  ['Lugulabre', 'Chandelure', 50943],
  ['Pikachu', 'Pikachu', 48060],
  ['Évoli', 'Eevee', 47762],
  ['Luxray', 'Luxray', 46032],
  ['Archéduc', 'Decidueye', 44011],
  ['Zoroark', 'Zoroark', 43782],
  ['Lougaroc', 'Lycanroc', 42792],
  ['Corvaillus', 'Corviknight', 41711],
  ['Libégon', 'Flygon', 41420],
  ['Trioxhydre', 'Hydreigon', 40054],
  ['Jungko', 'Sceptile', 38724],
  ['Braségali', 'Blaziken', 38307],
  ['Frissonille', 'Snom', 38034],
  ['Gobou', 'Mudkip', 36920],
  ['Dracolosse', 'Dragonite', 36873],
  ['Mew', 'Mew', 36266],
  ['Metalosse', 'Metagross', 35631],
  ['Typhlosion', 'Typhlosion', 35184],
  ['Bruyverne', 'Noivern', 34795],
  ['Cizayox', 'Scizor', 34691],
  ['Tiplouf', 'Piplup', 34680],
  ['Mewtwo', 'Mewtwo', 34585],
  ['Simiabraz', 'Infernape', 33267],
  ['Pharamp', 'Ampharos', 32009],
  ['Zeraora', 'Zeraora', 31691],
  ['Charmilly', 'Alcremie', 30612],
  ['Darkrai', 'Darkrai', 30544],
  ['Muplodocus', 'Goodra', 30209],
  ['Mentali', 'Espeon', 30052],
  ['Félinferno', 'Incineroar', 29925],
  ['Arcanin', 'Arcanine', 29795],
  ['Jirachi', 'Jirachi', 29611],
  ['Héricendre', 'Cyndaquil', 28332],
  ['Milobellus', 'Milotic', 28295],
  ['Absol', 'Absol', 27781],
  ['Sarmuraï', 'Golisopod', 26975],
  ['Pyobut', 'Cinderace', 26892],
  ['Laggron', 'Swampert', 26540],
  ['Suicune', 'Suicune', 26277],
  ['Givrali', 'Glaceon', 26161],
  ['Zacian', 'Zacian', 26158],
  ['Oratoria', 'Primarina', 25953],
  ['Voltoutou', 'Yamper', 25695],
] as const;

/** Editorial cute picks, deliberately separate from the historical vote. */
export const cutePokemon = [
  ['Goupix', 'Vulpix'], ['Togepi', 'Togepi'], ['Rondoudou', 'Jigglypuff'],
  ['Pichu', 'Pichu'], ['Carapuce', 'Squirtle'], ['Salamèche', 'Charmander'],
  ['Psykokwak', 'Psyduck'], ['Ronflex', 'Snorlax'], ['Moumouton', 'Wooloo'],
  ['Dedenne', 'Dedenne'], ['Rocabot', 'Rockruff'], ['Shaymin', 'Shaymin'],
  ['Mucuscule', 'Goomy'], ['Chinchidou', 'Minccino'], ['Flamiaou', 'Litten'],
] as const;

const normalizeName = (name: string) => name.normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const bonuses = new Map<string, number>();
for (const [index, [fr, en]] of popularPokemon.entries()) {
  const bonus = index < 10 ? 24 : index < 30 ? 20 : 16;
  for (const name of [fr, en]) bonuses.set(normalizeName(name), bonus);
}
for (const names of cutePokemon) {
  for (const name of names) bonuses.set(normalizeName(name), Math.max(16, bonuses.get(normalizeName(name)) ?? 0));
}

/** Max, never sum: multi-Pokémon cards do not accumulate extra boosts. */
export function pokemonPopularityBonus(item: {name: string; productType?: string; tcg?: string}): number {
  if ((item.productType && item.productType !== 'card') || (item.tcg && item.tcg !== 'pokemon')) return 0;
  const tokens = normalizeName(item.name).split(' ');
  return tokens.reduce((bonus, token) => Math.max(bonus, bonuses.get(token) ?? 0), 0);
}
