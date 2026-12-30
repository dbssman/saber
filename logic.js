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

  /* ---------------- mix presets (Mix Lab A/B) ---------------- */
  var PRESETS = {
    classic: { label: 'Classic', counts: { mc: 4, mag: 2, rarity: 2 },
      pattern: ['mc', 'mag', 'rarity', 'mc', 'mc', 'mag', 'rarity', 'mc'] },
    naming: { label: 'Naming', counts: { mc: 2, mag: 2, rarity: 4 },
      pattern: ['rarity', 'mc', 'rarity', 'mag', 'rarity', 'mc', 'rarity', 'mag'] }
  };

  function presetOf(preset) { return PRESETS[preset] ? preset : 'classic'; }

  function buildMix(data, rng, preset) {
    preset = presetOf(preset);
    var cfg = PRESETS[preset];
    var mc = shuffle(data.mc, rng).slice(0, cfg.counts.mc);
    var mag = shuffle(data.magnitude, rng).slice(0, cfg.counts.mag);
    var rar = shuffle(data.rarity, rng).slice(0, cfg.counts.rarity);
    var made = { mc: 0, mag: 0, rarity: 0 };
    var out = [];
    for (var i = 0; i < cfg.pattern.length; i++) {
      var kind = cfg.pattern[i];
      var pool = kind === 'mc' ? mc : (kind === 'mag' ? mag : rar);
      out.push({ kind: kind, item: pool[made[kind]++] });
    }
    return out;
  }

  /** Deterministic daily mix: everyone gets the same prompts for a date + preset. */
  function dailyMix(data, dateStr, preset) {
    preset = presetOf(preset);
    return buildMix(data, mulberry32(hashString('saber:daily:' + preset + ':' + dateStr)), preset);
  }

  /** Practice / Blitz / Archive random mix with the same 8-prompt format. */
  function practiceMix(data, rng, preset) {
    return buildMix(data, rng || Math.random, preset);
  }

  /* ---------------- numbers ---------------- */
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
        s = parts.join('');
      } else {
        s = parts[0] + '.' + (parts[1] || '0');
      }
    }
    var n = Number(s);
    if (!isFinite(n)) return NaN;
    return neg ? -n : n;
  }

  function magFactor(guess, answer) { return Math.max(guess / answer, answer / guess); }

  /** Fermi scoring: 5 within 15%, 4 within 1.5x, 3 within 2.5x, 2 within 5x, 1 within 10x, else 0. */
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

  /* ---------------- text + rarity matching ---------------- */
  function normalizeText(s) {
    return String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur[0] = i;
      for (j = 1; j <= lb; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      for (j = 0; j <= lb; j++) prev[j] = cur[j];
    }
    return prev[lb];
  }

  function answerNames(a) { return [a.en, a.es].concat(a.aliases || []); }

  /**
   * Find the rarity answer for the player's input.
   * Exact normalised match first (EN name, ES name, aliases); then tolerant matching:
   * whole-word containment (>= 5 chars) or a single-character typo (>= 6 chars).
   */
  function findRarityAnswer(prompt, input) {
    var n = normalizeText(input);
    if (!n) return null;
    var answers = prompt.answers || [], i, j;
    for (i = 0; i < answers.length; i++) {
      var names = answerNames(answers[i]);
      for (j = 0; j < names.length; j++) if (normalizeText(names[j]) === n) return answers[i];
    }
    if (n.length < 5) return null;
    for (i = 0; i < answers.length; i++) {
      var nm2 = answerNames(answers[i]);
      for (j = 0; j < nm2.length; j++) {
        var nn = normalizeText(nm2[j]);
        if (nn.length >= 5 && ((' ' + nn + ' ').indexOf(' ' + n + ' ') !== -1 ||
            (' ' + n + ' ').indexOf(' ' + nn + ' ') !== -1)) return answers[i];
        if (n.length >= 6 && Math.abs(nn.length - n.length) <= 1 && levenshtein(n, nn) <= 1) return answers[i];
      }
    }
    return null;
  }

  /** "Did you mean …?" suggestion for a non-matching answer. Returns {en, es, dist} or null. */
  function closestRarityName(prompt, input) {
    var n = normalizeText(input);
    if (n.length < 4) return null;
    var best = null, answers = prompt.answers || [];
    for (var i = 0; i < answers.length; i++) {
      var names = answerNames(answers[i]);
      for (var j = 0; j < names.length; j++) {
        var nn = normalizeText(names[j]);
        if (nn.length < 4) continue;
        var d = levenshtein(n, nn);
        var contained = (' ' + nn + ' ').indexOf(' ' + n + ' ') !== -1 || (' ' + n + ' ').indexOf(' ' + nn + ' ') !== -1;
        if (contained) d = Math.min(d, 1);
        if (d <= 2 && (!best || d < best.dist)) best = { en: names[j], es: names[j], dist: d };
      }
    }
    return best;
  }

  function rarityPoints(tier) { return Math.max(2, Math.min(5, Number(tier) || 2)); }

  function maxPointsFor() { return 5; }

  function emojiFor(points, max) {
    if (points >= max) return '\uD83D\uDFE9';
    if (points > 0) return '\uD83D\uDFE8';
    return '\u2B1C';
  }

  function formatNumber(n, lang) {
    try {
      return new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-US', { maximumFractionDigits: 2 }).format(n);
    } catch (e) { return String(n); }
  }

  function shareText(opts) {
    var lines = [];
    lines.push('Saber \u00B7 ' + (opts.dateLabel || opts.date));
    lines.push((opts.marks || []).join(''));
    lines.push(opts.score + '/' + opts.max + (opts.streak ? ' \u00B7 \uD83D\uDD25' + opts.streak : ''));
    return lines.join('\n');
  }

  function dayIndex(dateStr) {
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

  /* ---------------- simulated distributions ("Dive Log") ----------------
     No backend yet: answer shares come from the curated rarity tiers and
     simulated players are generated with a seeded RNG so every device shows
     the same "crowd" for a given day + mix. Replace with live counts later. */

  var TIER_WEIGHTS = { 2: 26, 3: 11, 4: 4, 5: 1 };

  /** Simulated answer share for every valid answer of a name-one prompt (sorted desc, sums to 100). */
  function rarityShares(prompt) {
    var answers = prompt.answers || [];
    var total = 0;
    answers.forEach(function (a) { total += (TIER_WEIGHTS[a.tier] || 1); });
    var out = answers.map(function (a) {
      return { answer: a, share: total ? (TIER_WEIGHTS[a.tier] || 1) / total * 100 : 0 };
    });
    out.sort(function (x, y) { return y.share - x.share || x.answer.en.localeCompare(y.answer.en); });
    return out;
  }

  function rarityShareFor(prompt, answer) {
    if (!answer) return 0;
    var s = rarityShares(prompt);
    for (var i = 0; i < s.length; i++) {
      if (s[i].answer === answer || (s[i].answer.en === answer.en && s[i].answer.tier === answer.tier)) return s[i].share;
    }
    return 0;
  }

  /** True when two rarity answer objects refer to the same answer (works for cloned records). */
  function sameRarityAnswer(a, b) {
    return !!(a && b && (a === b || (a.en === b.en && a.tier === b.tier)));
  }

  function gaussian(rng) {
    var u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /**
   * Simulate `n` players on a mix. Returns total scores + per-prompt crowd stats.
   * Assumptions (clearly simulated): 55% get a trivia question right; 15% skip an
   * estimate, the rest land within a log-normal factor (sigma 0.65); 12% skip a
   * name-one prompt, the rest pick answers with probability proportional to tier weight.
   */
  function simulateDive(mix, seed, n) {
    n = n || 2000;
    var rng = mulberry32(hashString('dive:' + seed));
    var scores = [];
    var perIndex = mix.map(function (c) { return { kind: c.kind, correct: 0, within2x: 0, answered: 0 }; });
    for (var p = 0; p < n; p++) {
      var total = 0;
      for (var i = 0; i < mix.length; i++) {
        var cur = mix[i], item = cur.item, pts = 0;
        if (cur.kind === 'mc') {
          if (rng() < 0.55) { pts = 5; perIndex[i].correct++; }
        } else if (cur.kind === 'mag') {
          if (rng() >= 0.15) {
            var f = Math.exp(gaussian(rng) * 0.65);
            var guess = f >= 1 ? item.answer * f : item.answer / f;
            pts = magPoints(guess, item.answer);
            if (f <= 2) perIndex[i].within2x++;
          }
        } else {
          if (rng() < 0.88) {
            perIndex[i].answered++;
            var shares = rarityShares(item), r = rng() * 100, acc = 0;
            for (var j = 0; j < shares.length; j++) {
              acc += shares[j].share;
              if (r <= acc) { pts = rarityPoints(shares[j].answer.tier); break; }
            }
          }
        }
        total += pts;
      }
      scores.push(total);
    }
    perIndex.forEach(function (d) {
      d.correctPct = Math.round(100 * d.correct / n);
      d.within2xPct = Math.round(100 * d.within2x / n);
      d.answeredPct = Math.round(100 * d.answered / n);
    });
    return { scores: scores, perIndex: perIndex };
  }

  /** Percentage of the simulated population that scored strictly lower than `score`. */
  function percentileOf(score, population) {
    if (!population || !population.length) return 0;
    var lower = 0;
    for (var i = 0; i < population.length; i++) if (population[i] < score) lower++;
    return Math.floor(100 * lower / population.length);
  }

  /** Display a simulated answer share: 13% · 5.2% · <1% (never a misleading 0% for a real answer). */
  function formatShare(share) {
    if (!(share > 0)) return '0%';
    if (share < 1) return '<1%';
    if (share < 10) return (Math.round(share * 10) / 10) + '%';
    return Math.round(share) + '%';
  }

  /** Score histogram with fixed bucket width (default 5): [{lo, hi, count}]. */
  function scoreHistogram(population, max, bucket) {
    bucket = bucket || 5;
    var n = Math.ceil((max + 1) / bucket);
    var out = [];
    for (var i = 0; i < n; i++) out.push({ lo: i * bucket, hi: Math.min(max, i * bucket + bucket - 1), count: 0 });
    (population || []).forEach(function (s) {
      var idx = Math.min(n - 1, Math.floor(s / bucket));
      if (idx < 0) idx = 0;
      out[idx].count++;
    });
    return out;
  }

  var api = {
    hashString: hashString, mulberry32: mulberry32, shuffle: shuffle,
    PRESETS: PRESETS, presetOf: presetOf, buildMix: buildMix,
    dailyMix: dailyMix, practiceMix: practiceMix,
    parseNumber: parseNumber, magFactor: magFactor, magPoints: magPoints,
    normalizeText: normalizeText, levenshtein: levenshtein,
    findRarityAnswer: findRarityAnswer, closestRarityName: closestRarityName,
    rarityPoints: rarityPoints, maxPointsFor: maxPointsFor, emojiFor: emojiFor,
    formatNumber: formatNumber, shareText: shareText, dayIndex: dayIndex, dateKey: dateKey,
    TIER_WEIGHTS: TIER_WEIGHTS, rarityShares: rarityShares, rarityShareFor: rarityShareFor,
    sameRarityAnswer: sameRarityAnswer,
    simulateDive: simulateDive, percentileOf: percentileOf, scoreHistogram: scoreHistogram, formatShare: formatShare
  };

  root.SaberLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
