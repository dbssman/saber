/* Node tests for the typed-answer matcher v3: accents, typos, synonyms,
   aliases, word order, articles, plurals, numeric formats and harsh
   real-world accept/reject cases in English and Spanish.
   Run: node tests/matcher.test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, '..', 'public', 'logic.js'));
const D = require(path.join(__dirname, '..', 'public', 'questions.js'));

const byId = (id) => D.rarity.find((x) => x.id === id);
const mission = D.rarity.find((x) => x.id === 'rar-draft-4fa44064');
const pixar = D.rarity.find((x) => x.prompt.en.includes('Pixar'));
const oscar = D.rarity.find((x) => x.id === 'rar-draft-46c776ab');
const spainSites = D.rarity.find((x) => x.id === 'rar-draft-f2543aab');

function accepts(prompt, input, enFragment) {
  const m = L.matchRarity(prompt, input);
  assert.ok(m, 'expected accept: ' + JSON.stringify(input));
  assert.ok(m.score >= L.ACCEPT_MIN, JSON.stringify(input) + ' score below threshold');
  if (enFragment) {
    assert.ok(m.answer.en.indexOf(enFragment) !== -1,
      JSON.stringify(input) + ' -> ' + m.answer.en + ' (expected ~' + enFragment + ')');
  }
  return m;
}

function rejects(prompt, input) {
  assert.strictEqual(L.matchRarity(prompt, input), null,
    'expected reject: ' + JSON.stringify(input));
}

/* ---------- accents, diacritics, case, special Latin letters ---------- */
accepts(byId('rar-06'), 'MÉXICO', 'Mexico');
accepts(byId('rar-06'), 'méjico', 'Mexico'); // common variant spelling, one edit from México
accepts(byId('rar-06'), 'ESPANA', 'Spain');
accepts(byId('rar-06'), 'España', 'Spain');
accepts(byId('rar-06'), '  espana  ', 'Spain');
accepts(byId('rar-02'), 'Cataluña', 'Catalonia');
accepts(byId('rar-02'), 'CATALUNYA', 'Catalonia');
accepts(byId('rar-05'), 'Violín', 'Violin');
accepts(byId('rar-05'), 'violin', 'Violin');
accepts(byId('rar-05'), 'BODHRÁN', 'Bodhrán');
accepts(byId('rar-05'), 'bodhran', 'Bodhrán');
accepts(byId('rar-07'), 'Plutón', 'Pluto');
accepts(byId('rar-07'), 'pluton', 'Pluto');
accepts(byId('rar-03'), 'Neón', 'Neon');
accepts(byId('rar-03'), 'Neon', 'Neon');
accepts(spainSites, 'Sagrada Família', 'Sagrada Família');
accepts(spainSites, 'Sagrada Familia', 'Sagrada Família');
assert.strictEqual(L.normalizeText('København'), 'kobenhavn');
assert.strictEqual(L.normalizeText('Łódź'), 'lodz');
assert.strictEqual(L.normalizeText('Zürich'), 'zurich');
console.log('ok matcher: accents/diacritics/case');

/* ---------- articles, fillers, punctuation, word order ---------- */
accepts(byId('rar-02'), 'rioja', 'La Rioja');
accepts(byId('rar-02'), 'la rioja', 'La Rioja');
accepts(byId('rar-04'), 'the post', 'The Post');
accepts(byId('rar-04'), 'post', 'The Post');
accepts(byId('rar-06'), 'salvador', 'El Salvador');
accepts(byId('rar-06'), 'el salvador', 'El Salvador');
accepts(byId('rar-06'), 'dominicana republica', 'Dominican Republic');
accepts(byId('rar-06'), 'Republica Dominicana', 'Dominican Republic');
accepts(byId('rar-02'), 'leon castilla', 'Castile and León');
accepts(byId('rar-02'), 'Castilla y León', 'Castile and León');
accepts(byId('rar-02'), 'comunidad valenciana', 'Valencian Community');
accepts(byId('rar-10'), 'los estados unidos', 'United States');
accepts(byId('rar-10'), 'EE UU', 'United States');
accepts(byId('rar-10'), 'EE.UU.', 'United States');
accepts(byId('rar-10'), 'U.S.A.', 'United States');
accepts(byId('rar-04'), 'last crusade indiana jones', 'Last Crusade');
accepts(byId('rar-04'), 'indiana jones last crusade', 'Last Crusade');
accepts(byId('rar-04'), 'Schindler’s List', 'Schindler’s List');
accepts(byId('rar-04'), "Schindler's List", 'Schindler’s List');
accepts(byId('rar-04'), 'Schindlers List', 'Schindler’s List');
accepts(byId('rar-04'), 'schindler list', 'Schindler’s List');
accepts(byId('rar-04'), 'E.T.', 'E.T.');
accepts(byId('rar-04'), 'ET', 'E.T.');
accepts(byId('rar-04'), 'A.I.', 'A.I.');
accepts(byId('rar-04'), 'AI', 'A.I.');
accepts(byId('rar-04'), 'artificial intelligence', 'A.I.');
accepts(pixar, 'WALL-E', 'WALL-E');
accepts(pixar, 'WALL E', 'WALL-E');
accepts(pixar, 'WALLE', 'WALL-E');
accepts(pixar, 'Monsters Inc', 'Monsters, Inc.');
accepts(pixar, 'Monstruos, S. A.', 'Monsters, Inc.');
accepts(pixar, 'intensa mente', 'Inside Out');
console.log('ok matcher: articles/fillers/punctuation/word order');

/* ---------- plurals and stems (EN + ES) ---------- */
accepts(byId('rar-05'), 'guitars', 'Guitar');
accepts(byId('rar-05'), 'guitarras', 'Guitar');
accepts(byId('rar-05'), 'violins', 'Violin');
accepts(byId('rar-05'), 'violines', 'Violin');
accepts(byId('rar-05'), 'flutes', 'Flute');
accepts(byId('rar-05'), 'flautas', 'Flute');
accepts(byId('rar-05'), 'trumpets', 'Trumpet');
accepts(byId('rar-05'), 'trompetas', 'Trumpet');
accepts(byId('rar-05'), 'trombones', 'Trombone');
accepts(byId('rar-05'), 'saxofones', 'Saxophone');
accepts(byId('rar-05'), 'acordeones', 'Accordion');
accepts(byId('rar-05'), 'violonchelos', 'Cello');
accepts(byId('rar-05'), 'baterías', 'Drums');
accepts(byId('rar-05'), 'clarinetes', 'Clarinet');
accepts(byId('rar-07'), 'earths', 'Earth');
accepts(byId('rar-02'), 'islas canarias', 'Canary Islands');
accepts(byId('rar-02'), 'isla canaria', 'Canary Islands');
accepts(byId('rar-02'), 'islas baleares', 'Balearic Islands');
accepts(byId('rar-02'), 'isla balear', 'Balearic Islands');
accepts(byId('rar-10'), 'los estados unidos', 'United States');
accepts(byId('rar-10'), 'estado unido', 'United States');

// Synthetic plural cases that are not in the bank (kept out of question content).
const pluralPrompt = { answers: [
  { en: 'City', es: 'Ciudad', tier: 2 },
  { en: 'Knife', es: 'Cuchillo', tier: 3 },
  { en: 'Wolf', es: 'Lobo', tier: 3 },
  { en: 'Roble', es: 'Roble', tier: 3 },
  { en: 'Pez', es: 'Pez', tier: 3 },
  { en: 'País', es: 'País', tier: 3 }
] };
accepts(pluralPrompt, 'cities', 'City');
accepts(pluralPrompt, 'knives', 'Knife');
accepts(pluralPrompt, 'wolves', 'Wolf');
accepts(pluralPrompt, 'robles', 'Roble');
accepts(pluralPrompt, 'peces', 'Pez');
accepts(pluralPrompt, 'países', 'País');
accepts(pluralPrompt, 'paises', 'País');
assert.strictEqual(L.stemToken('guitars'), 'guitar');
assert.strictEqual(L.stemToken('boxes'), 'box');
assert.strictEqual(L.stemToken('dishes'), 'dish');
assert.strictEqual(L.stemToken('cases'), 'case');
assert.strictEqual(L.stemToken('venus'), 'venus');
assert.strictEqual(L.stemToken('eris'), 'eris');
console.log('ok matcher: plurals/stems EN + ES');

/* ---------- aliases, synonyms, abbreviations, bilingual variants ---------- */
[['he', 'Helium'], ['ne', 'Neon'], ['ar', 'Argon'], ['kr', 'Krypton'], ['xe', 'Xenon'], ['rn', 'Radon'], ['og', 'Oganesson']]
  .forEach(([q, en]) => accepts(byId('rar-03'), q, en));
accepts(byId('rar-05'), 'sax', 'Saxophone');
accepts(byId('rar-05'), 'uke', 'Ukulele');
accepts(byId('rar-05'), 'fiddle', 'Violin');
accepts(byId('rar-05'), 'mouth organ', 'Harmonica');
accepts(byId('rar-05'), 'didge', 'Didgeridoo');
accepts(byId('rar-06'), 'rd', 'Dominican');
accepts(byId('rar-06'), 'dr', 'Dominican');
accepts(byId('rar-06'), 'Dom Rep', 'Dominican');
accepts(byId('rar-02'), 'euskadi', 'Basque');
accepts(byId('rar-02'), 'euskal herria', 'Basque');
accepts(byId('rar-02'), 'pais valencia', 'Valencian');
accepts(byId('rar-02'), 'comunitat valenciana', 'Valencian');
accepts(byId('rar-02'), 'murcia', 'Murcia');
accepts(byId('rar-02'), 'baleares', 'Balearic');
accepts(byId('rar-02'), 'castilla la mancha', 'Castilla-La Mancha');
accepts(byId('rar-04'), 'tintin', 'Tintin');
accepts(byId('rar-04'), 'tintín', 'Tintin');
accepts(byId('rar-04'), 'raiders', 'Raiders');
accepts(byId('rar-04'), 'private ryan', 'Saving Private Ryan');
accepts(byId('rar-04'), 'tiburon', 'Jaws');
accepts(byId('rar-04'), 'tiburón', 'Jaws');
accepts(oscar, 'el padrino', 'The Godfather');
accepts(oscar, 'El Padrino', 'The Godfather');
accepts(oscar, 'padrino', 'The Godfather');
accepts(oscar, 'Parásitos', 'Parasite');
accepts(oscar, 'parasitos', 'Parasite');
accepts(byId('rar-01'), 'british guiana', 'Guyana');
accepts(byId('rar-01'), 'columbia', 'Colombia');
accepts(byId('rar-07'), 'terra', 'Earth');
accepts(byId('rar-07'), 'red planet', 'Mars');
accepts(byId('rar-07'), 'planeta rojo', 'Mars');
accepts(byId('rar-10'), 'usa', 'United States');
accepts(byId('rar-10'), 'united states of america', 'United States');
accepts(byId('rar-10'), 'estados unidos de america', 'United States');
accepts(byId('rar-10'), 'eeuu', 'United States');
accepts(byId('rar-10'), 'uk', 'United Kingdom');
accepts(byId('rar-10'), 'gran bretaña', 'United Kingdom');
accepts(byId('rar-10'), 'Gran Bretana', 'United Kingdom');
accepts(byId('rar-10'), 'great britain', 'United Kingdom');
accepts(byId('rar-10'), 'prc', 'China');
accepts(byId('rar-10'), 'republica popular china', 'China');
accepts(byId('rar-11'), 'west germany', 'Germany');
accepts(byId('rar-11'), 'RFA', 'Germany');
accepts(byId('rar-11'), 'FRG', 'Germany');
accepts(byId('rar-11'), 'Alemania Federal', 'Germany');
accepts(byId('rar-14'), 'castellano', 'Spanish');
accepts(byId('rar-14'), 'castilian', 'Spanish');
accepts(byId('rar-14'), 'mandarin', 'Chinese');
accepts(byId('rar-14'), 'chino mandarin', 'Chinese');
accepts(byId('rar-03'), 'neon gas', 'Neon');
accepts(byId('rar-03'), 'gas noble neon', 'Neon');
accepts(byId('rar-05'), 'bodhran instrument', 'Bodhrán');
accepts(byId('rar-16'), 'caballo', 'Knight');
accepts(byId('rar-16'), 'horse', 'Knight');
accepts(byId('rar-16'), 'reina', 'Queen');
accepts(byId('rar-16'), 'rook', 'Rook');
accepts(byId('rar-16'), 'castillo', 'Rook');
const synthPrompt = { answers: [
  { en: 'Mount Everest', tier: 3 },
  { en: 'The United States of America', tier: 2 },
  { en: 'Saint Petersburg', tier: 4 }
] };
accepts(synthPrompt, 'mt everest', 'Everest');
accepts(synthPrompt, 'st petersburg', 'Petersburg');
accepts(synthPrompt, 'usa', 'United States');
accepts(synthPrompt, 'u.s.a.', 'United States');
console.log('ok matcher: aliases/synonyms/abbreviations/bilingual variants');

/* ---------- typos, transpositions, doubled letters, suggestions ---------- */
accepts(byId('rar-01'), 'argentinna', 'Argentina');
accepts(byId('rar-01'), 'argentin', 'Argentina');
accepts(byId('rar-01'), 'Argentna', 'Argentina');
accepts(byId('rar-01'), 'Argenitna', 'Argentina'); // long transposition
accepts(byId('rar-01'), 'Brasill', 'Brazil');
accepts(byId('rar-01'), 'Brasl', 'Brazil');
accepts(byId('rar-03'), 'kripton', 'Krypton');
accepts(byId('rar-03'), 'kryptonn', 'Krypton');
accepts(byId('rar-07'), 'plutoo', 'Pluto');
accepts(byId('rar-05'), 'violoncelo', 'Cello');
accepts(byId('rar-05'), 'xylaphone', 'Xylophone');
accepts(byId('rar-05'), 'accordian', 'Accordion');
accepts(byId('rar-10'), 'Frnacia', 'France'); // 7-char transposition
accepts(byId('rar-01'), 'Paragauy', 'Paraguay');
accepts(byId('rar-draft-4fa44064'), 'Pioner 10', 'Pioneer 10');
accepts(byId('rar-02'), 'Andalucia', 'Andalusia');
accepts(byId('rar-02'), 'Cataluna', 'Catalonia');
assert.strictEqual(L.levenshtein('kitten', 'sitting'), 3);
assert.strictEqual(L.damerauLevenshtein('zues', 'zeus'), 1);
assert.strictEqual(L.damerauLevenshtein('barzil', 'brazil'), 1);
assert.strictEqual(L.damerauLevenshtein('kitten', 'sitting'), 3);

const typoM = L.matchRarity(byId('rar-01'), 'argentinna');
assert.strictEqual(typoM.kind, 'typo');
assert.strictEqual(L.matchRarity(byId('rar-01'), 'Brazil').kind, 'exact');
assert.strictEqual(L.matchRarity(byId('rar-10'), 'los estados unidos').kind, 'tokens');
const sugArg = L.closestRarityName(byId('rar-01'), 'argentin');
assert.ok(sugArg && /Argentina/.test(sugArg.en), 'suggest Argentina for argentin');
const sugBarzil = L.closestRarityName(byId('rar-01'), 'barzil');
assert.ok(sugBarzil && /Brazil/.test(sugBarzil.en), 'suggest Brazil for barzil');
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), 'barzil'), null, 'short transposition stays suggestion-only');
assert.strictEqual(L.closestRarityName(byId('rar-01'), 'qqqqqq'), null);
assert.strictEqual(L.closestRarityName(byId('rar-06'), 'banana'), null, 'no silly suggestion for banana');
console.log('ok matcher: typos/transpositions/suggestions');

/* ---------- numeric formats in written names ---------- */
accepts(mission, 'Apollo 11', 'Apollo 11');
accepts(mission, 'Apolo 11', 'Apollo 11');
accepts(mission, 'Apollo XI', 'Apollo 11');
accepts(mission, 'Apolo XI', 'Apollo 11');
accepts(mission, 'Apolo once', 'Apollo 11');
accepts(mission, 'Apollo eleven', 'Apollo 11');
accepts(mission, 'Apollo 011', 'Apollo 11');
accepts(mission, 'Apollo 11th', 'Apollo 11');
accepts(mission, 'Apollo 11.', 'Apollo 11');
accepts(mission, 'Voyager One', 'Voyager 1');
accepts(mission, 'Voyager I', 'Voyager 1');
accepts(mission, 'Pioneer ten', 'Pioneer 10');
accepts(mission, 'Pioneer X', 'Pioneer 10');
rejects(mission, 'Apolo diez');
rejects(oscar, 'The Godfather Part 1');
accepts(byId('rar-04'), 'Ready Player 1', 'Ready Player One');
accepts(byId('rar-04'), 'Ready Player One', 'Ready Player One');
accepts(byId('rar-04'), 'Indiana Jones III', 'Last Crusade');
accepts(byId('rar-04'), 'Indiana Jones three', 'Last Crusade');
accepts(byId('rar-04'), 'Indiana Jones 3', 'Last Crusade');
rejects(mission, 'Apollo 12');
rejects(mission, 'Apolo 12');
rejects(mission, 'Apolo doce');
rejects(mission, 'Apollo X');
rejects(mission, 'Voyager 2');
rejects(mission, 'Voyager V');
rejects(mission, 'Pioneer 11');
rejects(byId('rar-04'), 'Indiana Jones 4');
rejects(byId('rar-04'), 'Indiana Jones IV');
rejects(byId('rar-04'), 'jaws 2');
rejects(byId('rar-04'), 'jaws2');
rejects(byId('rar-04'), 'Jaws II');
rejects(oscar, 'The Godfather Part 2');
rejects(oscar, 'padrino 2');

// Numeric estimator/parser formats (EN + ES separators, scales, exponents)
assert.strictEqual(L.parseNumber('10^9'), 1e9);
assert.strictEqual(L.parseNumber('10^-3'), 0.001);
assert.strictEqual(L.parseNumber('2^10'), 1024);
assert.strictEqual(L.parseNumber('1.5 × 10^6'), 1.5e6);
assert.strictEqual(L.parseNumber('1,5 × 10^6'), 1.5e6);
assert.strictEqual(L.parseNumber('1 234 567,89'), 1234567.89);
assert.strictEqual(L.parseNumber('1,234,567.89'), 1234567.89);
assert.strictEqual(L.parseNumber('1.234.567,89'), 1234567.89);
assert.strictEqual(L.parseNumber('2,5 millones', 'es'), 2.5e6);
assert.strictEqual(L.parseNumber('½ million'), 0.5e6);
assert.strictEqual(L.parseNumber('1 1/2 million'), 1.5e6);
assert.strictEqual(L.parseNumber('1,5 mil millones', 'es'), 1.5e9);
assert.strictEqual(L.parseNumber('3 billones', 'es'), 3e12);
assert.strictEqual(L.parseNumber('3 billion', 'en'), 3e9);
assert.ok(isNaN(L.parseNumber('12 km')));
assert.ok(isNaN(L.parseNumber('1/0')));
console.log('ok matcher: numeric formats in names + parser');

/* ---------- tricky real-world acceptances ---------- */
accepts(byId('rar-04'), 'artificial intelligence movie', 'A.I.');
accepts(byId('rar-04'), 'pelicula munich', 'Munich');
accepts(byId('rar-04'), 'tiburon movie', 'Jaws');
accepts(byId('rar-07'), 'planeta tierra', 'Earth');
accepts(byId('rar-01'), 'country brazil', 'Brazil');
accepts(byId('rar-01'), 'brazil country', 'Brazil');
accepts(spainSites, 'museo prado', 'Prado');
accepts(spainSites, 'el prado', 'Prado');
accepts(spainSites, 'mezquita cordoba', 'Córdoba');
accepts(spainSites, 'la giralda', 'Giralda');
accepts(byId('rar-10'), 'United States of America', 'United States');
accepts(byId('rar-10'), 'Estados Unidos de América', 'United States');
accepts(byId('rar-10'), 'Estados Unidos', 'United States');
accepts(byId('rar-10'), 'EE.UU.', 'United States');
accepts(byId('rar-10'), 'Reino Unido de Gran Bretaña e Irlanda del Norte', 'United Kingdom');
accepts(byId('rar-11'), 'Alemania Occidental', 'Germany');
accepts(byId('rar-02'), 'País Vasco', 'Basque');
accepts(byId('rar-02'), 'Comunidad Foral de Navarra', 'Navarre');
accepts(byId('rar-02'), 'Castilla-La Mancha', 'Castilla-La Mancha');
accepts(byId('rar-02'), 'Comunidad de Madrid', 'Madrid');
accepts(byId('rar-05'), 'bass guitar', 'Bass guitar');
accepts(byId('rar-05'), 'bajo eléctrico', 'Bass guitar');
accepts(byId('rar-05'), 'bajo electrico', 'Bass guitar');
accepts(byId('rar-05'), 'flautín', 'Piccolo');
accepts(byId('rar-05'), 'timbales', 'Timpani');
console.log('ok matcher: tricky real-world acceptances');

/* ---------- tricky real-world rejections (no false positives) ---------- */
[
  ['rar-01', 'narnia'], ['rar-01', 'xyz'], ['rar-01', 'qqqqqq'], ['rar-01', 'asdfgh'],
  ['rar-01', 'banana'], ['rar-01', 'pokemon'], ['rar-01', 'africa'],
  ['rar-01', 'french guiana'], ['rar-01', 'french guyana'], ['rar-01', 'british columbia'],
  ['rar-01', 'banana brazil'], ['rar-01', 'brazil banana'],
  ['rar-05', 'pizza'], ['rar-05', 'qwerty'],
  ['rar-07', 'moon'], ['rar-07', 'sun'], ['rar-07', 'star'], ['rar-07', 'tierra plana'],
  ['rar-06', 'united states'], ['rar-06', 'puerto rico'], ['rar-06', 'guinea'],
  ['rar-02', 'spain'], ['rar-02', 'france'], ['rar-02', 'pais vasco español'],
  ['rar-04', 'star wars'], ['rar-04', 'nolan'], ['rar-04', 'tintin comic'],
  ['rar-03', 'oxygen'], ['rar-03', 'hydrogen'],
  ['rar-10', 'england'], ['rar-10', 'ussr'], ['rar-10', 'soviet union'],
  ['rar-10', 'united'], ['rar-10', 'states'], ['rar-10', 'republic'],
  ['rar-11', 'east germany'], ['rar-11', 'Alemania Oriental'],
  ['rar-06', 'cube'], ['rar-06', 'cubs'], ['rar-06', 'cute'],
  ['rar-04', 'jawz'], ['rar-04', 'jaws 2'], ['rar-04', 'jaws2'],
  ['rar-04', 'jurassic park 2'], ['rar-04', 'munich 2005'],
  ['rar-01', 'while'], ['rar-01', 'chil'], ['rar-01', 'pero'],
  ['rar-01', 'chilean'], ['rar-01', 'barzil']
].forEach(([pid, q]) => rejects(byId(pid), q));
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), ''), null);
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), '   '), null);
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), '!!!'), null);
console.log('ok matcher: tricky real-world rejections');


/* ---------- Gemini Neon review edge cases ---------- */
// Accents/RAE variants, abbreviations, acronyms, ordinals and bilingual context
accepts(byId('rar-03'), 'Criptón', 'Krypton');
accepts(byId('rar-03'), 'cripton', 'Krypton');
accepts(byId('rar-10'), 'R.U.', 'United Kingdom');
accepts(byId('rar-10'), 'G.B.', 'United Kingdom');
accepts(byId('rar-06'), 'Rep. Dominicana', 'Dominican Republic');
accepts(byId('rar-10'), 'U.S.A. country', 'United States');
accepts(byId('rar-04'), 'A.I. movie', 'A.I.');
accepts(byId('rar-08'), 'C element', 'Carbon');
accepts(byId('rar-08'), 'O element', 'Oxygen');
accepts(byId('rar-08'), 'U element', 'Uranium');
accepts(byId('rar-08'), 'Y element', 'Yttrium');
accepts(byId('rar-draft-f2543aab'), 'Mezquita-Catedral de Córdoba', 'Córdoba');
accepts(byId('rar-draft-2736a74e'), 'Sahara desert', 'Sahara');
accepts(byId('rar-draft-2736a74e'), 'desierto del Sahara', 'Sahara');
accepts(byId('rar-draft-a5e2294d'), 'Andes mountains', 'Andes');
accepts(byId('rar-draft-551162ac'), 'Titan moon', 'Titan');
accepts(mission, 'Apollo 11 mission', 'Apollo 11');
accepts(mission, 'misión Apollo 11', 'Apollo 11');
accepts(mission, 'Hubble telescope', 'Hubble');
accepts(byId('rar-draft-b5213b36'), 'Emperor Augustus', 'Augustus');
accepts(byId('rar-draft-3f37b850'), 'god Zeus', 'Zeus');
accepts(byId('rar-draft-1d6a2d4b'), 'femur bone', 'Femur');
accepts(byId('rar-draft-95014f0a'), 'iron metal', 'Iron');
accepts(byId('rar-draft-9c2138af'), 'metre unit', 'Metre');
accepts(byId('rar-draft-c98a58c5'), 'constellation Orion', 'Orion');
accepts(byId('rar-draft-d307c357'), 'Jurassic period', 'Jurassic');
accepts(byId('rar-draft-4e81e25b'), 'club Barcelona', 'FC Barcelona');
accepts(mission, 'Voyager first', 'Voyager 1');
accepts(mission, 'Voyager primero', 'Voyager 1');
accepts(mission, 'Apollo eleventh', 'Apollo 11');
accepts(byId('rar-04'), 'Indiana Jones third', 'Last Crusade');
const romanPrompt = { answers: [{ en: 'Charles V', es: 'Carlos V', tier: 3 }, { en: 'X-Men', es: 'X-Men', tier: 3 }] };
accepts(romanPrompt, 'Charles 5', 'Charles V');
accepts(romanPrompt, 'Carlos 5', 'Charles V');
accepts(romanPrompt, 'X-Men movie', 'X-Men');
const compoundPrompt = { answers: [{ en: 'Twenty-One Pilots', es: 'Twenty-One Pilots', tier: 3 }] };
accepts(compoundPrompt, '21 Pilots', 'Twenty-One Pilots');
accepts(compoundPrompt, 'twenty one pilots', 'Twenty-One Pilots');
assert.strictEqual(L.matchRarity(byId('rar-04'), 'A.I. Artificial').answer.en.indexOf('A.I.') !== -1, true);

// False accepts identified in review must stay rejected
[
  ['rar-07', 'sea'], ['rar-07', 'mar'], ['rar-07', 'mares'], ['rar-07', 'planet'],
  ['rar-draft-37521410', 'azul'], ['rar-draft-37521410', 'blue'],
  ['rar-draft-45a19e3a', 'calendar'], ['rar-draft-440ed3ec', 'bridge'],
  ['rar-draft-2736a74e', 'desert'], ['rar-draft-a5e2294d', 'mountains'],
  ['rar-draft-f2543aab', 'museum'], ['rar-02', 'country'],
  ['rar-10', 'Irlanda'], ['rar-10', 'Republic of China'], ['rar-draft-c081ab7e', 'Polo'],
  ['rar-draft-85576fc8', 'manchego'], ['rar-draft-4e81e25b', 'fc'], ['rar-draft-4e81e25b', 'real'],
  ['rar-draft-233ed83a', 'japanese'],
  ['rar-draft-4fa44064', '11'], ['rar-draft-4fa44064', 'XI'], ['rar-draft-4fa44064', 'once'],
  ['rar-04', 't'], ['rar-04', 'i'], ['rar-draft-24ca9457', 's'], ['rar-draft-24ca9457', 'wall'],
  ['rar-04', '1001'], ['rar-04', 'lost'], ['rar-13', 'roja'],
  ['rar-15', 'Junio'], ['rar-06', 'Cuban'], ['rar-draft-3f37b850', 'Aries'],
  ['rar-draft-b5213b36', 'negro'], ['rar-07', 'Plato'], ['rar-03', 'Aragon'],
  ['rar-draft-551162ac', 'Europe'], ['rar-draft-3f37b850', 'Athens'], ['rar-draft-3f37b850', 'Atenas'],
  ['rar-10', 'statue'], ['rar-06', 'Ecuadorian'],
  ['rar-02', 'castilla'] // ambiguous between Castile and León / Castilla-La Mancha
].forEach(([pid, q]) => rejects(byId(pid), q));

// Suggestions respect number mismatch and short-word guards
assert.strictEqual(L.closestRarityName(mission, 'Apollo 12'), null);
assert.strictEqual(L.closestRarityName(mission, 'Voyager 2'), null);
assert.strictEqual(L.closestRarityName(byId('rar-04'), 'jaws 2'), null);
assert.strictEqual(L.closestRarityName(byId('rar-01'), 'china'), null);
assert.strictEqual(L.closestRarityName(byId('rar-06'), 'cube'), null);
assert.strictEqual(L.closestRarityName(byId('rar-01'), 'while'), null);

// Locale-aware numbers with three decimal places / scale suffixes
assert.strictEqual(L.parseNumber('42.195', 'en'), 42.195);
assert.strictEqual(L.parseNumber('42,195', 'es'), 42.195);
assert.strictEqual(L.parseNumber('1.250 million', 'en'), 1.25e6);
assert.strictEqual(L.parseNumber('1,250 millones', 'es'), 1.25e6);
assert.strictEqual(L.parseNumber('3 millions', 'en'), 3e6);
assert.strictEqual(L.parseNumber('5 thousands', 'en'), 5000);
assert.strictEqual(L.parseNumber('2 billions', 'en'), 2e9);
assert.strictEqual(L.parseNumber('2 trillions', 'en'), 2e12);
assert.strictEqual(L.parseNumber('2 miles de millones', 'es'), 2e9);
assert.strictEqual(L.parseNumber('1,5 miles de millones', 'es'), 1.5e9);
assert.strictEqual(L.parseNumber('2 trillones', 'es'), 2e18);
assert.ok(isNaN(L.parseNumber('1e6m', 'en')));
assert.strictEqual(L.numericPoints(L.parseNumber('42.195', 'en'), 42.195), 5);
assert.strictEqual(L.numericPoints(L.parseNumber('42,195', 'es'), 42.195), 5);
console.log('ok matcher: Gemini Neon review edge cases');

console.log('MATCHER-TESTS-OK');
