/* Saber PoC — content bank (EN/ES). 14 trivia · 12 estimate · 7 name-one prompts.
   Facts are curated for the PoC; in production this becomes a versioned content DB with sources. */
(function (root) {
  'use strict';

  var DATA = {
    mc: [
      {
        id: 'mc-01', category: 'geography', correct: 0,
        question: { en: 'Which is the longest river in the Iberian Peninsula?', es: '¿Cuál es el río más largo de la península ibérica?' },
        options: [
          { en: 'Tagus (Tajo)', es: 'Tajo' }, { en: 'Ebro', es: 'Ebro' },
          { en: 'Duero', es: 'Duero' }, { en: 'Guadalquivir', es: 'Guadalquivir' }
        ],
        explain: {
          en: 'The Tagus (Tajo) runs 1,007 km, slightly longer than the Ebro (~930 km).',
          es: 'El Tajo recorre 1.007 km, algo más que el Ebro (~930 km).'
        }
      },
      {
        id: 'mc-02', category: 'science', correct: 1,
        question: { en: 'Which gas makes up about 78% of Earth’s atmosphere?', es: '¿Qué gas constituye aproximadamente el 78 % de la atmósfera terrestre?' },
        options: [
          { en: 'Oxygen', es: 'Oxígeno' }, { en: 'Nitrogen', es: 'Nitrógeno' },
          { en: 'Carbon dioxide', es: 'Dióxido de carbono' }, { en: 'Argon', es: 'Argón' }
        ],
        explain: {
          en: 'Nitrogen ≈ 78%, oxygen ≈ 21%, argon ≈ 0.9%.',
          es: 'Nitrógeno ≈ 78 %, oxígeno ≈ 21 %, argón ≈ 0,9 %.'
        }
      },
      {
        id: 'mc-03', category: 'science', correct: 2,
        question: { en: 'Which vitamin does your skin make when exposed to sunlight?', es: '¿Qué vitamina produce la piel al exponerse a la luz solar?' },
        options: [
          { en: 'Vitamin A', es: 'Vitamina A' }, { en: 'Vitamin C', es: 'Vitamina C' },
          { en: 'Vitamin D', es: 'Vitamina D' }, { en: 'Vitamin K', es: 'Vitamina K' }
        ],
        explain: {
          en: 'UVB light triggers vitamin D production in the skin.',
          es: 'La radiación UVB activa la producción de vitamina D en la piel.'
        }
      },
      {
        id: 'mc-04', category: 'film', correct: 1,
        question: { en: 'Who directed “Pulp Fiction” (1994)?', es: '¿Quién dirigió “Pulp Fiction” (1994)?' },
        options: [
          { en: 'Martin Scorsese', es: 'Martin Scorsese' }, { en: 'Quentin Tarantino', es: 'Quentin Tarantino' },
          { en: 'David Fincher', es: 'David Fincher' }, { en: 'Wes Anderson', es: 'Wes Anderson' }
        ],
        explain: {
          en: 'Quentin Tarantino’s second film; it won the Palme d’Or at Cannes.',
          es: 'El segundo largometraje de Quentin Tarantino; ganó la Palma de Oro en Cannes.'
        }
      },
      {
        id: 'mc-05', category: 'film', correct: 1,
        question: { en: 'Which film became the first non-English-language winner of the Best Picture Oscar?', es: '¿Qué película fue la primera en lengua no inglesa en ganar el Óscar a Mejor Película?' },
        options: [
          { en: 'Roma', es: 'Roma' }, { en: 'Parasite', es: 'Parásitos' },
          { en: 'Crouching Tiger, Hidden Dragon', es: 'Tigre y dragón' }, { en: 'Amélie', es: 'Amélie' }
        ],
        explain: {
          en: 'Bong Joon-ho’s “Parasite” won Best Picture at the 92nd Academy Awards (2020).',
          es: '“Parásitos”, de Bong Joon-ho, ganó Mejor Película en la 92.ª edición de los Óscar (2020).'
        }
      },
      {
        id: 'mc-06', category: 'music', correct: 1,
        question: { en: 'Which band released the album “The Dark Side of the Moon” (1973)?', es: '¿Qué banda publicó el álbum “The Dark Side of the Moon” (1973)?' },
        options: [
          { en: 'Led Zeppelin', es: 'Led Zeppelin' }, { en: 'Pink Floyd', es: 'Pink Floyd' },
          { en: 'The Who', es: 'The Who' }, { en: 'Queen', es: 'Queen' }
        ],
        explain: {
          en: 'Pink Floyd’s eighth studio album, famous for its prism cover.',
          es: 'El octavo álbum de estudio de Pink Floyd, famoso por su portada del prisma.'
        }
      },
      {
        id: 'mc-07', category: 'music', correct: 1,
        question: { en: 'How many strings does a standard violin have?', es: '¿Cuántas cuerdas tiene un violín estándar?' },
        options: [{ en: '3', es: '3' }, { en: '4', es: '4' }, { en: '5', es: '5' }, { en: '6', es: '6' }],
        explain: { en: 'G, D, A and E — four strings.', es: 'Sol, re, la y mi: cuatro cuerdas.' }
      },
      {
        id: 'mc-08', category: 'sport', correct: 1,
        question: { en: 'Which country has won the most FIFA World Cups?', es: '¿Qué país ha ganado más Copas del Mundo de la FIFA?' },
        options: [
          { en: 'Germany', es: 'Alemania' }, { en: 'Brazil', es: 'Brasil' },
          { en: 'Italy', es: 'Italia' }, { en: 'Argentina', es: 'Argentina' }
        ],
        explain: {
          en: 'Brazil have 5 titles (1958, 1962, 1970, 1994, 2002); Germany and Italy have 4.',
          es: 'Brasil tiene 5 títulos (1958, 1962, 1970, 1994 y 2002); Alemania e Italia tienen 4.'
        }
      },
      {
        id: 'mc-09', category: 'sport', correct: 0,
        question: { en: 'In tennis, what word is used for a score of zero?', es: 'En tenis, ¿qué palabra se usa para una puntuación de cero?' },
        options: [
          { en: 'Love', es: 'Love' }, { en: 'Deuce', es: 'Deuce' },
          { en: 'Ace', es: 'Ace' }, { en: 'Break', es: 'Break' }
        ],
        explain: {
          en: 'Possibly from the French “l’œuf” (egg) — a zero looks like an egg.',
          es: 'Quizá del francés “l’œuf” (huevo): un cero tiene forma de huevo.'
        }
      },
      {
        id: 'mc-10', category: 'spain', correct: 2,
        question: { en: 'How many autonomous communities does Spain have?', es: '¿Cuántas comunidades autónomas tiene España?' },
        options: [{ en: '15', es: '15' }, { en: '16', es: '16' }, { en: '17', es: '17' }, { en: '19', es: '19' }],
        explain: {
          en: '17 communities, plus the two autonomous cities of Ceuta and Melilla.',
          es: '17 comunidades, más las dos ciudades autónomas de Ceuta y Melilla.'
        }
      },
      {
        id: 'mc-11', category: 'history', correct: 1,
        question: { en: 'In which year did the Berlin Wall fall?', es: '¿En qué año cayó el Muro de Berlín?' },
        options: [{ en: '1987', es: '1987' }, { en: '1989', es: '1989' }, { en: '1991', es: '1991' }, { en: '1993', es: '1993' }],
        explain: {
          en: 'The border opened on the night of 9 November 1989.',
          es: 'La frontera se abrió la noche del 9 de noviembre de 1989.'
        }
      },
      {
        id: 'mc-12', category: 'geography', correct: 2,
        question: { en: 'Which is the largest ocean on Earth?', es: '¿Cuál es el océano más grande de la Tierra?' },
        options: [
          { en: 'Atlantic', es: 'Atlántico' }, { en: 'Indian', es: 'Índico' },
          { en: 'Pacific', es: 'Pacífico' }, { en: 'Arctic', es: 'Ártico' }
        ],
        explain: {
          en: 'The Pacific covers about a third of Earth’s surface — more than all land combined.',
          es: 'El Pacífico cubre cerca de un tercio de la superficie terrestre, más que toda la tierra firme junta.'
        }
      },
      {
        id: 'mc-13', category: 'spain', correct: 1,
        question: { en: 'Which strait separates Spain from Morocco?', es: '¿Qué estrecho separa España de Marruecos?' },
        options: [
          { en: 'Strait of Messina', es: 'Estrecho de Mesina' }, { en: 'Strait of Gibraltar', es: 'Estrecho de Gibraltar' },
          { en: 'Bosphorus', es: 'Bósforo' }, { en: 'Strait of Magellan', es: 'Estrecho de Magallanes' }
        ],
        explain: {
          en: 'At its narrowest, the Strait of Gibraltar is about 14 km wide.',
          es: 'En su punto más estrecho, el estrecho de Gibraltar mide unos 14 km.'
        }
      },
      {
        id: 'mc-14', category: 'space', correct: 1,
        question: { en: 'Which planet is known as the Red Planet?', es: '¿Qué planeta es conocido como el planeta rojo?' },
        options: [
          { en: 'Venus', es: 'Venus' }, { en: 'Mars', es: 'Marte' },
          { en: 'Jupiter', es: 'Júpiter' }, { en: 'Mercury', es: 'Mercurio' }
        ],
        explain: {
          en: 'Iron oxide dust on its surface gives Mars its reddish colour.',
          es: 'El polvo de óxido de hierro de su superficie da a Marte su color rojizo.'
        }
      }
    ],

    magnitude: [
      {
        id: 'mag-01', category: 'space', answer: 384400, unit: { en: 'km', es: 'km' },
        question: { en: 'How far is the Moon from Earth, on average?', es: '¿A qué distancia media está la Luna de la Tierra?' },
        hint: { en: 'Between 100,000 and 1,000,000 km', es: 'Entre 100.000 y 1.000.000 km' },
        explain: {
          en: 'On average 384,400 km — light takes about 1.3 seconds to get there.',
          es: 'De media 384.400 km: la luz tarda unos 1,3 segundos en llegar.'
        }
      },
      {
        id: 'mag-02', category: 'biology', answer: 100000, unit: { en: 'beats', es: 'latidos' },
        question: { en: 'How many times does an average adult heart beat in a day?', es: '¿Cuántas veces late el corazón de un adulto medio al día?' },
        hint: { en: 'Between 50,000 and 200,000', es: 'Entre 50.000 y 200.000' },
        explain: {
          en: 'At about 70 beats per minute: roughly 100,000 beats a day.',
          es: 'A unas 70 pulsaciones por minuto: unas 100.000 al día.'
        }
      },
      {
        id: 'mag-03', category: 'biology', answer: 5, unit: { en: 'litres', es: 'litros' },
        question: { en: 'How many litres of blood does an average adult have?', es: '¿Cuántos litros de sangre tiene un adulto medio?' },
        hint: { en: 'Between 2 and 10 litres', es: 'Entre 2 y 10 litros' },
        explain: {
          en: 'Roughly 4.5–5.5 litres, about 7–8% of body weight.',
          es: 'Entre 4,5 y 5,5 litros, en torno al 7–8 % del peso corporal.'
        }
      },
      {
        id: 'mag-04', category: 'geography', answer: 8849, unit: { en: 'm', es: 'm' },
        question: { en: 'How tall is Mount Everest above sea level?', es: '¿Cuánto mide el Everest sobre el nivel del mar?' },
        hint: { en: 'Between 5,000 and 12,000 m', es: 'Entre 5.000 y 12.000 m' },
        explain: {
          en: '8,849 m, according to the 2020 China–Nepal joint survey.',
          es: '8.849 m, según la medición conjunta de China y Nepal de 2020.'
        }
      },
      {
        id: 'mag-05', category: 'spain', answer: 49000000, unit: { en: 'people', es: 'habitantes' },
        question: { en: 'How many people live in Spain (approx., 2025)?', es: '¿Cuántas personas viven en España (aprox., 2025)?' },
        hint: { en: 'Between 20 and 100 million', es: 'Entre 20 y 100 millones' },
        explain: {
          en: 'About 49 million residents (INE estimate, 2025).',
          es: 'Unos 49 millones de habitantes (estimación del INE, 2025).'
        }
      },
      {
        id: 'mag-06', category: 'spain', answer: 505, unit: { en: 'km', es: 'km' },
        question: { en: 'How far is Madrid from Barcelona in a straight line?', es: '¿A qué distancia en línea recta está Madrid de Barcelona?' },
        hint: { en: 'Between 200 and 1,000 km', es: 'Entre 200 y 1.000 km' },
        explain: {
          en: 'About 505 km in a straight line; roughly 620 km by road.',
          es: 'Unos 505 km en línea recta; por carretera, unos 620 km.'
        }
      },
      {
        id: 'mag-07', category: 'time', answer: 31536000, unit: { en: 's', es: 's' },
        question: { en: 'How many seconds are there in a non-leap year?', es: '¿Cuántos segundos tiene un año no bisiesto?' },
        hint: { en: 'Between 10 million and 100 million', es: 'Entre 10 y 100 millones' },
        explain: {
          en: '365 × 24 × 60 × 60 = 31,536,000 seconds.',
          es: '365 × 24 × 60 × 60 = 31.536.000 segundos.'
        }
      },
      {
        id: 'mag-08', category: 'biology', answer: 86000000000, unit: { en: 'neurons', es: 'neuronas' },
        question: { en: 'How many neurons are in a human brain, roughly?', es: '¿Cuántas neuronas tiene un cerebro humano, aproximadamente?' },
        hint: { en: 'Between 10 billion and 100 billion', es: 'Entre 10.000 y 100.000 millones' },
        explain: {
          en: 'About 86 billion neurons — the estimate from Azevedo et al. (2009).',
          es: 'Unos 86.000 millones de neuronas (Azevedo et al., 2009).'
        }
      },
      {
        id: 'mag-09', category: 'space', answer: 28000, unit: { en: 'km/h', es: 'km/h' },
        question: { en: 'How fast does the International Space Station orbit Earth?', es: '¿A qué velocidad orbita la Estación Espacial Internacional la Tierra?' },
        hint: { en: 'Between 10,000 and 100,000 km/h', es: 'Entre 10.000 y 100.000 km/h' },
        explain: {
          en: 'About 28,000 km/h (≈7.7 km/s): one orbit every ~90 minutes.',
          es: 'Unos 28.000 km/h (≈7,7 km/s): una órbita cada ~90 minutos.'
        }
      },
      {
        id: 'mag-10', category: 'everyday', answer: 2500000, unit: { en: 'litres', es: 'litros' },
        question: { en: 'How many litres of water does an Olympic swimming pool hold?', es: '¿Cuántos litros de agua caben en una piscina olímpica?' },
        hint: { en: 'Between 500,000 and 10,000,000', es: 'Entre 500.000 y 10.000.000' },
        explain: {
          en: '50 m × 25 m × 2 m = 2,500 m³ = 2,500,000 litres.',
          es: '50 m × 25 m × 2 m = 2.500 m³ = 2.500.000 litros.'
        }
      },
      {
        id: 'mag-11', category: 'space', answer: 333000, unit: { en: 'Earths', es: 'Tierras' },
        question: { en: 'How many Earths would fit into the Sun’s mass?', es: '¿Cuántas Tierras cabrían en la masa del Sol?' },
        hint: { en: 'Between 10,000 and 1,000,000', es: 'Entre 10.000 y 1.000.000' },
        explain: {
          en: 'The Sun holds 99.86% of the Solar System’s mass — about 333,000 Earth masses.',
          es: 'El Sol concentra el 99,86 % de la masa del sistema solar: unas 333.000 masas terrestres.'
        }
      },
      {
        id: 'mag-12', category: 'landmark', answer: 330, unit: { en: 'm', es: 'm' },
        question: { en: 'How tall is the Eiffel Tower, including its antennas?', es: '¿Cuánto mide la Torre Eiffel, incluidas sus antenas?' },
        hint: { en: 'Between 100 and 1,000 m', es: 'Entre 100 y 1.000 m' },
        explain: {
          en: '330 m including antennas — it was 312 m when inaugurated in 1889.',
          es: '330 m con antenas; medía 312 m cuando se inauguró en 1889.'
        }
      }
    ],

    rarity: [
      {
        id: 'rar-01', category: 'geography',
        prompt: { en: 'Name a country in South America', es: 'Nombra un país de América del Sur' },
        hint: { en: '12 valid answers — one rare pick: Ecuador', es: '12 respuestas válidas; una poco común: Ecuador' },
        answers: [
          { en: 'Brazil', es: 'Brasil', tier: 2 }, { en: 'Argentina', es: 'Argentina', tier: 2 },
          { en: 'Colombia', es: 'Colombia', tier: 3 }, { en: 'Peru', es: 'Perú', tier: 3 },
          { en: 'Chile', es: 'Chile', tier: 3 }, { en: 'Venezuela', es: 'Venezuela', tier: 3 },
          { en: 'Ecuador', es: 'Ecuador', tier: 4 }, { en: 'Bolivia', es: 'Bolivia', tier: 4 },
          { en: 'Uruguay', es: 'Uruguay', tier: 4 }, { en: 'Paraguay', es: 'Paraguay', tier: 4 },
          { en: 'Guyana', es: 'Guyana', tier: 5 }, { en: 'Suriname', es: 'Surinam', tier: 5, aliases: ['Suriname'] }
        ]
      },
      {
        id: 'rar-02', category: 'spain',
        prompt: { en: 'Name a Spanish autonomous community', es: 'Nombra una comunidad autónoma de España' },
        hint: { en: '17 valid answers — one rare pick: La Rioja', es: '17 respuestas válidas; una poco común: La Rioja' },
        answers: [
          { en: 'Andalusia', es: 'Andalucía', tier: 2 }, { en: 'Catalonia', es: 'Cataluña', tier: 2, aliases: ['Catalunya'] },
          { en: 'Community of Madrid', es: 'Comunidad de Madrid', tier: 2, aliases: ['Madrid'] },
          { en: 'Valencian Community', es: 'Comunidad Valenciana', tier: 2, aliases: ['Comunitat Valenciana'] },
          { en: 'Basque Country', es: 'País Vasco', tier: 2, aliases: ['Euskadi', 'Euskal Herria'] },
          { en: 'Galicia', es: 'Galicia', tier: 3 },
          { en: 'Castile and León', es: 'Castilla y León', tier: 3, aliases: ['Castilla Leon'] },
          { en: 'Aragon', es: 'Aragón', tier: 3 },
          { en: 'Region of Murcia', es: 'Región de Murcia', tier: 3, aliases: ['Murcia'] },
          { en: 'Canary Islands', es: 'Canarias', tier: 3, aliases: ['Islas Canarias'] },
          { en: 'Balearic Islands', es: 'Islas Baleares', tier: 4, aliases: ['Baleares', 'Illes Balears'] },
          { en: 'Asturias', es: 'Asturias', tier: 4, aliases: ['Principado de Asturias'] },
          { en: 'Castilla-La Mancha', es: 'Castilla-La Mancha', tier: 4, aliases: ['Castilla La Mancha'] },
          { en: 'Extremadura', es: 'Extremadura', tier: 4 },
          { en: 'Cantabria', es: 'Cantabria', tier: 5 },
          { en: 'Navarre', es: 'Navarra', tier: 5, aliases: ['Comunidad Foral de Navarra'] },
          { en: 'La Rioja', es: 'La Rioja', tier: 5 }
        ]
      },
      {
        id: 'rar-03', category: 'science',
        prompt: { en: 'Name a noble gas', es: 'Nombra un gas noble' },
        hint: { en: '7 valid answers — one rare pick: oganesson', es: '7 respuestas válidas; una poco común: oganesón' },
        answers: [
          { en: 'Helium', es: 'Helio', tier: 2 }, { en: 'Neon', es: 'Neón', tier: 2 }, { en: 'Argon', es: 'Argón', tier: 2 },
          { en: 'Krypton', es: 'Kriptón', tier: 4 }, { en: 'Xenon', es: 'Xenón', tier: 4 },
          { en: 'Radon', es: 'Radón', tier: 5 }, { en: 'Oganesson', es: 'Oganesón', tier: 5 }
        ]
      },
      {
        id: 'rar-04', category: 'film',
        prompt: { en: 'Name a film directed by Steven Spielberg', es: 'Nombra una película dirigida por Steven Spielberg' },
        hint: { en: '25 valid answers — one rare pick: Duel', es: '25 respuestas válidas; una poco común: El diablo sobre ruedas (Duel)' },
        answers: [
          { en: 'Jaws', es: 'Tiburón', tier: 2 }, { en: 'Jurassic Park', es: 'Parque Jurásico', tier: 2, aliases: ['Jurassic Park'] },
          { en: 'E.T.', es: 'E.T. el extraterrestre', tier: 2, aliases: ['ET', 'E.T. the Extra-Terrestrial', 'E.T.'] },
          { en: 'Raiders of the Lost Ark', es: 'En busca del arca perdida', tier: 2, aliases: ['Indiana Jones', 'Indiana Jones and the Raiders of the Lost Ark'] },
          { en: 'Schindler’s List', es: 'La lista de Schindler', tier: 2, aliases: ['Schindlers List'] },
          { en: 'Saving Private Ryan', es: 'Salvar al soldado Ryan', tier: 2 },
          { en: 'The Color Purple', es: 'El color púrpura', tier: 3 },
          { en: 'Catch Me If You Can', es: 'Atrápame si puedes', tier: 3 },
          { en: 'Minority Report', es: 'Minority Report', tier: 3, aliases: ['Informe minoritario'] },
          { en: 'The Terminal', es: 'La terminal', tier: 3 },
          { en: 'Ready Player One', es: 'Ready Player One', tier: 3 },
          { en: 'War of the Worlds', es: 'La guerra de los mundos', tier: 3 },
          { en: 'Indiana Jones and the Last Crusade', es: 'Indiana Jones y la última cruzada', tier: 3 },
          { en: 'Munich', es: 'Múnich', tier: 4 },
          { en: 'Lincoln', es: 'Lincoln', tier: 4 },
          { en: 'Bridge of Spies', es: 'El puente de los espías', tier: 4 },
          { en: 'The Post', es: 'Los archivos del Pentágono', tier: 4 },
          { en: 'The Adventures of Tintin', es: 'Las aventuras de Tintín', tier: 4 },
          { en: 'Empire of the Sun', es: 'El imperio del sol', tier: 4 },
          { en: 'Hook', es: 'Hook', tier: 4 },
          { en: 'The Fabelmans', es: 'Los Fabelmans', tier: 4 },
          { en: 'Duel', es: 'El diablo sobre ruedas', tier: 5 },
          { en: 'Always', es: 'Para siempre', tier: 5 },
          { en: 'The BFG', es: 'El buen amigo gigante', tier: 5 },
          { en: 'A.I. Artificial Intelligence', es: 'A.I. Inteligencia artificial', tier: 5, aliases: ['A.I.', 'AI'] }
        ]
      },
      {
        id: 'rar-05', category: 'music',
        prompt: { en: 'Name a musical instrument', es: 'Nombra un instrumento musical' },
        hint: { en: '34 valid answers — one rare pick: theremin', es: '34 respuestas válidas; una poco común: el theremín' },
        answers: [
          { en: 'Guitar', es: 'Guitarra', tier: 2 }, { en: 'Piano', es: 'Piano', tier: 2 }, { en: 'Violin', es: 'Violín', tier: 2 },
          { en: 'Drums', es: 'Batería', tier: 2, aliases: ['drum kit', 'drum set'] }, { en: 'Flute', es: 'Flauta', tier: 2 },
          { en: 'Trumpet', es: 'Trompeta', tier: 2 },
          { en: 'Saxophone', es: 'Saxofón', tier: 3 }, { en: 'Cello', es: 'Violonchelo', tier: 3 },
          { en: 'Clarinet', es: 'Clarinete', tier: 3 }, { en: 'Bass guitar', es: 'Bajo eléctrico', tier: 3, aliases: ['bass', 'bajo'] },
          { en: 'Ukulele', es: 'Ukelele', tier: 3 }, { en: 'Harmonica', es: 'Armónica', tier: 3 }, { en: 'Trombone', es: 'Trombón', tier: 3 },
          { en: 'Harp', es: 'Arpa', tier: 4 }, { en: 'Oboe', es: 'Oboe', tier: 4 }, { en: 'Banjo', es: 'Banjo', tier: 4 },
          { en: 'Accordion', es: 'Acordeón', tier: 4 }, { en: 'Xylophone', es: 'Xilófono', tier: 4 },
          { en: 'Bagpipes', es: 'Gaita', tier: 4 }, { en: 'Marimba', es: 'Marimba', tier: 4 }, { en: 'Sitar', es: 'Sitar', tier: 4 },
          { en: 'Timpani', es: 'Timbales', tier: 4 },
          { en: 'Theremin', es: 'Teremín', tier: 5 }, { en: 'Ocarina', es: 'Ocarina', tier: 5 },
          { en: 'Didgeridoo', es: 'Didgeridoo', tier: 5 }, { en: 'Harpsichord', es: 'Clavicémbalo', tier: 5 },
          { en: 'Bassoon', es: 'Fagot', tier: 5 }, { en: 'Piccolo', es: 'Flautín', tier: 5 }, { en: 'Balalaika', es: 'Balalaica', tier: 5 },
          { en: 'Koto', es: 'Koto', tier: 5 }, { en: 'Erhu', es: 'Erhu', tier: 5 }, { en: 'Guzheng', es: 'Guzheng', tier: 5 },
          { en: 'Mbira', es: 'Mbira', tier: 5 }, { en: 'Bodhrán', es: 'Bodhrán', tier: 5, aliases: ['bodhran'] }
        ]
      },
      {
        id: 'rar-06', category: 'world',
        prompt: { en: 'Name a country where Spanish is an official language', es: 'Nombra un país donde el español es lengua oficial' },
        hint: { en: '20 valid answers — one rare pick: Equatorial Guinea', es: '20 respuestas válidas; una poco común: Guinea Ecuatorial' },
        answers: [
          { en: 'Spain', es: 'España', tier: 2 }, { en: 'Mexico', es: 'México', tier: 2 }, { en: 'Argentina', es: 'Argentina', tier: 2 },
          { en: 'Colombia', es: 'Colombia', tier: 2 },
          { en: 'Peru', es: 'Perú', tier: 3 }, { en: 'Chile', es: 'Chile', tier: 3 }, { en: 'Cuba', es: 'Cuba', tier: 3 },
          { en: 'Guatemala', es: 'Guatemala', tier: 3 }, { en: 'Venezuela', es: 'Venezuela', tier: 3 }, { en: 'Ecuador', es: 'Ecuador', tier: 3 },
          { en: 'Bolivia', es: 'Bolivia', tier: 4 }, { en: 'Dominican Republic', es: 'República Dominicana', tier: 4 },
          { en: 'Honduras', es: 'Honduras', tier: 4 }, { en: 'El Salvador', es: 'El Salvador', tier: 4 }, { en: 'Nicaragua', es: 'Nicaragua', tier: 4 },
          { en: 'Costa Rica', es: 'Costa Rica', tier: 4 }, { en: 'Panama', es: 'Panamá', tier: 4 },
          { en: 'Uruguay', es: 'Uruguay', tier: 4 }, { en: 'Paraguay', es: 'Paraguay', tier: 4 },
          { en: 'Equatorial Guinea', es: 'Guinea Ecuatorial', tier: 5 }
        ]
      },
      {
        id: 'rar-07', category: 'space',
        prompt: { en: 'Name a planet or dwarf planet in our Solar System', es: 'Nombra un planeta o planeta enano del sistema solar' },
        hint: { en: '13 valid answers — one rare pick: Haumea', es: '13 respuestas válidas; una poco común: Haumea' },
        answers: [
          { en: 'Earth', es: 'Tierra', tier: 2 }, { en: 'Mars', es: 'Marte', tier: 2 }, { en: 'Jupiter', es: 'Júpiter', tier: 2 },
          { en: 'Saturn', es: 'Saturno', tier: 2 },
          { en: 'Venus', es: 'Venus', tier: 3 }, { en: 'Mercury', es: 'Mercurio', tier: 3 }, { en: 'Uranus', es: 'Urano', tier: 3 },
          { en: 'Neptune', es: 'Neptuno', tier: 3 },
          { en: 'Pluto', es: 'Plutón', tier: 4 },
          { en: 'Ceres', es: 'Ceres', tier: 5 }, { en: 'Eris', es: 'Eris', tier: 5 }, { en: 'Haumea', es: 'Haumea', tier: 5 },
          { en: 'Makemake', es: 'Makemake', tier: 5 }
        ]
      }
    ]
  };

  root.SABER_DATA = DATA;
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
