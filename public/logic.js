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
    var trimmed = String(raw).trim().replace(/\s/g, '');
    if (!trimmed) return NaN;
    // Plain scientific notation (1e6, 1.5e6, 1,5e6) — before the letter strip below eats the "e".
    if (/^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(trimmed)) {
      var sci = Number(trimmed.replace(',', '.'));
      return isFinite(sci) ? sci : NaN;
    }
    var s = trimmed.replace(/[^\d.,\-]/g, '');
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
      // "1.000" / "12,500" are thousands; but "0.500" / "0,25" are decimals.
      var leadingZero = /^0+$/.test(parts[0]);
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && !leadingZero)) {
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

  /* Matching pipeline (EN + ES):
     1. char fold (ø/ł/ð/æ/ß…) + NFD diacritic strip + lowercase
     2. punctuation → spaces (E.T. == "E T"; hyphens/apostrophes safe)
     3. compact form (spaces removed) for abbreviation / typo scans
     4. tokens: article/filler removal, abbreviation expansion, stemming
     5. scoring: exact → compact → token-set (order/articles/plurals)
        → token alignment (fuzzy tokens) → whole-string edit distance
        → distinctive prefix. A confidence threshold separates accept
        from "did you mean" suggestions; nonsense scores nothing. */

  var CHAR_FOLD = {
    ø: 'o', Ø: 'o', ł: 'l', Ł: 'l', đ: 'd', Đ: 'd', ð: 'd', Ð: 'd',
    þ: 'th', Þ: 'th', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', ß: 'ss', ẞ: 'ss',
    ħ: 'h', Ħ: 'h', ŧ: 't', Ŧ: 't', ĸ: 'k', ŋ: 'n', Ŋ: 'n', ĳ: 'ij', Ĳ: 'ij'
  };

  /* Articles + filler words that should not decide a match. */
  var STOP_WORDS = {
    the: 1, a: 1, an: 1,
    el: 1, la: 1, los: 1, las: 1, un: 1, una: 1, unos: 1, unas: 1, al: 1, del: 1,
    of: 1, and: 1, or: 1, de: 1, y: 1, en: 1, van: 1, von: 1, der: 1, die: 1, das: 1
  };

  /* Common abbreviations expanded before comparison (tokens + compact acronyms). */
  var ABBREV = {
    st: 'saint', sts: 'saints', ft: 'fort', mt: 'mount', mts: 'mount',
    ave: 'avenue', av: 'avenue', blvd: 'boulevard', rd: 'road', dr: 'drive',
    jr: 'junior', sr: 'senior',
    usa: 'united states america', uk: 'united kingdom', uae: 'united arab emirates',
    drc: 'democratic republic congo', eu: 'european union', eeuu: 'estados unidos'
  };

  function normalizeText(s) {
    if (s == null) return '';
    var str = String(s).toLowerCase();
    var folded = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      folded += CHAR_FOLD[ch] != null ? CHAR_FOLD[ch] : ch;
    }
    str = folded.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return str.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function compactText(s) { return normalizeText(s).replace(/ /g, ''); }

  /* Conservative plural/stem normaliser: guitars→guitar, boxes→box,
     dishes→dish, cases→case. Words like Venus / Eris / bass are guarded. */
  function stemToken(w) {
    if (!w || w.length <= 3) return w;
    if (/(xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }

  function tokenize(s) {
    var words = normalizeText(s).split(' ').filter(Boolean);
    var out = [];
    words.forEach(function (w) {
      if (STOP_WORDS[w]) return;
      var exp = ABBREV[w];
      if (exp) {
        exp.split(' ').forEach(function (e) { if (e && !STOP_WORDS[e]) out.push(stemToken(e)); });
      } else {
        out.push(stemToken(w));
      }
    });
    return out;
  }

  function prepareQuery(input) {
    var norm = normalizeText(input);
    if (!norm) return null;
    var compact = norm.replace(/ /g, '');
    var toks = ABBREV[compact] ? tokenize(ABBREV[compact]) : tokenize(input);
    return { norm: norm, compact: compact, toks: toks };
  }

  /* Can one token stand in for another via a small typo?
     Short words (≤4 chars) must match exactly: otherwise "cube" → Cuba, "cube" → cute etc.
     Single-token typos of 5+ chars are handled by the whole-string edit layer. */
  function tokenFuzzyOK(a, b) {
    if (a === b) return true;
    if (a.length < 5 || b.length < 5) return false;
    var len = Math.max(a.length, b.length);
    var d = levenshtein(a, b);
    if (d === 1 && Math.abs(a.length - b.length) <= 1) return true;
    if (d <= 2 && len >= 8 && d / len <= 0.25 && Math.abs(a.length - b.length) <= 2) return true;
    return false;
  }

  /* Greedy minimum-distance alignment of two token lists (each token used once). */
  function alignTokens(qToks, cToks) {
    var pairs = [];
    for (var i = 0; i < qToks.length; i++) {
      for (var j = 0; j < cToks.length; j++) {
        var q = qToks[i], c = cToks[j];
        var d = levenshtein(q, c);
        if (q === c || tokenFuzzyOK(q, c)) pairs.push({ i: i, j: j, d: d });
      }
    }
    pairs.sort(function (a, b) { return a.d - b.d || a.i - b.i || a.j - b.j; });
    var usedQ = {}, usedC = {}, matched = 0, fuzzy = 0, dist = 0;
    pairs.forEach(function (p) {
      if (usedQ[p.i] || usedC[p.j]) return;
      usedQ[p.i] = 1; usedC[p.j] = 1;
      matched++; dist += p.d; if (p.d > 0) fuzzy++;
    });
    return { matched: matched, fuzzy: fuzzy, dist: dist };
  }

  var ACCEPT_MIN = 68;
  var SUGGEST_MIN = 48;

  /** Score one candidate name against a prepared query. Returns {score,kind,dist} or null. */
  function scoreCandidate(q, name) {
    var cNorm = normalizeText(name);
    if (!cNorm) return null;
    var cCompact = cNorm.replace(/ /g, '');
    var cToks = tokenize(name);

    if (q.norm === cNorm) return { score: 100, kind: 'exact', dist: 0 };
    if (q.compact.length >= 2 && q.compact === cCompact) return { score: 99, kind: 'exact', dist: 0 };

    var qt = q.toks, ct = cToks;
    var qSet = qt.slice().sort().join('|');
    var cSet = ct.slice().sort().join('|');
    if (qt.length && ct.length && qSet === cSet) return { score: 96, kind: 'tokens', dist: 0 };

    var best = null;
    function consider(score, kind, dist) { if (!best || score > best.score) best = { score: score, kind: kind, dist: dist || 0 }; }

    // A number the player typed must exist in the candidate (jaws 2 ≠ Jaws; Indiana Jones 3 alias is fine).
    var qNums = qt.filter(function (t) { return /[0-9]/.test(t); });
    var cNums = ct.filter(function (t) { return /[0-9]/.test(t); });
    var numsMismatch = qNums.some(function (t) { return cNums.indexOf(t) === -1; });
    if (numsMismatch) return best;

    if (qt.length && ct.length) {
      // Every query token found in the candidate (partial title / extra candidate words).
      var al = alignTokens(qt, ct);
      if (al.matched === qt.length) {
        var cCover = al.matched / ct.length;
        var strongSingle = qt.length === 1 && qt[0].length >= 6;
        var enough = cCover >= 0.5 || (ct.length - al.matched) <= 1 || strongSingle;
        if (enough) consider(88 - al.fuzzy * 6 - (cCover < 0.5 ? 6 : 0), al.fuzzy ? 'fuzzy-tokens' : 'tokens', al.dist);
      }
      // Every candidate token found in the query (player added context words).
      // Must be exact: "munich film" is fine, "french guiana" must not become Guyana.
      var al2 = alignTokens(ct, qt);
      if (al2.matched === ct.length && al2.fuzzy === 0) {
        var specific = ct.length >= 2 || (ct[0] && ct[0].length >= 5);
        if (specific) consider(82, 'context', al2.dist);
      }
    }

    // Whole-string edit distance on compact forms.
    if (q.compact.length >= 5 && cCompact.length >= 3) {
      var len = Math.max(q.compact.length, cCompact.length);
      var diff = Math.abs(q.compact.length - cCompact.length);
      var d = levenshtein(q.compact, cCompact);
      if (d === 1 && diff <= 1 && len >= 5) consider(86, 'typo', 1);
      else if (d <= 2 && diff <= 2 && len >= 8 && d / len <= 0.25) consider(72, 'typo', d);
    }

    // Distinctive prefix completion (argentin → argentina).
    if (qt.length === 1) {
      var qw = qt[0];
      for (var k = 0; k < ct.length; k++) {
        var cw = ct[k];
        if (qw.length >= 6 && cw.length > qw.length && cw.indexOf(qw) === 0 && qw.length / cw.length >= 0.7) {
          consider(70, 'prefix', cw.length - qw.length);
        }
      }
    }

    return best;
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

  function answerNames(a) {
    return [a.en, a.es].concat(a.aliases || []).concat(a.synonyms || []);
  }

  /**
   * Score the best answer for the player's input across every name
   * (EN, ES, aliases, synonyms). Returns {answer, score, kind, dist, name}
   * or null when nothing clears the acceptance threshold.
   */
  function matchRarity(prompt, input) {
    var q = prepareQuery(input);
    if (!q) return null;
    var answers = prompt.answers || [];
    var best = null;
    for (var i = 0; i < answers.length; i++) {
      var ans = answers[i];
      var names = answerNames(ans);
      for (var j = 0; j < names.length; j++) {
        var sc = scoreCandidate(q, names[j]);
        if (sc && (!best || sc.score > best.score)) {
          best = { answer: ans, score: sc.score, kind: sc.kind, dist: sc.dist, name: names[j] };
        }
      }
    }
    if (best && best.score >= ACCEPT_MIN) return best;
    return null;
  }

  /** Find the rarity answer for the player's input, or null. */
  function findRarityAnswer(prompt, input) {
    var m = matchRarity(prompt, input);
    return m ? m.answer : null;
  }

  /**
   * "Did you mean …?" suggestion for a non-matching answer. Reuses the scorer
   * and adds a looser typo net so near misses still get a suggestion while
   * gibberish (qqqqqq, Narnia for countries) returns null.
   * Returns {answer, en, es, name, dist, score} or null.
   */
  function closestRarityName(prompt, input) {
    var q = prepareQuery(input);
    if (!q || q.norm.length < 3) return null;
    var answers = prompt.answers || [];
    var best = null;
    function keep(cand) { if (cand && (!best || cand.score > best.score)) best = cand; }

    for (var i = 0; i < answers.length; i++) {
      var ans = answers[i];
      var names = answerNames(ans);
      for (var j = 0; j < names.length; j++) {
        var nm = names[j];
        var sc = scoreCandidate(q, nm);
        if (sc) keep({ answer: ans, name: nm, score: sc.score, dist: sc.dist });

        // Loose typo net for suggestions only (never used for acceptance).
        var cc = compactText(nm);
        if (cc.length >= 4 && q.compact.length >= 3) {
          var d = levenshtein(q.compact, cc);
          var len = Math.max(q.compact.length, cc.length);
          var diff = Math.abs(q.compact.length - cc.length);
          var sameStart = q.compact.charAt(0) === cc.charAt(0);
          var loose = false;
          if (d <= 1 && diff <= 1 && len >= 4) loose = true;
          else if (d <= 2 && diff <= 2 && len >= 5 && sameStart) loose = true;
          else if (len >= 9 && d <= 3 && diff <= 2 && d / len <= 0.3 && sameStart) loose = true;
          if (loose) keep({ answer: ans, name: nm, score: SUGGEST_MIN + 6 - d * 2 - diff, dist: d, loose: true });
        }
      }
    }
    if (!best || best.score < SUGGEST_MIN) return null;
    return { answer: best.answer, en: best.answer.en, es: best.answer.es, name: best.name, dist: best.dist, score: best.score };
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

  var SHARE_COPY = {
    en: {
      high: 'A near-perfect run. The trivia gods approve.',
      mid: 'A properly satisfying mix of smarts.',
      low: 'Warm-up done. Tomorrow’s mix is mine.',
      cta: 'Think you can beat my mix? Play Saber:'
    },
    es: {
      high: 'Casi perfecto. Los dioses del trivia aprueban.',
      mid: 'Un buen cóctel de ingenio, de los que enganchan.',
      low: 'Solo era el calentamiento. La de mañana es mía.',
      cta: '¿Te atreves a superar mi mezcla? Juega a Saber:'
    }
  };

  function shareText(opts) {
    var lang = opts.lang === 'es' ? 'es' : 'en';
    var c = SHARE_COPY[lang];
    var lines = [];
    lines.push('Saber · ' + (opts.dateLabel || opts.date));
    lines.push((opts.marks || []).join(''));
    lines.push(opts.score + '/' + opts.max + (opts.streak ? ' · 🔥' + opts.streak : ''));
    if (opts.max && typeof opts.score === 'number') {
      var ratio = opts.score / opts.max;
      lines.push(ratio >= 0.85 ? c.high : (ratio >= 0.5 ? c.mid : c.low));
    }
    lines.push(c.cta);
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
    normalizeText: normalizeText, compactText: compactText, tokenize: tokenize,
    stemToken: stemToken, prepareQuery: prepareQuery, scoreCandidate: scoreCandidate,
    matchRarity: matchRarity, levenshtein: levenshtein,
    ACCEPT_MIN: ACCEPT_MIN, SUGGEST_MIN: SUGGEST_MIN,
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
