/* Saber PoC — pure game logic (works in the browser and in Node for tests). */
(function (root) {
  'use strict';

  function hashString(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  var DAILY_PATTERN = ['mc', 'mag', 'rarity', 'mc', 'mc', 'mag', 'rarity', 'mc'];
  var DAILY_COUNTS = { mc: 4, mag: 2, rarity: 2 };

  function buildMix(data, rng) {
    var mc = shuffle(data.mc, rng).slice(0, DAILY_COUNTS.mc);
    var mag = shuffle(data.magnitude, rng).slice(0, DAILY_COUNTS.mag);
    var rar = shuffle(data.rarity, rng).slice(0, DAILY_COUNTS.rarity);
    var made = { mc: 0, mag: 0, rarity: 0 };
    var out = [];
    for (var i = 0; i < DAILY_PATTERN.length; i++) {
      var kind = DAILY_PATTERN[i];
      var pool = kind === 'mc' ? mc : (kind === 'mag' ? mag : rar);
      out.push({ kind: kind, item: pool[made[kind]++] });
    }
    return out;
  }

  /** Deterministic daily mix: everyone gets the same 8 prompts on the same local date. */
  function dailyMix(data, dateStr) {
    return buildMix(data, mulberry32(hashString('saber:daily:' + dateStr)));
  }

  /** Practice mix: random 8 prompts (same 4/2/2 format). */
  function practiceMix(data, rng) {
    return buildMix(data, rng || Math.random);
  }

  /** Parse a human number in EN or ES format: "384,400" / "384.400" / "2,5" / "2.5" / "86 billion"? (no words). */
  function parseNumber(raw) {
    if (raw == null) return NaN;
    var s = String(raw).trim().replace(/\s/g, '').replace(/[^\d.,\-]/g, '');
    if (!s) return NaN;
    var neg = s.charAt(0) === '-';
    s = s.replace(/-/g, '');
    if (!s) return NaN;
    if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
      var dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
      var thou = dec === ',' ? '.' : ',';
      s = s.split(thou).join('').replace(dec, '.');
    } else if (s.indexOf(',') !== -1 || s.indexOf('.') !== -1) {
      var sep = s.indexOf(',') !== -1 ? ',' : '.';
      var parts = s.split(sep);
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3)) {
        s = parts.join(''); // thousands separator
      } else {
        s = parts[0] + '.' + (parts[1] || '0'); // decimal separator
      }
    }
    var n = Number(s);
    if (!isFinite(n)) return NaN;
    return neg ? -n : n;
  }

  /** Error factor: 1 = exact, 2 = guess is 2x too big or 2x too small. */
  function magFactor(guess, answer) {
    return Math.max(guess / answer, answer / guess);
  }

  /** Fermi scoring: 5 pts within 15%, 4 within 1.5x, 3 within 2.5x, 2 within 5x, 1 within 10x, else 0. */
  function magPoints(guess, answer) {
    if (!isFinite(guess) || guess <= 0 || !isFinite(answer) || answer <= 0) return 0;
    var f = magFactor(guess, answer);
    if (f <= 1.15) return 5;
    if (f <= 1.5) return 4;
    if (f <= 2.5) return 3;
    if (f <= 5) return 2;
    if (f <= 10) return 1;
    return 0;
  }

  function normalizeText(s) {
    return String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Find the rarity answer matching the player's input (checks EN name, ES name and aliases). */
  function findRarityAnswer(prompt, input) {
    var n = normalizeText(input);
    if (!n) return null;
    var answers = prompt.answers || [];
    for (var i = 0; i < answers.length; i++) {
      var a = answers[i];
      var names = [a.en, a.es].concat(a.aliases || []);
      for (var j = 0; j < names.length; j++) {
        if (names[j] && normalizeText(names[j]) === n) return a;
      }
    }
    return null;
  }

  /** Tier 2..5 -> points 2..5. */
  function rarityPoints(tier) {
    return Math.max(2, Math.min(5, Number(tier) || 2));
  }

  function maxPointsFor(kind) {
    return 5; // every prompt is worth 0..5 points
  }

  function emojiFor(points, max) {
    if (points >= max) return '\uD83D\uDFE9'; // green
    if (points > 0) return '\uD83D\uDFE8';   // yellow
    return '\u2B1C';                          // white
  }

  function formatNumber(n, lang) {
    try {
      return new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-US', { maximumFractionDigits: 2 }).format(n);
    } catch (e) {
      return String(n);
    }
  }

  /** Share text: daily number/date, score, emoji grid, streak. */
  function shareText(opts) {
    var lines = [];
    var title = opts.lang === 'es' ? 'Saber' : 'Saber';
    lines.push(title + ' \u00B7 ' + (opts.dateLabel || opts.date) + (opts.lang === 'es' ? '' : ''));
    lines.push((opts.marks || []).join(''));
    lines.push(opts.score + '/' + opts.max + (opts.streak ? ' \u00B7 \uD83D\uDD25' + opts.streak : ''));
    return lines.join('\n');
  }

  function dayIndex(dateStr) {
    // days since 2026-01-01 (local date string YYYY-MM-DD)
    var p = dateStr.split('-');
    var t = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Math.floor((t - Date.UTC(2026, 0, 1)) / 86400000) + 1;
  }

  function dateKey(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  var api = {
    hashString: hashString, mulberry32: mulberry32, shuffle: shuffle,
    dailyMix: dailyMix, practiceMix: practiceMix,
    parseNumber: parseNumber, magFactor: magFactor, magPoints: magPoints,
    normalizeText: normalizeText, findRarityAnswer: findRarityAnswer,
    rarityPoints: rarityPoints, maxPointsFor: maxPointsFor, emojiFor: emojiFor,
    formatNumber: formatNumber, shareText: shareText, dayIndex: dayIndex, dateKey: dateKey
  };

  root.SaberLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
