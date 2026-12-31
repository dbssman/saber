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

  /* ---------------- kinds, categories & presets ----------------
     Mix kinds use short aliases: mag = magnitude (Fermi), rarity = name-one.
     Bank kinds match content/bank/<kind>.json and public/questions.js arrays. */
  var MIX_KINDS = ['mc', 'multi', 'numeric', 'mag', 'sizing', 'rarity'];
  var BANK_KINDS = ['mc', 'multi', 'numeric', 'magnitude', 'sizing', 'rarity'];
  var MIX_TO_BANK = { mc: 'mc', multi: 'multi', numeric: 'numeric', mag: 'magnitude', sizing: 'sizing', rarity: 'rarity' };
  var BANK_TO_MIX = { mc: 'mc', multi: 'multi', numeric: 'numeric', magnitude: 'mag', sizing: 'sizing', rarity: 'rarity' };

  /* Canonical daily scoring scale: fixed across all days so historical and
     future daily scores are always comparable on the same 0–40 scale. */
  var DAILY_PROMPT_COUNT = 8;
  var POINTS_PER_PROMPT = 5;
  var DAILY_MAX_POINTS = DAILY_PROMPT_COUNT * POINTS_PER_PROMPT;

  /**
   * Normalize any daily score onto the fixed DAILY_MAX_POINTS (40) scale.
   * Standard 8-prompt rounds (max === 40) pass through unchanged; shorter or
   * legacy rounds with a different max are scaled proportionally and clamped.
   */
  function normalizeDailyScore(score, max) {
    var s = Number(score);
    var m = Number(max);
    if (!isFinite(s) || s <= 0) return { score: 0, max: DAILY_MAX_POINTS };
    if (!isFinite(m) || m <= 0 || m === DAILY_MAX_POINTS) {
      return { score: Math.max(0, Math.min(DAILY_MAX_POINTS, Math.round(s))), max: DAILY_MAX_POINTS };
    }
    var scaled = Math.round((s * DAILY_MAX_POINTS) / m);
    return { score: Math.max(0, Math.min(DAILY_MAX_POINTS, scaled)), max: DAILY_MAX_POINTS };
  }

  var CATEGORY_IDS = ['geography', 'science', 'history', 'spain', 'world', 'space', 'biology', 'film', 'music', 'sport', 'landmark', 'time', 'everyday'];
  var CATEGORIES = {};
  CATEGORY_IDS.forEach(function (id) { CATEGORIES[id] = { id: id }; });

  var PRESETS = {
    classic: {
      label: 'Classic', name: { en: 'Classic', es: 'Clásica' },
      desc: { en: 'The original general mix: trivia, Fermi estimates and name-one.', es: 'La ronda general de siempre: trivia, estimaciones Fermi y «nombra uno».' },
      categories: ['*'], counts: { mc: 4, mag: 2, rarity: 2 },
      pattern: ['mc', 'mag', 'rarity', 'mc', 'mc', 'mag', 'rarity', 'mc'], daily: true, builtin: true
    },
    naming: {
      label: 'Naming', name: { en: 'Naming', es: 'Nombra uno' },
      desc: { en: 'More open name-one prompts: rare answers score more.', es: 'Más preguntas de «nombra uno»: las respuestas raras puntúan más.' },
      categories: ['*'], counts: { mc: 2, mag: 2, rarity: 4 },
      pattern: ['rarity', 'mc', 'rarity', 'mag', 'rarity', 'mc', 'rarity', 'mag'], daily: true, builtin: true
    },
    general: {
      label: 'Trivia only', name: { en: 'Trivia only', es: 'Solo trivia' },
      desc: { en: 'Pure trivia: single-choice and multiple-correct questions — no estimates or name-one.', es: 'Trivia pura: preguntas tipo test y de varias correctas, sin estimaciones ni «nombra uno».' },
      categories: ['*'], counts: { mc: 4, multi: 4 },
      pattern: ['mc', 'multi', 'mc', 'multi', 'mc', 'multi', 'mc', 'multi'], daily: true, builtin: true
    },
    full: {
      label: 'Full mix', name: { en: 'Full mix', es: 'Ronda completa' },
      desc: { en: 'All six question types in one round: trivia, multiple correct, numeric, Fermi, sizing and name-one.', es: 'Los seis tipos de pregunta en una ronda: trivia, varias correctas, numérica, Fermi, tamaño y «nombra uno».' },
      categories: ['*'], counts: { mc: 2, multi: 1, numeric: 1, mag: 1, sizing: 1, rarity: 2 },
      pattern: ['mc', 'numeric', 'rarity', 'multi', 'mag', 'sizing', 'mc', 'rarity'], daily: true, builtin: true
    },
    /* Legacy category-baked presets: kept so old saves, tournaments and
       challenge links keep resolving. New UI migrates them to a pure preset +
       separate category; they are not shown in the preset picker. */
    'geo-trivia': {
      label: 'Geography trivia', name: { en: 'Geography trivia', es: 'Trivia de geografía' },
      desc: { en: 'Single-choice and multiple-correct questions, all about geography.', es: 'Preguntas de opción única y de varias correctas, todas de geografía.' },
      categories: ['geography'], counts: { mc: 4, multi: 4 },
      pattern: ['mc', 'multi', 'mc', 'mc', 'multi', 'mc', 'multi', 'multi'], daily: true, builtin: true, legacy: true
    },
    'geo-classic': {
      label: 'Geography classic', name: { en: 'Geography classic', es: 'Geografía clásica' },
      desc: { en: 'Geography round with trivia, numeric facts, Fermi estimates and name-one rarity prompts.', es: 'Ronda de geografía con trivia, datos numéricos, estimaciones Fermi y «nombra uno».' },
      categories: ['geography'], counts: { mc: 3, numeric: 1, mag: 2, rarity: 2 },
      pattern: ['mc', 'numeric', 'rarity', 'mc', 'mag', 'mc', 'rarity', 'mag'], daily: true, builtin: true, legacy: true
    }
  };
  /* All resolvable built-ins (includes legacy aliases) vs the clean UI catalog:
     presets are category-agnostic recipes; category is always a separate choice. */
  var PRESET_IDS = ['general', 'geo-trivia', 'geo-classic', 'full', 'classic', 'naming'];
  var PRESET_CATALOG_IDS = ['classic', 'full', 'general', 'naming'];
  var FEATURED_PRESET_IDS = ['classic', 'full'];
  var LEGACY_PRESET_IDS = ['geo-trivia', 'geo-classic'];
  var LEGACY_PRESET_MIGRATION = {
    'geo-trivia': { preset: 'general', category: 'geography' },
    'geo-classic': { preset: 'classic', category: 'geography' }
  };

  /** Map a legacy category-baked preset to its pure preset + separate category. */
  function migratePresetSelection(presetId, category) {
    var legacy = LEGACY_PRESET_MIGRATION[presetId];
    if (!legacy) return { preset: presetId, category: category || 'all' };
    var cat = (category && category !== 'all' && CATEGORIES[category]) ? category : legacy.category;
    return { preset: legacy.preset, category: cat };
  }

  function presetOf(preset) {
    if (typeof preset === 'string' && PRESETS[preset]) return preset;
    if (preset && typeof preset === 'object' && PRESETS[preset.id]) return preset.id;
    return 'classic';
  }

  /** Resolve a preset id or preset object; unknown values fall back to classic. */
  function resolvePreset(preset) {
    if (preset && typeof preset === 'object' && Array.isArray(preset.pattern)) return preset;
    if (typeof preset === 'string' && PRESETS[preset]) return PRESETS[preset];
    return PRESETS.classic;
  }

  function bankForMixKind(data, kind) {
    var bankKind = MIX_TO_BANK[kind] || kind;
    return (data && Array.isArray(data[bankKind])) ? data[bankKind] : [];
  }

  function bankItems(data, kind) { return bankForMixKind(data, kind); }

  /** Preset recipe pattern (explicit pattern, or round-robin expansion of counts). */
  function patternForPreset(preset) {
    var p = resolvePreset(preset);
    if (Array.isArray(p.pattern) && p.pattern.length) return p.pattern.slice();
    var counts = p.counts || {};
    var rem = {}, pattern = [];
    MIX_KINDS.forEach(function (k) {
      var n = counts[k] == null ? 0 : Number(counts[k]) || 0;
      rem[k] = Math.max(0, Math.floor(n));
    });
    while (pattern.length < 64) {
      var added = false;
      for (var i = 0; i < MIX_KINDS.length; i++) {
        var kind = MIX_KINDS[i];
        if (rem[kind] > 0) { pattern.push(kind); rem[kind] -= 1; added = true; }
      }
      if (!added) break;
    }
    return pattern;
  }

  function countPattern(pattern) {
    var counts = {};
    MIX_KINDS.forEach(function (k) { counts[k] = 0; });
    (pattern || []).forEach(function (k) { if (counts[k] == null) counts[k] = 0; counts[k] += 1; });
    return counts;
  }

  /** Effective category filter for a preset with an optional single-category override. */
  function presetCategories(preset, category) {
    if (category && category !== 'all' && CATEGORIES[category]) return [category];
    var p = resolvePreset(preset);
    var cats = p && Array.isArray(p.categories) && p.categories.length ? p.categories : ['*'];
    return cats.slice();
  }

  /** All categories an item belongs to (primary + optional secondary tags). */
  function itemCategories(item) {
    if (!item) return [];
    var seen = {};
    var out = [];
    if (item.category) { seen[item.category] = true; out.push(item.category); }
    if (Array.isArray(item.categories)) {
      for (var i = 0; i < item.categories.length; i++) {
        var c = item.categories[i];
        if (c && !seen[c]) { seen[c] = true; out.push(c); }
      }
    }
    return out;
  }

  /** True if an item matches any category in `cats` (or '*' wildcard). */
  function itemMatchesCategories(item, cats) {
    if (!item) return false;
    if (!cats || cats.indexOf('*') !== -1) return true;
    var ic = itemCategories(item);
    for (var i = 0; i < ic.length; i++) {
      if (cats.indexOf(ic[i]) !== -1) return true;
    }
    return false;
  }

  /** Deterministically pick a wording variant if `item.variants` is present.
      Returns `item` unchanged (and consumes no RNG) when no variants exist. */
  function resolveItemVariant(kind, item, rng) {
    if (!item || !Array.isArray(item.variants) || !item.variants.length) return item;
    var field = kind === 'rarity' ? 'prompt' : 'question';
    var base = item[field];
    if (!base) return item;
    var choices = [base].concat(item.variants);
    var idx = Math.floor((rng ? rng() : Math.random()) * choices.length);
    if (idx === 0) return item;
    var copy = {};
    Object.keys(item).forEach(function (k) { copy[k] = item[k]; });
    copy[field] = choices[idx];
    return copy;
  }

  /* Legacy 4·2·2 / 2·2·4 draw order: kept byte-for-byte compatible with v1 seeds
     when items have no factKey/variants; avoids same-round factKey collisions
     and resolves wording variants when present. */
  function buildLegacyMix(data, rng, preset) {
    preset = presetOf(preset);
    var cfg = PRESETS[preset];
    var usedFacts = {};
    function pickDistinct(arr, count) {
      var shuffled = shuffle(arr, rng);
      var chosen = [];
      var fallback = [];
      for (var i = 0; i < shuffled.length && chosen.length < count; i++) {
        var it = shuffled[i];
        if (it && it.factKey && usedFacts[it.factKey]) {
          fallback.push(it);
          continue;
        }
        if (it && it.factKey) usedFacts[it.factKey] = true;
        chosen.push(it);
      }
      for (var j = 0; j < fallback.length && chosen.length < count; j++) {
        chosen.push(fallback[j]);
      }
      return chosen;
    }
    var mc = pickDistinct(data.mc, cfg.counts.mc);
    var mag = pickDistinct(data.magnitude, cfg.counts.mag);
    var rar = pickDistinct(data.rarity, cfg.counts.rarity);
    var made = { mc: 0, mag: 0, rarity: 0 };
    var out = [];
    for (var i = 0; i < cfg.pattern.length; i++) {
      var kind = cfg.pattern[i];
      var pool = kind === 'mc' ? mc : (kind === 'mag' ? mag : rar);
      var item = resolveItemVariant(kind, pool[made[kind]++], rng);
      out.push({ kind: kind, item: item });
    }
    return out;
  }

  /* Generalised recipe builder: filters by category (primary + secondary tags),
     draws each requested kind without replacement (preferring unused categories
     in general mixes and never repeating the same factKey in a round), then fills
     any shortfall from unused items of the same category. */
  function buildRecipeMix(data, rng, preset, category) {
    var p = resolvePreset(preset);
    var pattern = patternForPreset(p);
    var cats = presetCategories(p, category);
    var allCats = cats.indexOf('*') !== -1;
    var usedIds = {};
    var usedFacts = {};
    var usedCats = {};
    var pools = {};
    MIX_KINDS.forEach(function (k) {
      var items = bankForMixKind(data, k).filter(function (it) {
        return it && (allCats || itemMatchesCategories(it, cats)) && !usedIds[it.id];
      });
      pools[k] = shuffle(items, rng);
    });
    function pickFromPool(pool) {
      if (!pool || !pool.length) return null;
      if (allCats) {
        for (var j = 0; j < pool.length; j++) {
          var c = pool[j];
          if (c && !usedIds[c.id] && (!c.factKey || !usedFacts[c.factKey]) && (!c.category || !usedCats[c.category])) {
            pool.splice(j, 1);
            return c;
          }
        }
      }
      for (var k = 0; k < pool.length; k++) {
        var c2 = pool[k];
        if (c2 && !usedIds[c2.id] && (!c2.factKey || !usedFacts[c2.factKey])) {
          pool.splice(k, 1);
          return c2;
        }
      }
      while (pool.length) {
        var cand = pool.shift();
        if (cand && !usedIds[cand.id]) return cand;
      }
      return null;
    }
    var out = [];
    var deferred = [];
    for (var i = 0; i < pattern.length; i++) {
      var kind = pattern[i];
      var picked = pickFromPool(pools[kind]);
      if (picked) {
        usedIds[picked.id] = true;
        if (picked.factKey) usedFacts[picked.factKey] = true;
        if (picked.category) usedCats[picked.category] = true;
        out[i] = { kind: kind, item: resolveItemVariant(kind, picked, rng) };
      } else {
        deferred.push(i);
      }
    }
    if (deferred.length) {
      var leftovers = [];
      MIX_KINDS.forEach(function (k) {
        (pools[k] || []).forEach(function (it) {
          if (it && !usedIds[it.id] && (!it.factKey || !usedFacts[it.factKey])) leftovers.push({ kind: k, item: it });
        });
      });
      for (var d = 0; d < deferred.length && leftovers.length; d++) {
        var next = leftovers.shift();
        usedIds[next.item.id] = true;
        if (next.item.factKey) usedFacts[next.item.factKey] = true;
        out[deferred[d]] = { kind: next.kind, item: resolveItemVariant(next.kind, next.item, rng) };
      }
    }
    return out.filter(Boolean);
  }

  /** Build a mix for a built-in or custom preset, optionally scoped to one category. */
  function buildPresetMix(data, rng, preset, category) {
    var p = resolvePreset(preset);
    var id = typeof preset === 'string' ? preset : p.id;
    var catScoped = !!(category && category !== 'all' && CATEGORIES[category]);
    if (!catScoped && p === PRESETS[id] && (id === 'classic' || id === 'naming')) {
      return buildLegacyMix(data, rng, id);
    }
    return buildRecipeMix(data, rng, p, category);
  }

  /** Backwards-compatible alias for the original buildMix API. */
  function buildMix(data, rng, preset, category) {
    return buildPresetMix(data, rng || Math.random, preset, category);
  }

  /** Number of phrasing choices for an item: base prompt (0) + variants (1..n). */
  function variantCount(item) {
    return 1 + (item && Array.isArray(item.variants) ? item.variants.length : 0);
  }

  /** Resolve a scheduled phrasing index (0 = base wording, 1.. = variants).
      Returns null when the index is out of range or the variant is malformed. */
  function resolveScheduledVariant(kind, item, variantIndex) {
    if (!item) return null;
    var idx = variantIndex == null ? 0 : variantIndex;
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0) return null;
    var count = variantCount(item);
    if (idx >= count) return null;
    if (idx === 0) return item;
    var v = item.variants[idx - 1];
    if (!v || typeof v.en !== 'string' || !v.en || typeof v.es !== 'string' || !v.es) return null;
    var field = kind === 'rarity' ? 'prompt' : 'question';
    var copy = {};
    Object.keys(item).forEach(function (k) { copy[k] = item[k]; });
    copy[field] = { en: v.en, es: v.es };
    return copy;
  }

  function findItemInBanks(banks, kind, id) {
    if (!banks) return null;
    var bankKind = MIX_TO_BANK[kind] || kind;
    var list = banks[bankKind];
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  /** Stable id for a preset passed as a string or preset object. */
  function presetKeyOf(preset, resolved) {
    if (typeof preset === 'string') return preset;
    if (resolved && resolved.id) return resolved.id;
    if (resolved) {
      for (var k in PRESETS) {
        if (Object.prototype.hasOwnProperty.call(PRESETS, k) && PRESETS[k] === resolved) return k;
      }
    }
    return 'custom';
  }

  /** Resolve an exact frozen-schedule entry for date+preset (+ category).
      Returns null when the date/preset/category is not in the manifest, so the
      caller can fall back to the deterministic seeded builder. */
  function scheduledDailyMix(data, dateStr, preset, category, schedule, legacy) {
    var sched = schedule === undefined ? root.SABER_SCHEDULE : schedule;
    if (!sched || !sched.days || typeof sched.days !== 'object') return null;
    var day = sched.days[dateStr];
    if (!day || typeof day !== 'object') return null;
    var p = resolvePreset(preset);
    var key = presetKeyOf(preset, p);
    var catScoped = !!(category && category !== 'all' && CATEGORIES[category]);
    var catKey = catScoped ? category : 'all';
    var entry = day[key];
    if (!entry) return null;
    var slots = Array.isArray(entry) ? (catKey === 'all' ? entry : null) : (entry[catKey] || null);
    if (!Array.isArray(slots) || !slots.length) return null;
    var legacyBanks = legacy === undefined ? root.SABER_LEGACY_DATA : legacy;
    var out = [];
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i];
      if (!slot || typeof slot.id !== 'string') return null;
      var kind = slot.kind;
      if (!kind) return null;
      var item = findItemInBanks(data, kind, slot.id);
      if (!item) item = findItemInBanks(legacyBanks, kind, slot.id);
      if (!item) return null;
      var variant = slot.variant == null ? 0 : slot.variant;
      var resolved = resolveScheduledVariant(kind, item, variant);
      if (!resolved) return null;
      out.push({ kind: kind, item: resolved, variant: variant });
    }
    return out;
  }

  /** Deterministic daily mix for a built-in/custom preset + optional category.
      Manifest-first: dates in the frozen ahead-of-time schedule (window.schedule.js)
      always return the stored item ids + phrasing variants. Dates outside the
      manifest use the seeded fallback builder. */
  function dailyPresetMix(data, dateStr, preset, category, schedule, legacy) {
    var scheduled = scheduledDailyMix(data, dateStr, preset, category, schedule, legacy);
    if (scheduled) return scheduled;
    var p = resolvePreset(preset);
    var key = presetKeyOf(preset, p);
    var catScoped = !!(category && category !== 'all' && CATEGORIES[category]);
    var seed = 'saber:daily:' + key + (catScoped ? ':' + category : '') + ':' + dateStr;
    return buildPresetMix(data, mulberry32(hashString(seed)), preset, category);
  }

  /** Deterministic daily mix: everyone gets the same prompts for a date + preset. */
  function dailyMix(data, dateStr, preset, category) {
    return dailyPresetMix(data, dateStr, preset, category);
  }

  /** Practice / Blitz / Archive random mix with the same 8-prompt format. */
  function practicePresetMix(data, rng, preset, category) {
    return buildPresetMix(data, rng || Math.random, preset, category);
  }
  function practiceMix(data, rng, preset, category) {
    return practicePresetMix(data, rng, preset, category);
  }

  /** Composition preview for a preset + category (deterministic sample, no UI RNG). */
  function presetPreview(data, preset, category) {
    var p = resolvePreset(preset);
    var key = typeof preset === 'string' ? preset : (p.id || 'custom');
    var cat = category && category !== 'all' && CATEGORIES[category] ? category : 'all';
    var mix = buildPresetMix(data, mulberry32(hashString('saber:preview:' + key + ':' + cat)), preset, category);
    var counts = {};
    MIX_KINDS.forEach(function (k) { counts[k] = 0; });
    mix.forEach(function (x) { counts[x.kind] = (counts[x.kind] || 0) + 1; });
    return { mix: mix, counts: counts, length: mix.length, categories: presetCategories(p, category) };
  }

  /** Game modes compatible with a resolved mix (opt-in; UI hides the rest). */
  function modesForMix(mix) {
    var modes = [];
    if (!Array.isArray(mix) || !mix.length) return modes;
    if (mix.length >= 2) { modes.push('blitz'); modes.push('turn'); modes.push('golden'); }
    var hasGrid = mix.some(function (x) {
      return x && x.kind === 'rarity' && x.item && Array.isArray(x.item.answers) && x.item.answers.length >= 5;
    });
    if (hasGrid) modes.push('grid');
    return modes;
  }

  function slugifyPresetId(name) {
    var base = normalizeText(name).replace(/ /g, '-').replace(/-+/g, '-').slice(0, 28).replace(/^-|-$/g, '');
    return 'custom-' + (base || 'preset');
  }

  /** Validate + normalise a user-created 8-prompt preset. */
  function validateCustomPreset(raw) {
    var errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, errors: ['preset must be an object'], preset: null };
    }
    var name = raw.name;
    if (typeof name === 'string') name = { en: name.trim(), es: name.trim() };
    var nEn = name && typeof name.en === 'string' ? name.en.trim() : '';
    var nEs = name && typeof name.es === 'string' ? name.es.trim() : '';
    if (!nEn || !nEs) errors.push('name.en and name.es are required');
    if (nEn.length > 48 || nEs.length > 48) errors.push('name is too long (max 48)');
    var id = (typeof raw.id === 'string' && /^custom-[a-z0-9-]{1,44}$/.test(raw.id)) ? raw.id : slugifyPresetId(nEn || nEs);

    var cats = raw.categories;
    var cleanCats = [];
    if (!Array.isArray(cats) || !cats.length) {
      errors.push('categories must be a non-empty array');
    } else {
      for (var i = 0; i < cats.length; i++) {
        var c = cats[i];
        if (c === '*') { cleanCats = ['*']; break; }
        if (!CATEGORIES[c]) { errors.push('unknown category "' + c + '"'); continue; }
        if (cleanCats.indexOf(c) === -1) cleanCats.push(c);
      }
      if (!cleanCats.length) errors.push('categories must include "*" or valid category ids');
    }

    var pattern = null;
    if (Array.isArray(raw.pattern) && raw.pattern.length) {
      pattern = raw.pattern.slice();
      for (var p = 0; p < pattern.length; p++) {
        if (MIX_KINDS.indexOf(pattern[p]) === -1) errors.push('unknown question type "' + pattern[p] + '"');
      }
      if (pattern.length !== 8) errors.push('pattern must contain exactly 8 prompts (got ' + pattern.length + ')');
    } else {
      var counts = raw.counts;
      if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
        errors.push('counts or pattern is required');
      } else {
        var rem = {}, total = 0, bad = false;
        MIX_KINDS.forEach(function (k) {
          var value = counts[k];
          if (k === 'mag' && value == null && counts.magnitude != null) value = counts.magnitude;
          var n = value == null ? 0 : value;
          if (!Number.isInteger(n) || n < 0) { errors.push('counts.' + k + ' must be a non-negative integer'); bad = true; n = 0; }
          rem[k] = n; total += n;
        });
        if (!bad && total !== 8) errors.push('counts must add up to exactly 8 prompts (got ' + total + ')');
        var expanded = [];
        while (expanded.length < 8) {
          var added = false;
          for (var ki = 0; ki < MIX_KINDS.length; ki++) {
            var kind = MIX_KINDS[ki];
            if (rem[kind] > 0) { expanded.push(kind); rem[kind] -= 1; added = true; }
          }
          if (!added) break;
        }
        pattern = expanded;
      }
    }

    var modes = ['blitz', 'turn', 'golden', 'grid'];
    if (Array.isArray(raw.modes)) {
      modes = raw.modes.filter(function (m) { return ['blitz', 'turn', 'golden', 'grid'].indexOf(m) !== -1; });
    }

    if (errors.length) return { ok: false, errors: errors, preset: null };
    return {
      ok: true, errors: [],
      preset: {
        id: id, name: { en: nEn, es: nEs }, label: nEn, desc: null,
        categories: cleanCats, counts: countPattern(pattern), pattern: pattern,
        daily: false, builtin: false, custom: true, modes: modes
      }
    };
  }

  function isDateKey(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }

  /** Validate a custom or multi-day tournament definition. */
  function validateTournament(raw, customPresets) {
    var errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, errors: ['tournament must be an object'], tournament: null };
    }
    var name = raw.name;
    if (typeof name === 'string') name = { en: name.trim(), es: name.trim() };
    var nEn = name && typeof name.en === 'string' ? name.en.trim() : '';
    var nEs = name && typeof name.es === 'string' ? name.es.trim() : '';
    if (!nEn || !nEs) errors.push('name.en and name.es are required');
    if (nEn.length > 48 || nEs.length > 48) errors.push('name is too long (max 48)');
    var presetId = typeof raw.presetId === 'string' ? raw.presetId : '';
    var known = !!PRESETS[presetId];
    if (!known && Array.isArray(customPresets)) {
      known = customPresets.some(function (p) { return p && p.id === presetId; });
    }
    if (!known) errors.push('unknown presetId "' + presetId + '"');
    var category = raw.category == null ? 'all' : raw.category;
    if (category !== 'all' && !CATEGORIES[category]) errors.push('unknown category "' + category + '"');
    var days = raw.days == null ? 1 : raw.days;
    if (!Number.isInteger(days) || days < 1 || days > 14) errors.push('days must be an integer 1-14');
    var startDate = raw.startDate == null ? '' : raw.startDate;
    if (startDate && !isDateKey(startDate)) errors.push('startDate must be YYYY-MM-DD');
    var id = (typeof raw.id === 'string' && /^tour-[a-z0-9-]{1,44}$/.test(raw.id)) ? raw.id : null;
    if (errors.length) return { ok: false, errors: errors, tournament: null };
    return {
      ok: true, errors: [],
      tournament: {
        id: id || ('tour-' + hashString(nEn.toLowerCase() + ':' + presetId).toString(36)),
        name: { en: nEn, es: nEs }, presetId: presetId, category: category,
        days: days, startDate: startDate || null
      }
    };
  }

  /** Date key for a 0-based tournament day (UTC-safe). */
  function tournamentDayDate(startDate, dayIndex) {
    var base = isDateKey(startDate) ? startDate : dateKey(new Date());
    var p = base.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + (Number(dayIndex) || 0)));
    return dt.toISOString().slice(0, 10);
  }

  /* ---------------- numbers ----------------
     Grammar accepted by parseNumber(raw, lang):
       - optional leading sign "+" or "-" (negatives parse; estimates reject <= 0 later)
       - plain EN/ES numbers: 384,400 · 384.400 · 2,5 · 2.5 · 1,000,000 · 0.500
       - space thousands grouping (space, NBSP, narrow/thin space):
           1 000 · 12 345 · 1 000 000 · 1 234,5 · 1 234,56
       - leading/trailing decimal comma or dot: .5 · ,5 · 2. · 2,
       - scientific notation: 1e6 · 1.5e6 · 1,5e6 · 2E3 · 1e-6
         and multiplication forms: 1.5 × 10^6 · 1.5 x 10^6 · 1.5*10^6
       - fractions: 1/2 · 3/4 · mixed 1 1/2 · vulgar ½ ¼ ¾ ⅓ ⅔ (also 1½ / 1 ½)
       - suffix multipliers, case-insensitive, attached or spaced:
           k / thousand / mil              × 1e3
           m / million / millón / millones × 1e6
           bn / billion / b / mil millones × 1e9
           billón / billones / trillion    × 1e12
         ("billion" = 10^9 and "billón" = 10^12 — ES/EN false friends kept apart;
          "mil millones" = 10^9 as in Spanish.)
         Examples: 1.5k · 2,5 M · 3 millones · 2b · 1,5 mil millones · 2 billones.
     Anything else (garbage, unknown suffix, 1/0, malformed digit groups) returns NaN. */
  var VULGAR_FRACTIONS = {
    '½': [1, 2], '⅓': [1, 3], '⅔': [2, 3], '¼': [1, 4], '¾': [3, 4],
    '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5],
    '⅙': [1, 6], '⅚': [5, 6], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8]
  };

  var NUMBER_SUFFIXES = {
    k: 1e3, thousand: 1e3, thousands: 1e3, mil: 1e3,
    m: 1e6, million: 1e6, millions: 1e6, millon: 1e6, millones: 1e6,
    bn: 1e9, b: 1e9, billion: 1e9, billions: 1e9, millardo: 1e9, millardos: 1e9,
    billon: 1e12, billones: 1e12, trillion: 1e12, trillions: 1e12,
    trillon: 1e18, trillones: 1e18
  };

  function normalizeNumberInput(raw) {
    if (raw == null) return '';
    return String(raw)
      .replace(/\u2212/g, '-')
      .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isGroupedInt(s, sep) {
    var groups = s.split(sep);
    if (groups.length < 2) return false;
    if (!/^\d{1,3}$/.test(groups[0])) return false;
    for (var i = 1; i < groups.length; i++) {
      if (!/^\d{3}$/.test(groups[i])) return false;
    }
    return true;
  }

  /* Signless plain number with EN/ES separators and space grouping.
     With a lang, the locale's decimal separator wins ("42.195" EN = 42.195,
     "42,195" ES = 42.195). Without lang, the legacy heuristic stays. */
  function parsePlainNumber(s, lang) {
    if (!s) return NaN;
    s = s.trim();
    if (!s || !/^[0-9., ]+$/.test(s)) return NaN;
    // Space hundreds/thousands grouping: "1 000", "12 345", "1 234 567,89".
    if (s.indexOf(' ') !== -1) {
      if (!/^\d{1,3}(?: \d{3})+(?:[.,]\d*)?$/.test(s)) return NaN;
      s = s.replace(/ /g, '');
    }
    var hasDot = s.indexOf('.') !== -1, hasComma = s.indexOf(',') !== -1;
    var n;
    if (hasDot && hasComma) {
      var dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
      var thou = dec === ',' ? '.' : ',';
      var pos = s.lastIndexOf(dec);
      var intPart = s.slice(0, pos), fracPart = s.slice(pos + 1);
      if (fracPart && !/^\d+$/.test(fracPart)) return NaN;
      if (intPart.indexOf(dec) !== -1) return NaN;
      if (!isGroupedInt(intPart, thou)) return NaN;
      n = Number(intPart.split(thou).join('') + (fracPart ? '.' + fracPart : ''));
    } else if (hasDot || hasComma) {
      var sep = hasComma ? ',' : '.';
      var parts = s.split(sep);
      if (parts.length > 2) {
        if (!isGroupedInt(s, sep)) return NaN;
        n = Number(parts.join(''));
      } else {
        var a = parts[0], b = parts[1];
        if (!a && !b) return NaN;
        if (!a) {
          if (!/^\d+$/.test(b)) return NaN;
          n = Number('0.' + b);
        } else if (!b) {
          if (!/^\d+$/.test(a)) return NaN;
          n = Number(a);
        } else if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) {
          return NaN;
        } else if (lang === 'en') {
          if (hasComma && isGroupedInt(s, ',')) n = Number(a + b);
          else n = Number(a + '.' + b);
        } else if (lang === 'es') {
          if (hasDot && isGroupedInt(s, '.') && b.length === 3 && !/^0+$/.test(a) && a.length <= 3) n = Number(a + b);
          else n = Number(a + '.' + b);
        } else if (/^0+$/.test(a) || b.length !== 3 || a.length > 3) {
          // "0.500" / "0,500" / "2,5" are decimals; "384,400" is thousands.
          n = Number(a + '.' + b);
        } else {
          n = Number(a + b);
        }
      }
    } else {
      if (!/^\d+$/.test(s)) return NaN;
      n = Number(s);
    }
    return isFinite(n) ? n : NaN;
  }

  function parseUnsuffixedNumber(s, lang) {
    if (!s) return NaN;
    if (VULGAR_FRACTIONS[s]) return VULGAR_FRACTIONS[s][0] / VULGAR_FRACTIONS[s][1];
    var mv = s.match(/^(\d+)\s*([\u00BC-\u00BE\u2150-\u215E])$/);
    if (mv && VULGAR_FRACTIONS[mv[2]]) return Number(mv[1]) + VULGAR_FRACTIONS[mv[2]][0] / VULGAR_FRACTIONS[mv[2]][1];
    var fr = s.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (fr) {
      var den = Number(fr[2]);
      return den ? Number(fr[1]) / den : NaN;
    }
    var mix = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
    if (mix) {
      var mden = Number(mix[3]);
      return mden ? Number(mix[1]) + Number(mix[2]) / mden : NaN;
    }
    // Scientific notation: 1e6, 1.5e6, 1,5e6, 2E3, 1e-6.
    var sci = s.match(/^(.+?)\s*[eE]\s*([+-]?\d+)$/);
    if (sci && !/[eE]/.test(sci[1])) {
      var mant = parsePlainNumber(sci[1].trim(), lang);
      if (!isNaN(mant)) return mant * Math.pow(10, Number(sci[2]));
    }
    // Multiplication scientific notation: 1.5 × 10^6, 1.5 x 10^6, 1.5*10^6.
    var mul = s.match(/^(.+?)\s*(?:×|·|\*|[xX])\s*10\s*\^\s*([+-]?\d+)$/);
    if (mul) {
      var mm = parsePlainNumber(mul[1].trim(), lang);
      if (!isNaN(mm)) return mm * Math.pow(10, Number(mul[2]));
    }
    // Bare power notation: 10^9, 10^-3, 2^10.
    var pow = s.match(/^(.+?)\s*\^\s*([+-]?\d+)$/);
    if (pow) {
      var base = parsePlainNumber(pow[1].trim(), lang);
      if (!isNaN(base)) return Math.pow(base, Number(pow[2]));
    }
    return parsePlainNumber(s, lang);
  }

  function parseWithSuffix(s, lang) {
    // Spanish multi-word scale: "mil millones" = 10^9.
    var multi = s.match(/^(.+?)\s*(?:mil|miles)\s+(?:de\s+)?millones$/i);
    if (multi) {
      var baseMulti = parseUnsuffixedNumber(multi[1].trim(), lang);
      if (!isNaN(baseMulti)) return baseMulti * 1e9;
    }
    var m = s.match(/^(.*?)\s*([A-Za-z\u00C0-\u024F]+)$/);
    if (!m) return NaN;
    var prefix = m[1].trim();
    if (!prefix || /[eE\^]/.test(prefix)) return NaN;
    var suffix = m[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!Object.prototype.hasOwnProperty.call(NUMBER_SUFFIXES, suffix)) return NaN;
    var base = parseUnsuffixedNumber(prefix, lang);
    if (isNaN(base)) return NaN;
    return base * NUMBER_SUFFIXES[suffix];
  }

  function parseNumber(raw, lang) {
    var s = normalizeNumberInput(raw);
    if (!s) return NaN;
    var sign = 1;
    if (s.charAt(0) === '+' || s.charAt(0) === '-') {
      if (s.charAt(0) === '-') sign = -1;
      s = s.slice(1).trim();
      if (!s) return NaN;
    }
    var n = parseUnsuffixedNumber(s, lang);
    if (isNaN(n)) n = parseWithSuffix(s, lang);
    if (!isFinite(n)) return NaN;
    return sign * n;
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

  /* ---------------- new question-type scoring ---------------- */

  function normalizeMultiSet(values) {
    var seen = {}, out = [];
    (Array.isArray(values) ? values : []).forEach(function (v) {
      var n = Number(v);
      if (!Number.isInteger(n) || n < 0 || seen[n]) return;
      seen[n] = 1; out.push(n);
    });
    return out.sort(function (a, b) { return a - b; });
  }

  /** Exact-set check for multiple-correct questions (order and duplicates ignored). */
  function isMultiCorrect(selected, correct) {
    var a = normalizeMultiSet(selected), b = normalizeMultiSet(correct);
    if (!a.length && !b.length) return false;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  /** Multiple-correct scoring: +5 only when every correct option (and no wrong one) is selected. */
  function multiPoints(selected, correct) {
    return isMultiCorrect(selected, correct) ? 5 : 0;
  }

  function numericError(guess, answer) {
    if (!isFinite(guess) || guess <= 0 || !isFinite(answer) || answer <= 0) return Infinity;
    return Math.abs(guess - answer) / answer;
  }

  /** Numeric recall closeness: relative error ≤2% 5 · ≤10% 4 · ≤25% 3 · ≤50% 2 · ≤100% 1. */
  function numericPoints(guess, answer) {
    var e = numericError(guess, answer);
    if (!isFinite(e)) return 0;
    if (e <= 0.02) return 5;
    if (e <= 0.10) return 4;
    if (e <= 0.25) return 3;
    if (e <= 0.50) return 2;
    if (e <= 1.00) return 1;
    return 0;
  }

  function sizingBounds(item) {
    var min = item && isFinite(item.min) && item.min > 0 ? Number(item.min) : 0.1;
    var max = item && isFinite(item.max) && item.max > min ? Number(item.max) : min * 1000;
    if (item && isFinite(item.answer) && item.answer > max) max = item.answer * 2;
    if (item && isFinite(item.answer) && item.answer < min) min = item.answer / 2;
    return { min: min, max: max };
  }

  /** Log-scale slider position 0..1 → actual sizing value between min and max. */
  function sizingValueAt(t, min, max) {
    var f = isFinite(t) ? Math.max(0, Math.min(1, Number(t))) : 0.5;
    if (!(min > 0) || !(max > min)) return NaN;
    return min * Math.pow(max / min, f);
  }

  /** Inverse of sizingValueAt: actual value → 0..1 slider position. */
  function sizingTFor(value, min, max) {
    if (!(min > 0) || !(max > min) || !(value > 0)) return 0.5;
    return Math.max(0, Math.min(1, Math.log(value / min) / Math.log(max / min)));
  }

  /** Sizing scoring reuses Fermi factor bands on the ratio. */
  function sizingPoints(guess, answer) { return magPoints(guess, answer); }

  /* ---------------- game mode engines (pure, hot-seat) ---------------- */

  function normalizePlayers(players) {
    var out = [];
    (Array.isArray(players) ? players : []).slice(0, 2).forEach(function (p, i) {
      var name = typeof p === 'string' ? p : (p && p.name ? String(p.name) : '');
      name = name.trim().slice(0, 24) || ('P' + (i + 1));
      out.push({ name: name, score: 0, wedges: [] });
    });
    while (out.length < 2) out.push({ name: 'P' + (out.length + 1), score: 0, wedges: [] });
    return out;
  }

  /** Indices of players tied for the top score (all players when scores are level). */
  function gameWinners(state) {
    if (!state || !Array.isArray(state.players) || !state.players.length) return [];
    var max = -Infinity;
    state.players.forEach(function (p) { if (p.score > max) max = p.score; });
    var out = [];
    state.players.forEach(function (p, i) { if (p.score === max) out.push(i); });
    return out;
  }

  /* Turn-based duel (Trivial Pursuit style): alternate turns, pick a category,
     answer one prompt from it, earn a wedge for pts >= 4. */
  function createTurnGame(mix, players) {
    mix = Array.isArray(mix) ? mix : [];
    return {
      mode: 'turn', players: normalizePlayers(players), active: 0, used: [],
      phase: mix.length ? 'pick' : 'done', category: null, currentIdx: null,
      turnCount: 0, last: null, log: [], done: !mix.length
    };
  }

  function turnAvailableCategories(state, mix) {
    var out = [];
    if (!state || state.done || !Array.isArray(mix)) return out;
    for (var i = 0; i < mix.length; i++) {
      if (state.used.indexOf(i) !== -1) continue;
      var c = mix[i] && mix[i].item && mix[i].item.category;
      if (c && out.indexOf(c) === -1) out.push(c);
    }
    return out;
  }

  function turnPickCategory(state, mix, category) {
    if (!state || state.done || state.phase !== 'pick' || !Array.isArray(mix)) return false;
    for (var i = 0; i < mix.length; i++) {
      if (state.used.indexOf(i) !== -1) continue;
      if (mix[i].item && mix[i].item.category === category) {
        state.category = category; state.currentIdx = i; state.phase = 'question';
        return true;
      }
    }
    return false;
  }

  function turnAutoPick(state, mix) {
    if (!state || state.phase !== 'pick') return false;
    var cats = turnAvailableCategories(state, mix);
    if (cats.length === 1) return turnPickCategory(state, mix, cats[0]);
    return false;
  }

  function turnAnswer(state, mix, ans) {
    if (!state || state.phase !== 'question' || state.currentIdx == null || !mix[state.currentIdx]) return state;
    var idx = state.currentIdx, item = mix[idx].item, player = state.active;
    var pts = ans && isFinite(ans.pts) ? Number(ans.pts) : 0;
    var wedge = pts >= 4;
    state.players[player].score += pts;
    if (wedge && item.category && state.players[player].wedges.indexOf(item.category) === -1) {
      state.players[player].wedges.push(item.category);
    }
    state.used.push(idx);
    state.turnCount += 1;
    state.last = { player: player, idx: idx, ans: ans || null, wedge: wedge, category: item.category };
    state.log.push({ player: player, idx: idx, category: item.category, pts: pts, wedge: wedge });
    state.phase = 'feedback';
    return state;
  }

  function turnContinue(state, mix) {
    if (!state || state.phase !== 'feedback') return state;
    var total = Array.isArray(mix) ? mix.length : 0;
    if (state.used.length >= total) {
      state.done = true; state.phase = 'done'; state.currentIdx = null; state.last = null;
      return state;
    }
    state.active = (state.active + 1) % state.players.length;
    state.category = null; state.currentIdx = null; state.phase = 'pick'; state.last = null;
    return state;
  }

  /* Golden Bullet: one shooter banks points into a pot; a miss hands the whole
     pot to the opponent, clearing the section keeps it. Roles swap per section. */
  function createGoldenGame(mix, players, sections) {
    mix = Array.isArray(mix) ? mix : [];
    var n = mix.length;
    var secCount = Math.max(1, Math.min(Number(sections) || 2, Math.max(1, n)));
    var queues = [], start = 0;
    for (var s = 0; s < secCount; s++) {
      var size = Math.ceil((n - start) / (secCount - s));
      var q = [];
      for (var j = 0; j < size && start + j < n; j++) q.push(start + j);
      if (q.length) queues.push(q);
      start += size;
    }
    if (!queues.length) queues.push([]);
    return {
      mode: 'golden', players: normalizePlayers(players), active: 0, pot: 0,
      section: 0, sectionsTotal: queues.length, queues: queues, qPos: 0,
      currentIdx: n ? queues[0][0] : null, phase: n ? 'question' : 'done',
      last: null, lastAward: null, roundLog: [], log: [], done: !n
    };
  }

  function goldenAward(state, winner, reason) {
    var amount = state.pot;
    state.players[winner].score += amount;
    state.pot = 0;
    state.lastAward = { winner: winner, amount: amount, reason: reason, section: state.section };
    state.roundLog.push({ section: state.section, winner: winner, amount: amount, reason: reason });
  }

  function goldenAnswer(state, mix, ans) {
    if (!state || state.phase !== 'question' || state.currentIdx == null || !mix[state.currentIdx]) return state;
    var idx = state.currentIdx, shooter = state.active;
    var pts = ans && isFinite(ans.pts) ? Number(ans.pts) : 0;
    var good = pts >= 4;
    if (good) state.pot += pts;
    state.last = { player: shooter, idx: idx, ans: ans || null, good: good };
    state.log.push({ player: shooter, idx: idx, pts: pts, good: good });
    var q = state.queues[state.section];
    var lastInSection = state.qPos >= q.length - 1;
    if (!good) {
      goldenAward(state, (shooter + 1) % state.players.length, 'missed');
    } else if (lastInSection) {
      goldenAward(state, shooter, 'cleared');
    }
    state.phase = 'feedback';
    return state;
  }

  function goldenContinue(state, mix) {
    if (!state || state.phase !== 'feedback') return state;
    if (state.lastAward) {
      if (state.section + 1 >= state.sectionsTotal) {
        state.done = true; state.phase = 'done'; state.currentIdx = null; state.last = null;
        return state;
      }
      state.section += 1;
      state.qPos = 0;
      state.active = (state.active + 1) % state.players.length;
      state.currentIdx = state.queues[state.section][0];
      state.last = null; state.lastAward = null; state.phase = 'question';
      return state;
    }
    state.qPos += 1;
    state.currentIdx = state.queues[state.section][state.qPos];
    state.last = null; state.phase = 'question';
    return state;
  }

  /* Answer grid / board: many valid answers as concealed tiles. A valid new
     answer claims the tile and keeps the turn; a fail passes the turn. The
     board ends when all answers are found or both players fail back-to-back. */
  function createGridGame(item, players) {
    var source = item && Array.isArray(item.answers) ? item.answers : [];
    var answers = source.map(function (a) {
      return { en: a.en, es: a.es, tier: a.tier, found: false, owner: null, text: null };
    });
    return {
      mode: 'grid', itemId: item ? item.id : null, players: normalizePlayers(players),
      active: 0, answers: answers, foundCount: 0, total: answers.length,
      misses: 0, consecutiveMisses: 0, phase: answers.length ? 'play' : 'done',
      done: !answers.length, last: null, log: []
    };
  }

  function gridMiss(state, text, reason) {
    var from = state.active;
    state.misses += 1;
    state.consecutiveMisses += 1;
    state.last = { type: reason, player: from, text: text };
    state.log.push({ type: reason, player: from, text: text });
    state.active = (state.active + 1) % state.players.length;
    if (state.consecutiveMisses >= state.players.length) {
      state.done = true; state.phase = 'done';
    }
    return { ok: false, reason: reason, player: from, passTo: state.active, passes: true, done: state.done };
  }

  function gridGuess(state, item, raw) {
    if (!state || state.done) return { ok: false, reason: 'done', passes: false, done: true, passTo: state ? state.active : 0 };
    var txt = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!txt) return gridMiss(state, '', 'empty');
    var m = item ? matchRarity(item, txt) : null;
    if (!m) return gridMiss(state, txt, 'invalid');
    var idx = -1;
    for (var i = 0; i < item.answers.length; i++) {
      if (item.answers[i] === m.answer ||
        (item.answers[i].en === m.answer.en && item.answers[i].tier === m.answer.tier)) { idx = i; break; }
    }
    var slot = idx >= 0 ? state.answers[idx] : null;
    if (slot && !slot.found) {
      slot.found = true; slot.owner = state.active; slot.text = txt;
      state.foundCount += 1;
      state.consecutiveMisses = 0;
      var pts = rarityPoints(slot.tier);
      state.players[state.active].score += pts;
      state.last = { type: 'found', player: state.active, en: slot.en, es: slot.es, tier: slot.tier, pts: pts };
      state.log.push({ type: 'found', player: state.active, answer: slot.en, pts: pts });
      if (state.foundCount >= state.total) { state.done = true; state.phase = 'done'; }
      return { ok: true, reason: 'found', answer: slot, pts: pts, player: state.active, passes: false, done: state.done };
    }
    return gridMiss(state, txt, 'duplicate');
  }

  /* ---------------- units ----------------
     Unit registry per dimension. Every unit stores an exact factor to the
     dimension's SI-style base unit; conversion = value * from.factor / to.factor.
     `label`/`symbol` are the short bilingual display strings used in the UI,
     `name` is the long human name. Count-like questions have no dimension and
     therefore no selectable units (behaviour unchanged). */
  function U(id, dimension, factor, labelEn, labelEs, nameEn, nameEs) {
    return {
      id: id, dimension: dimension, factor: factor,
      label: { en: labelEn, es: labelEs },
      symbol: { en: labelEn, es: labelEs },
      name: { en: nameEn, es: nameEs }
    };
  }

  var UNITS = {
    // length — base metre (m)
    mm: U('mm', 'length', 0.001, 'mm', 'mm', 'millimetre', 'milímetro'),
    cm: U('cm', 'length', 0.01, 'cm', 'cm', 'centimetre', 'centímetro'),
    m: U('m', 'length', 1, 'm', 'm', 'metre', 'metro'),
    km: U('km', 'length', 1000, 'km', 'km', 'kilometre', 'kilómetro'),
    mi: U('mi', 'length', 1609.344, 'mi', 'mi', 'mile', 'milla'),
    ft: U('ft', 'length', 0.3048, 'ft', 'ft', 'foot', 'pie'),
    // mass — base gram (g)
    g: U('g', 'mass', 1, 'g', 'g', 'gram', 'gramo'),
    kg: U('kg', 'mass', 1000, 'kg', 'kg', 'kilogram', 'kilogramo'),
    t: U('t', 'mass', 1e6, 't', 't', 'tonne', 'tonelada'),
    lb: U('lb', 'mass', 453.59237, 'lb', 'lb', 'pound', 'libra'),
    oz: U('oz', 'mass', 28.349523125, 'oz', 'oz', 'ounce', 'onza'),
    // time — base second (s); year = 365.25 days
    s: U('s', 'time', 1, 's', 's', 'second', 'segundo'),
    min: U('min', 'time', 60, 'min', 'min', 'minute', 'minuto'),
    h: U('h', 'time', 3600, 'h', 'h', 'hour', 'hora'),
    day: U('day', 'time', 86400, 'day', 'día', 'day', 'día'),
    year: U('year', 'time', 31557600, 'year', 'año', 'year', 'año'),
    // volume — base litre (L); gal = US liquid gallon
    mL: U('mL', 'volume', 0.001, 'mL', 'mL', 'millilitre', 'mililitro'),
    L: U('L', 'volume', 1, 'L', 'L', 'litre', 'litro'),
    m3: U('m3', 'volume', 1000, 'm³', 'm³', 'cubic metre', 'metro cúbico'),
    gal: U('gal', 'volume', 3.785411784, 'gal (US)', 'gal (EE. UU.)', 'US gallon', 'galón (EE. UU.)'),
    // area — base square metre (m²)
    m2: U('m2', 'area', 1, 'm²', 'm²', 'square metre', 'metro cuadrado'),
    km2: U('km2', 'area', 1e6, 'km²', 'km²', 'square kilometre', 'kilómetro cuadrado'),
    ha: U('ha', 'area', 1e4, 'ha', 'ha', 'hectare', 'hectárea'),
    mi2: U('mi2', 'area', 2589988.110336, 'mi²', 'mi²', 'square mile', 'milla cuadrada'),
    acre: U('acre', 'area', 4046.8564224, 'acre', 'acre', 'acre', 'acre'),
    // speed — base metre per second (m/s)
    ms: U('ms', 'speed', 1, 'm/s', 'm/s', 'metre per second', 'metro por segundo'),
    kmh: U('kmh', 'speed', 1000 / 3600, 'km/h', 'km/h', 'kilometre per hour', 'kilómetro por hora'),
    mph: U('mph', 'speed', 1609.344 / 3600, 'mph', 'mph', 'mile per hour', 'milla por hora'),
    kn: U('kn', 'speed', 1852 / 3600, 'kn', 'kn', 'knot', 'nudo')
  };

  var DIMENSIONS = {
    length: { id: 'length', baseUnit: 'm', base: 'm', units: ['mm', 'cm', 'm', 'km', 'mi', 'ft'], label: { en: 'length', es: 'longitud' } },
    mass: { id: 'mass', baseUnit: 'g', base: 'g', units: ['g', 'kg', 't', 'lb', 'oz'], label: { en: 'mass', es: 'masa' } },
    time: { id: 'time', baseUnit: 's', base: 's', units: ['s', 'min', 'h', 'day', 'year'], label: { en: 'time', es: 'tiempo' } },
    volume: { id: 'volume', baseUnit: 'L', base: 'L', units: ['mL', 'L', 'm3', 'gal'], label: { en: 'volume', es: 'volumen' } },
    area: { id: 'area', baseUnit: 'm2', base: 'm2', units: ['m2', 'km2', 'ha', 'mi2', 'acre'], label: { en: 'area', es: 'área' } },
    speed: { id: 'speed', baseUnit: 'ms', base: 'ms', units: ['ms', 'kmh', 'mph', 'kn'], label: { en: 'speed', es: 'velocidad' } }
  };

  /* Textual unit labels found in question bank `unit.en` / `unit.es` → unit id.
     Count-like words (beats, people, neurons, Earths, member states, …) are
     intentionally absent so they resolve to null and keep the static pill. */
  var UNIT_TEXT_MAP = {
    mm: 'mm', millimetre: 'mm', millimetres: 'mm', millimeter: 'mm', millimeters: 'mm', 'milímetro': 'mm', 'milímetros': 'mm', milimetro: 'mm', milimetros: 'mm',
    cm: 'cm', centimetre: 'cm', centimetres: 'cm', centimeter: 'cm', centimeters: 'cm', 'centímetro': 'cm', 'centímetros': 'cm', centimetro: 'cm', centimetros: 'cm',
    m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm', metro: 'm', metros: 'm',
    km: 'km', kilometre: 'km', kilometres: 'km', kilometer: 'km', kilometers: 'km', 'kilómetro': 'km', 'kilómetros': 'km', kilometro: 'km', kilometros: 'km',
    mi: 'mi', mile: 'mi', miles: 'mi', milla: 'mi', millas: 'mi',
    ft: 'ft', foot: 'ft', feet: 'ft', pie: 'ft', pies: 'ft',
    g: 'g', gram: 'g', grams: 'g', gramo: 'g', gramos: 'g',
    kg: 'kg', kilogram: 'kg', kilograms: 'kg', kilogramme: 'kg', kilogrammes: 'kg', kilogramo: 'kg', kilogramos: 'kg',
    t: 't', tonne: 't', tonnes: 't', ton: 't', tons: 't', tonelada: 't', toneladas: 't',
    lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', libra: 'lb', libras: 'lb',
    oz: 'oz', ounce: 'oz', ounces: 'oz', onza: 'oz', onzas: 'oz',
    s: 's', sec: 's', second: 's', seconds: 's', segundo: 's', segundos: 's',
    min: 'min', mins: 'min', minute: 'min', minutes: 'min', minuto: 'min', minutos: 'min',
    h: 'h', hr: 'h', hour: 'h', hours: 'h', hora: 'h', horas: 'h',
    day: 'day', days: 'day', 'día': 'day', 'días': 'day', dia: 'day', dias: 'day',
    year: 'year', years: 'year', 'año': 'year', 'años': 'year', ano: 'year', anos: 'year',
    ml: 'mL', millilitre: 'mL', millilitres: 'mL', milliliter: 'mL', milliliters: 'mL', 'mililitro': 'mL', 'mililitros': 'mL',
    l: 'L', litre: 'L', litres: 'L', liter: 'L', liters: 'L', litro: 'L', litros: 'L',
    m3: 'm3', 'm³': 'm3', 'cubic metre': 'm3', 'cubic meter': 'm3', 'metro cúbico': 'm3',
    gal: 'gal', gallon: 'gal', gallons: 'gal', 'galón': 'gal', 'galones': 'gal',
    m2: 'm2', 'm²': 'm2', 'square metre': 'm2', 'square meter': 'm2', 'metro cuadrado': 'm2',
    km2: 'km2', 'km²': 'km2', 'square kilometre': 'km2', 'square kilometer': 'km2', 'kilómetro cuadrado': 'km2',
    ha: 'ha', hectare: 'ha', hectares: 'ha', 'hectárea': 'ha', 'hectáreas': 'ha', hectarea: 'ha', hectareas: 'ha',
    mi2: 'mi2', 'mi²': 'mi2', 'square mile': 'mi2', 'milla cuadrada': 'mi2',
    acre: 'acre', acres: 'acre',
    'm/s': 'ms', 'metre per second': 'ms', 'meter per second': 'ms', 'metro por segundo': 'ms',
    'km/h': 'kmh', kmh: 'kmh', kph: 'kmh', 'kilometre per hour': 'kmh', 'kilometer per hour': 'kmh', 'kilómetro por hora': 'kmh',
    mph: 'mph', 'mile per hour': 'mph', 'milla por hora': 'mph',
    kn: 'kn', knot: 'kn', knots: 'kn', nudo: 'kn', nudos: 'kn'
  };

  function unitInfo(id) {
    return (typeof id === 'string' && Object.prototype.hasOwnProperty.call(UNITS, id)) ? UNITS[id] : null;
  }

  function unitLabel(id, lang) {
    var info = unitInfo(id);
    if (!info) return '';
    var l = lang === 'es' ? 'es' : 'en';
    return (info.label && (info.label[l] || info.label.en)) || (info.symbol && (info.symbol[l] || info.symbol.en)) || id;
  }

  function itemUnitTexts(item) {
    var u = item && item.unit;
    if (!u) return [];
    if (typeof u === 'string') return [u];
    var out = [];
    if (u.en != null) out.push(u.en);
    if (u.es != null) out.push(u.es);
    return out;
  }

  function unitIdFromText(text) {
    if (text == null) return null;
    var key = String(text).trim().toLowerCase().replace(/\s+/g, ' ');
    return Object.prototype.hasOwnProperty.call(UNIT_TEXT_MAP, key) ? UNIT_TEXT_MAP[key] : null;
  }

  /** Dimension id for an estimate item (declared `dimension` or inferred from unit text), or null. */
  function itemDimension(item) {
    if (!item) return null;
    if (item.dimension && Object.prototype.hasOwnProperty.call(DIMENSIONS, item.dimension)) return item.dimension;
    var texts = itemUnitTexts(item);
    for (var i = 0; i < texts.length; i++) {
      var uid = unitIdFromText(texts[i]);
      if (uid && UNITS[uid]) return UNITS[uid].dimension;
    }
    return null;
  }

  /** Canonical unit id the item's answer is expressed in (e.g. 'km'), or null for counts. */
  function itemBaseUnit(item) {
    if (!item) return null;
    var dim = itemDimension(item);
    var texts = itemUnitTexts(item);
    for (var i = 0; i < texts.length; i++) {
      var uid = unitIdFromText(texts[i]);
      if (uid && UNITS[uid] && (!dim || UNITS[uid].dimension === dim)) return uid;
    }
    return null;
  }

  /** Selectable unit ids for an item (registry order; optional item.allowedUnits narrows it). */
  function unitsForItem(item) {
    var dim = itemDimension(item);
    if (!dim) return [];
    var all = DIMENSIONS[dim].units;
    if (item && Array.isArray(item.allowedUnits) && item.allowedUnits.length) {
      var allowed = [];
      for (var i = 0; i < all.length; i++) {
        if (item.allowedUnits.indexOf(all[i]) !== -1) allowed.push(all[i]);
      }
      if (allowed.length) return allowed;
    }
    return all.slice();
  }

  function convertUnit(value, fromId, toId) {
    var from = unitInfo(fromId), to = unitInfo(toId);
    if (!from || !to || from.dimension !== to.dimension) return NaN;
    if (value == null || value === '') return NaN;
    var n = Number(value);
    if (!isFinite(n)) return NaN;
    if (fromId === toId) return n;
    return n * from.factor / to.factor;
  }

  function convertToItemUnit(value, fromUnitId, item) {
    if (value == null || value === '') return NaN;
    var n = Number(value);
    if (!isFinite(n)) return NaN;
    var base = itemBaseUnit(item);
    if (!base) return (fromUnitId == null || fromUnitId === '') ? n : NaN;
    if (fromUnitId == null || fromUnitId === '') fromUnitId = base;
    return convertUnit(n, fromUnitId, base);
  }

  /**
   * Parse an estimate answer in the selected unit and convert it to the item's
   * canonical unit. Estimates must be finite and > 0.
   * Returns { ok, value, entered, unitId, raw, error? }.
   */
  function resolveMagnitudeGuess(raw, unitId, item, lang) {
    var rawStr = raw == null ? '' : String(raw);
    var base = itemBaseUnit(item);
    var allowed = unitsForItem(item);
    var chosen = null;
    if (base) {
      chosen = (unitId && allowed.indexOf(unitId) !== -1) ? unitId : base;
    }
    var parsed = parseNumber(rawStr, lang);
    if (!isFinite(parsed)) {
      return { ok: false, value: NaN, entered: NaN, unitId: chosen, raw: rawStr, error: 'formErrMag' };
    }
    if (parsed <= 0) {
      return { ok: false, value: NaN, entered: parsed, unitId: chosen, raw: rawStr, error: 'formErrMagRange' };
    }
    var value = base ? convertUnit(parsed, chosen, base) : parsed;
    if (!isFinite(value) || value <= 0) {
      return { ok: false, value: NaN, entered: parsed, unitId: chosen, raw: rawStr, error: 'formErrMagRange' };
    }
    return { ok: true, value: value, entered: parsed, unitId: chosen, raw: rawStr };
  }

  /* Matching pipeline v3 (EN + ES):
     1. char fold (ø/ł/ð/æ/ß…) + NFD diacritic strip + lowercase; apostrophes
        dropped so possessives/elisions do not create stray tokens
     2. punctuation → spaces (E.T. == "E T"; hyphens safe); compact form
     3. tokens: bilingual article/filler removal, abbreviation expansion,
        number-format canonicalisation (Arabic, EN/ES words, Roman numerals,
        ordinals) and language-aware plural/stem forms
     4. scoring: exact → compact → token-set (order/articles/plurals/aliases)
        → token alignment (typos, context words) → whole-string edit distance
        → distinctive prefix. A confidence threshold separates accept from
        "did you mean" suggestions; nonsense scores nothing. */

  var CHAR_FOLD = {
    ø: 'o', Ø: 'o', ł: 'l', Ł: 'l', đ: 'd', Đ: 'd', ð: 'd', Ð: 'd',
    þ: 'th', Þ: 'th', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', ß: 'ss', ẞ: 'ss',
    ħ: 'h', Ħ: 'h', ŧ: 't', Ŧ: 't', ĸ: 'k', ŋ: 'n', Ŋ: 'n', ĳ: 'ij', Ĳ: 'ij',
    ı: 'i', İ: 'i'
  };

  /* Articles, prepositions and fillers that should not decide a match (EN + ES). */
  var STOP_WORDS = {
    the: 1, a: 1, an: 1, of: 1, and: 1, or: 1, at: 1, in: 1, on: 1,
    el: 1, la: 1, los: 1, las: 1, un: 1, una: 1, unos: 1, unas: 1, al: 1, del: 1, lo: 1,
    de: 1, en: 1, van: 1, von: 1, der: 1, die: 1, das: 1
  };

  /* Common abbreviations expanded before comparison (tokens + compact acronyms). */
  var ABBREV = {
    st: 'saint', sts: 'saints', ft: 'fort', mt: 'mount', mts: 'mount',
    ave: 'avenue', av: 'avenue', blvd: 'boulevard', rd: 'road', dr: 'doctor',
    jr: 'junior', sr: 'senior',
    usa: 'united states america', us: 'united states', uk: 'united kingdom',
    uae: 'united arab emirates', ru: 'reino unido', gb: 'great britain',
    rep: 'republic', drc: 'democratic republic congo', eu: 'european union',
    eeuu: 'estados unidos'
  };

  /* Number words (EN + ES) canonicalised to Arabic digits so "Apollo XI",
     "Apolo once" and "Apollo 11" all compare equal. */
  var NUMBER_WORDS = {
    zero: 0, cero: 0,
    one: 1, uno: 1, two: 2, dos: 2, three: 3, tres: 3, four: 4, cuatro: 4,
    five: 5, cinco: 5, six: 6, seis: 6, seven: 7, siete: 7, eight: 8, ocho: 8,
    nine: 9, nueve: 9, ten: 10, diez: 10, eleven: 11, once: 11, twelve: 12, doce: 12,
    thirteen: 13, trece: 13, fourteen: 14, catorce: 14, fifteen: 15, quince: 15,
    sixteen: 16, dieciseis: 16, seventeen: 17, diecisiete: 17, eighteen: 18, dieciocho: 18,
    nineteen: 19, diecinueve: 19, twenty: 20, veinte: 20, thirty: 30, treinta: 30,
    forty: 40, cuarenta: 40, fifty: 50, cincuenta: 50, sixty: 60, sesenta: 60,
    seventy: 70, setenta: 70, eighty: 80, ochenta: 80, ninety: 90, noventa: 90,
    hundred: 100, cien: 100, ciento: 100, thousand: 1000, mil: 1000,
    first: 1, primero: 1, primera: 1, second: 2, segundo: 2, segunda: 2,
    third: 3, tercero: 3, tercera: 3, fourth: 4, cuarto: 4, cuarta: 4,
    fifth: 5, quinto: 5, quinta: 5, sixth: 6, sexto: 6, sexta: 6,
    seventh: 7, septimo: 7, septima: 7, eighth: 8, octavo: 8, octava: 8,
    ninth: 9, noveno: 9, novena: 9, tenth: 10, decimo: 10, decima: 10,
    eleventh: 11, undecimo: 11, undecima: 11, twelfth: 12,
    veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
    veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29
  };

  var ROMAN_VALUE = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  var ROMAN_RE = /^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

  /* English irregular plurals plus Spanish consonant plurals are handled through
     token forms; regular -s/-es plurals are covered by those forms too. */
  var IRREGULAR_PLURALS = {
    men: 'man', women: 'woman', children: 'child', people: 'person',
    teeth: 'tooth', feet: 'foot', geese: 'goose', mice: 'mouse', oxen: 'ox',
    knives: 'knife', lives: 'life', wives: 'wife', leaves: 'leaf',
    wolves: 'wolf', halves: 'half', selves: 'self', shelves: 'shelf',
    loaves: 'loaf', thieves: 'thief'
  };

  /* Extra words players often add around an answer ("Munich film"). Only these
     generic descriptors may be ignored as query context; qualifiers such as
     "east"/"french"/"north" change the identity and must not be dropped. */
  /* Incomplete single words that should not stand in for a multi-word name
     ("united" ≠ United States, "guinea" ≠ Equatorial Guinea, "republic" ≠
     Dominican Republic). The head-token check below also blocks trailing-only
     matches such as "crusade" for The Last Crusade or "ryan" for Private Ryan. */
  var INCOMPLETE_HEAD_WORDS = {
    united: 1, republic: 1, democratic: 1, kingdom: 1, states: 1, state: 1, islands: 1,
    island: 1, estado: 1, estados: 1, reino: 1, republica: 1, islas: 1, isla: 1, guinea: 1
  };

  var CONTEXT_WORDS = {
    film: 1, movie: 1, cinema: 1, pelicula: 1, filme: 1,
    book: 1, libro: 1, novel: 1, novela: 1,
    country: 1, pais: 1, nation: 1, city: 1, ciudad: 1,
    island: 1, isla: 1, instrument: 1, instrumento: 1,
    planet: 1, planeta: 1, element: 1, elemento: 1,
    language: 1, lengua: 1, idioma: 1, painter: 1, pintor: 1, pintora: 1,
    director: 1, composer: 1, compositor: 1, compositora: 1,
    game: 1, juego: 1, sport: 1, deporte: 1, currency: 1, moneda: 1,
    animal: 1, bird: 1, ave: 1, tree: 1, arbol: 1, spice: 1, especia: 1,
    gas: 1, noble: 1, mandarin: 1,
    desert: 1, desierto: 1, desiertos: 1,
    mountain: 1, mountains: 1, montana: 1, montanas: 1, cordillera: 1, cordilleras: 1,
    moon: 1, luna: 1, lunas: 1,
    mission: 1, mision: 1, misiones: 1,
    telescope: 1, telescopio: 1, spacecraft: 1, nave: 1,
    emperor: 1, emperador: 1, emperatriz: 1, emperadores: 1,
    god: 1, dios: 1, goddess: 1, diosa: 1, dioses: 1, diosas: 1,
    physicist: 1, fisico: 1, fisica: 1, fisicos: 1,
    bone: 1, hueso: 1, huesos: 1,
    metal: 1, metales: 1,
    unit: 1, unidad: 1, unidades: 1,
    club: 1, equipo: 1,
    constellation: 1, constelacion: 1,
    period: 1, periodo: 1,
    month: 1, mes: 1, meses: 1,
    piece: 1, pieza: 1, piezas: 1,
    board: 1, tablero: 1, mesa: 1,
    ocean: 1, oceano: 1, sea: 1, mar: 1,
    river: 1, rio: 1, dish: 1, plato: 1
  };

  /* Small bilingual equivalence table for generic words that appear in EN/ES
     aliases (colours, directions, "red planet" ↔ "planeta rojo", etc.). It is
     intentionally limited to common descriptors, not answer-specific content. */
  var BILINGUAL_GROUPS = [
    ['red', 'rojo', 'roja', 'rojos', 'rojas'],
    ['black', 'negro', 'negra', 'negros', 'negras'],
    ['white', 'blanco', 'blanca', 'blancos', 'blancas'],
    ['green', 'verde', 'verdes'],
    ['yellow', 'amarillo', 'amarilla'],
    ['planet', 'planeta', 'planetas'],
    ['moon', 'luna', 'lunas'],
    ['star', 'estrella', 'estrellas'],
    ['mountain', 'montana', 'montanas'],
    ['island', 'isla', 'islas'],
    ['bridge', 'puente', 'puentes'],
    ['museum', 'museo', 'museos'],
    ['mosque', 'mezquita', 'mezquitas'],
    ['cathedral', 'catedral', 'catedrales'],
    ['statue', 'estatua', 'estatuas'],
    ['temple', 'templo', 'templos'],
    ['united', 'unido', 'unida', 'unidos', 'unidas'],
    ['states', 'state', 'estado', 'estados'],
    ['kingdom', 'reino', 'reinos'],
    ['republic', 'republica', 'republicas'],
    ['north', 'norte'],
    ['south', 'sur'],
    ['east', 'este'],
    ['west', 'oeste'],
    ['british', 'britanico', 'britanica'],
    ['great', 'gran'],
    ['new', 'nuevo', 'nueva'],
    ['old', 'viejo', 'vieja'],
    ['ancient', 'antiguo', 'antigua'],
    ['roman', 'romano', 'romana'],
    ['greek', 'griego', 'griega']
  ];
  var SYNONYM_FORMS = {};
  BILINGUAL_GROUPS.forEach(function (group) {
    group.forEach(function (w) {
      if (!SYNONYM_FORMS[w]) SYNONYM_FORMS[w] = [];
      group.forEach(function (other) {
        if (other !== w && SYNONYM_FORMS[w].indexOf(other) === -1) SYNONYM_FORMS[w].push(other);
      });
    });
  });

  var KEEP_S_WORDS = { blues: 1, athens: 1, atenas: 1, mars: 1, venus: 1, eris: 1 };

  var SPELLING_VARIANTS = {
    mejico: ['mexico'], mexico: ['mejico'],
    cripton: ['kripton'], kripton: ['cripton']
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

  function normalizeForTokens(s) {
    if (s == null) return '';
    var raw = String(s).replace(/[\u2019\u2018\u02BC'`´]/g, '');
    // Dotted acronyms: E.T. / A.I. / U.S.A. / EE.UU. / S.A. collapse per token.
    raw = raw.replace(/\b(?:[A-Za-z\u00C0-\u024F]{1,2}\.){2,}/g, function (m) { return m.replace(/\./g, ''); });
    return normalizeText(raw);
  }

  /* Conservative English plural/stem normaliser kept for API compatibility:
     guitars→guitar, boxes→box, dishes→dish, cases→case. Words like Venus /
     Eris / bass are guarded. Spanish consonant plurals are covered by
     tokenForms() without changing this canonical stem. */
  function stemToken(w) {
    if (!w || w.length <= 4 || KEEP_S_WORDS[w]) return w;
    if (/(xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }

  /* Possible stems of one word in EN + ES: regular -s/-es plurals, Spanish
     -ces→-z, -ies→-y and common English irregulars. Comparing forms avoids
     mis-stemming words like "robles" (roble) or "cases" (case). */
  function tokenForms(w) {
    var out = {};
    function add(x) { if (x && x.length >= 2) out[x] = 1; }
    if (KEEP_S_WORDS[w]) return [w];
    add(w);
    add(stemToken(w));
    if (w.length > 4 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) add(w.slice(0, -1));
    if (w.length > 4 && /es$/.test(w)) add(w.slice(0, -2));
    if (w.length > 4 && /ces$/.test(w)) add(w.slice(0, -3) + 'z');
    if (w.length > 4 && /ies$/.test(w)) add(w.slice(0, -3) + 'y');
    if (IRREGULAR_PLURALS[w]) add(IRREGULAR_PLURALS[w]);
    var syn = SYNONYM_FORMS[w];
    if (syn) syn.forEach(add);
    var vars = SPELLING_VARIANTS[w];
    if (vars) vars.forEach(add);
    return Object.keys(out);
  }

  function romanToInt(w) {
    var total = 0, prev = 0;
    for (var i = w.length - 1; i >= 0; i--) {
      var v = ROMAN_VALUE[w.charAt(i)] || 0;
      if (v < prev) total -= v; else { total += v; prev = v; }
    }
    return total;
  }

  function canonicalNumberToken(w) {
    if (/^\d+$/.test(w)) return w.replace(/^0+(?=\d)/, '');
    if (/^\d+(st|nd|rd|th)$/.test(w)) return w.replace(/(st|nd|rd|th)$/, '').replace(/^0+(?=\d)/, '');
    if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, w)) return String(NUMBER_WORDS[w]);
    if (w.length >= 2 && ROMAN_RE.test(w)) {
      var n = romanToInt(w);
      if (n > 0 && n <= 50) return String(n);
    }
    return w;
  }

  function makePart(word) {
    if (!word || STOP_WORDS[word]) return null;
    var canon = canonicalNumberToken(word);
    if (/^\d+$/.test(canon)) {
      return { key: canon, forms: [canon], numeric: true, singleRoman: false, word: word };
    }
    var singleRoman = word.length === 1 && Object.prototype.hasOwnProperty.call(ROMAN_VALUE, word);
    return { key: stemToken(word), forms: tokenForms(word), numeric: false, singleRoman: singleRoman, word: word };
  }

  function tokenParts(s) {
    var words = normalizeForTokens(s).split(' ').filter(Boolean);
    var out = [];
    words.forEach(function (w) {
      if (STOP_WORDS[w]) return;
      var exp = ABBREV[w];
      if (exp) {
        exp.split(' ').forEach(function (e) {
          var p = e ? makePart(e) : null;
          if (p) out.push(p);
        });
      } else {
        var p = makePart(w);
        if (p) out.push(p);
      }
    });
    // Merge adjacent tens + units ("twenty one" / "treinta y..." style lists)
    // so "21" and "twenty-one" compare equal.
    var merged = [];
    for (var i = 0; i < out.length; i++) {
      var a = out[i], b = out[i + 1];
      if (b && a.numeric && b.numeric && a.key.length === 2 && a.key.charAt(1) === '0' && /^[1-9]$/.test(b.key)) {
        var sum = Number(a.key) + Number(b.key);
        merged.push({ key: String(sum), forms: [String(sum)], numeric: true, singleRoman: false, word: a.word + ' ' + b.word });
        i++;
      } else {
        merged.push(a);
      }
    }
    return merged;
  }

  function tokenize(s) { return tokenParts(s).map(function (p) { return p.key; }); }

  function prepareQuery(input) {
    var norm = normalizeText(input);
    if (!norm) return null;
    var compact = norm.replace(/ /g, '');
    var source = ABBREV[compact] ? ABBREV[compact] : input;
    var parts = tokenParts(source);
    return { norm: norm, compact: compact, parts: parts, toks: parts.map(function (p) { return p.key; }) };
  }

  function sharesForm(a, b) {
    for (var i = 0; i < a.forms.length; i++) {
      if (b.forms.indexOf(a.forms[i]) !== -1) return true;
    }
    return false;
  }

  function partsExactEqual(a, b, allowSingleRoman) {
    if (a.numeric || b.numeric) {
      if (a.numeric && b.numeric) return a.key === b.key;
      var num = a.numeric ? a : b, rom = a.numeric ? b : a;
      return allowSingleRoman && rom.singleRoman && romanToInt(rom.word) === Number(num.key);
    }
    if (a.key === b.key) return true;
    return sharesForm(a, b);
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

  /* Optimal-string-alignment Damerau-Levenshtein: adjacent transpositions count
     as one typo ("barzil" ↔ "brazil", "zues" ↔ "zeus"). */
  function damerauLevenshtein(a, b) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    var d = [], i, j;
    for (i = 0; i <= la; i++) { d[i] = [i]; }
    for (j = 0; j <= lb; j++) { d[0][j] = j; }
    for (i = 1; i <= la; i++) {
      for (j = 1; j <= lb; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        var best = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          best = Math.min(best, d[i - 2][j - 2] + 1);
        }
        d[i][j] = best;
      }
    }
    return d[la][lb];
  }

  /* Can one token stand in for another via a small typo?
     - first letters must agree (conservative against "while" → Chile)
     - single tokens need 5+ characters; with multi-token context 4+ are fine
       so short surname particles can take a typo ("Zues" → Zeus)
     - adjacent transpositions need 7+ chars for a one-token name; shorter
       words stay suggestion-only (barzil / chlie)
     - short words (≤4 chars) never fuzzy-match a one-token query, so
       cube ≠ Cuba / cubs / cute. */
  function tokenFuzzy(a, b, multi, aIsQuery) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (!la || !lb) return 0;
    if (a.charAt(0) !== b.charAt(0)) return 0;
    var minLen = Math.min(la, lb), maxLen = Math.max(la, lb);
    if (minLen < 4) return 0;
    if (minLen < 5 && !multi) return 0;
    var diff = Math.abs(la - lb);
    var dLev = levenshtein(a, b);
    var dDl = damerauLevenshtein(a, b);
    var longer = la > lb ? a : b;
    var queryLonger = aIsQuery ? la > lb : lb > la;
    var shortInsertOk = minLen > 5 || /(.)\1/.test(longer) || !queryLonger;
    if (dLev === 1 && diff <= 1 && ((diff > 0 && maxLen >= 6 && shortInsertOk) || (diff === 0 && maxLen >= 7))) return 1;
    // True adjacent transposition only (Damerau 1 + Levenshtein 2); a plain
    // substitution must not bypass the 5-char guard in multi-token context.
    if (dDl === 1 && dLev === 2 && diff === 0 && (multi ? minLen >= 4 : maxLen >= 7)) return 1;
    if (maxLen >= 8 && diff <= 2) {
      var d = Math.min(dLev, dDl);
      if (d <= 2 && d / maxLen <= 0.25) return d;
    }
    return 0;
  }

  /* Greedy minimum-distance alignment of two token lists (each token used once). */
  function alignTokens(fromParts, toParts, allowSingleRoman, fromIsQuery) {
    var pairs = [];
    var multi = fromParts.length > 1 || toParts.length > 1;
    for (var i = 0; i < fromParts.length; i++) {
      for (var j = 0; j < toParts.length; j++) {
        var a = fromParts[i], b = toParts[j];
        if (partsExactEqual(a, b, allowSingleRoman)) {
          pairs.push({ i: i, j: j, d: 0, fuzzy: false });
        } else if (!a.numeric && !b.numeric) {
          var fd = tokenFuzzy(a.key, b.key, multi, fromIsQuery);
          if (fd > 0) pairs.push({ i: i, j: j, d: fd, fuzzy: true });
        }
      }
    }
    pairs.sort(function (x, y) { return Number(x.fuzzy) - Number(y.fuzzy) || x.d - y.d || x.i - y.i || x.j - y.j; });
    var usedFrom = {}, usedTo = {}, matched = 0, fuzzy = 0, dist = 0;
    pairs.forEach(function (p) {
      if (usedFrom[p.i] || usedTo[p.j]) return;
      usedFrom[p.i] = 1; usedTo[p.j] = 1;
      matched++; dist += p.d; if (p.fuzzy) fuzzy++;
    });
    return { matched: matched, fuzzy: fuzzy, dist: dist, usedFrom: usedFrom, usedTo: usedTo };
  }

  function tokenSetsEqual(a, b, allowSingleRoman) {
    if (!a.length || a.length !== b.length) return false;
    var used = {};
    for (var i = 0; i < a.length; i++) {
      var found = false;
      for (var j = 0; j < b.length; j++) {
        if (used[j]) continue;
        if (partsExactEqual(a[i], b[j], allowSingleRoman)) { used[j] = 1; found = true; break; }
      }
      if (!found) return false;
    }
    return true;
  }

  function contextExtrasAllowed(extraParts) {
    if (!extraParts.length) return true;
    for (var i = 0; i < extraParts.length; i++) {
      var p = extraParts[i];
      var ok = CONTEXT_WORDS[p.key] || CONTEXT_WORDS[p.word];
      if (!ok) {
        for (var j = 0; j < p.forms.length; j++) if (CONTEXT_WORDS[p.forms[j]]) { ok = true; break; }
      }
      if (!ok) return false;
    }
    return true;
  }

  var ACCEPT_MIN = 68;
  var SUGGEST_MIN = 48;

  /** Score one candidate name against a prepared query. Returns {score,kind,dist} or null. */
  function scoreCandidate(q, name) {
    var cNorm = normalizeText(name);
    if (!cNorm) return null;
    var cCompact = cNorm.replace(/ /g, '');
    var cParts = tokenParts(name);

    if (q.norm === cNorm) return { score: 100, kind: 'exact', dist: 0 };
    // A single-character query only counts when it is an exact alias (H, C, V…).
    if (q.norm.length === 1) return null;
    if (q.compact.length >= 2 && q.compact === cCompact) return { score: 99, kind: 'exact', dist: 0 };

    var qt = q.parts || tokenParts(q.norm), ct = cParts;
    var allowRoman = qt.length > 1;
    if (tokenSetsEqual(qt, ct, allowRoman)) return { score: 96, kind: 'tokens', dist: 0 };

    var best = null;
    function consider(score, kind, dist) { if (!best || score > best.score) best = { score: score, kind: kind, dist: dist || 0 }; }

    // A number the player typed must exist in the candidate (jaws 2 ≠ Jaws;
    // Indiana Jones 3 alias is fine). Arabic digits and single-letter Roman
    // numerals are equivalent in both directions ("Charles V" = "Charles 5").
    var qNums = qt.filter(function (p) { return /[0-9]/.test(p.key); }).map(function (p) { return p.key; });
    var cNums = ct.filter(function (p) { return /[0-9]/.test(p.key); }).map(function (p) { return p.key; });
    var cRomanValues = ct.filter(function (p) { return p.singleRoman; }).map(function (p) { return String(romanToInt(p.word)); });
    var cNumish = cNums.concat(cRomanValues);
    var qRomanParts = qt.filter(function (p) { return p.singleRoman; });
    var numsMismatch = qNums.some(function (n) { return cNumish.indexOf(n) === -1; });
    if (!numsMismatch) {
      numsMismatch = qRomanParts.some(function (p) {
        var val = String(romanToInt(p.word));
        if (cNumish.indexOf(val) !== -1) return false;
        return !ct.some(function (cp) { return cp.key === p.key; });
      });
    }
    if (numsMismatch) return best;

    if (qt.length && ct.length) {
      // Every query token found in the candidate (partial title / extra candidate words).
      // A lone token or number never scores as a subset of a longer multi-word answer.
      var al = alignTokens(qt, ct, allowRoman, true);
      if (al.matched === qt.length) {
        var cCover = al.matched / ct.length;
        var enough = cCover >= 0.5 || (ct.length - al.matched) <= 1;
        if (qt.length < ct.length) {
          if (qt.length === 1) enough = false;
          else if (qt.some(function (p) {
            return p.key.length < 2 || p.numeric || p.singleRoman || CONTEXT_WORDS[p.key] || INCOMPLETE_HEAD_WORDS[p.key];
          })) enough = false;
        }
        if (enough) consider(88 - al.fuzzy * 6 - (cCover < 0.5 ? 6 : 0), al.fuzzy ? 'fuzzy-tokens' : 'tokens', al.dist);
      }
      // Every candidate token found in the query (player added context words).
      // Extra query words must be generic descriptors: "munich film" is fine,
      // but "french guyana" / "east germany" must not collapse to Guyana / Germany.
      var al2 = alignTokens(ct, qt, allowRoman, false);
      if (al2.matched === ct.length && al2.fuzzy === 0) {
        var extras = [];
        for (var qi = 0; qi < qt.length; qi++) if (!al2.usedTo[qi]) extras.push(qt[qi]);
        if (contextExtrasAllowed(extras)) consider(82, 'context', al2.dist);
      }
    }

    // Whole-string edit distance on compact forms (accentless, punctuation-free).
    // Both sides need 5+ chars; same-length substitutions need 6+ chars so
    // short distinct words (Junio/Julio, Plato/Pluto) are not swallowed.
    var minCompact = Math.min(q.compact.length, cCompact.length);
    if (minCompact >= 5 && q.compact.charAt(0) === cCompact.charAt(0)) {
      var len = Math.max(q.compact.length, cCompact.length);
      var diff = Math.abs(q.compact.length - cCompact.length);
      var dLev = levenshtein(q.compact, cCompact);
      var dDl = damerauLevenshtein(q.compact, cCompact);
      var qLonger = q.compact.length > cCompact.length ? q.compact : cCompact;
      var shortInsertOk = minCompact > 5 || /(.)\1/.test(qLonger) || q.compact.length < cCompact.length;
      if (dLev === 1 && diff <= 1 && ((diff > 0 && minCompact >= 5 && shortInsertOk) || (diff === 0 && minCompact >= 7))) consider(86, 'typo', 1);
      else if (dDl === 1 && dLev === 2 && diff === 0 && len >= 7) consider(84, 'typo', 1);
      else {
        var d = Math.min(dLev, dDl);
        if (d <= 2 && diff <= 2 && len >= 8 && d / len <= 0.25) consider(72, 'typo', d);
      }
    }

    // Distinctive prefix completion (argentin → argentina).
    if (qt.length === 1 && !qt[0].numeric) {
      var qw = qt[0].key;
      var incompletePrefix = INCOMPLETE_HEAD_WORDS[qw] || (qt[0].forms && qt[0].forms.some(function (f) { return INCOMPLETE_HEAD_WORDS[f]; }));
      if (!incompletePrefix) for (var k = 0; k < ct.length; k++) {
        var cw = ct[k].key;
        if (qw.length >= 6 && cw.length > qw.length && cw.indexOf(qw) === 0 && qw.length / cw.length >= 0.7) {
          consider(70, 'prefix', cw.length - qw.length);
        }
      }
    }

    return best;
  }

  function answerNames(a) {
    return [a.en, a.es].concat(a.aliases || []).concat(a.synonyms || []).filter(function (n) { return n && String(n).trim(); });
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
    var best = null, tied = false;
    for (var i = 0; i < answers.length; i++) {
      var ans = answers[i];
      var names = answerNames(ans);
      for (var j = 0; j < names.length; j++) {
        var sc = scoreCandidate(q, names[j]);
        if (!sc) continue;
        if (!best || sc.score > best.score) {
          best = { answer: ans, score: sc.score, kind: sc.kind, dist: sc.dist, name: names[j] };
          tied = false;
        } else if (sc.score === best.score && best.score < 96 && ans !== best.answer) {
          tied = true;
        }
      }
    }
    if (best && best.score >= ACCEPT_MIN && !tied) return best;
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
    var qParts = q.parts || [];
    var qNums = qParts.filter(function (p) { return /[0-9]/.test(p.key); }).map(function (p) { return p.key; });
    var qRoman = qParts.filter(function (p) { return p.singleRoman; }).map(function (p) { return String(romanToInt(p.word)); });
    var best = null;
    function keep(cand) { if (cand && (!best || cand.score > best.score)) best = cand; }

    for (var i = 0; i < answers.length; i++) {
      var ans = answers[i];
      var names = answerNames(ans);
      for (var j = 0; j < names.length; j++) {
        var nm = names[j];
        var cParts = tokenParts(nm);
        var cNumish = cParts.filter(function (p) { return /[0-9]/.test(p.key); }).map(function (p) { return p.key; })
          .concat(cParts.filter(function (p) { return p.singleRoman; }).map(function (p) { return String(romanToInt(p.word)); }));
        if (qNums.some(function (n) { return cNumish.indexOf(n) === -1; })) continue;
        if (qRoman.some(function (n) { return cNumish.indexOf(n) === -1; })) continue;
        var sc = scoreCandidate(q, nm);
        if (sc) keep({ answer: ans, name: nm, score: sc.score, dist: sc.dist });

        // Loose typo net for suggestions only (never used for acceptance).
        var cc = compactText(nm);
        if (cc.length >= 4 && q.compact.length >= 3) {
          var d = Math.min(levenshtein(q.compact, cc), damerauLevenshtein(q.compact, cc));
          var len = Math.max(q.compact.length, cc.length);
          var diff = Math.abs(q.compact.length - cc.length);
          var sameStart = q.compact.charAt(0) === cc.charAt(0);
          var loose = false;
          if (d <= 1 && diff <= 1 && len >= 5 && sameStart) loose = true;
          else if (d === 2 && diff <= 2 && len >= 6 && sameStart) loose = true;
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
      var opts = (n && Math.abs(n) < 0.01)
        ? { maximumSignificantDigits: 3 }
        : { maximumFractionDigits: 2 };
      return new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-US', opts).format(n);
    } catch (e) { return String(n); }
  }

  var SHARE_COPY = {
    en: {
      perfect: 'Perfect round. Nothing to add.',
      high: 'Sharp round. I’m happy with that.',
      mid: 'Solid round — a few sharp picks and a couple I’d rather forget.',
      low: 'Warm-up done. Tomorrow’s mix is mine.',
      cta: 'Think you can beat my score? Play Saber:'
    },
    es: {
      perfect: 'Ronda perfecta. Nada que añadir.',
      high: 'Gran ronda. Así da gusto.',
      mid: 'Buena ronda: unos cuantos aciertos finos y algún fallo tonto.',
      low: 'Solo era el calentamiento. La ronda de mañana es mía.',
      cta: '¿Te atreves a superar mi ronda? Juega a Saber:'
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
      lines.push(ratio >= 0.999 ? c.perfect : (ratio >= 0.85 ? c.high : (ratio >= 0.5 ? c.mid : c.low)));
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
     No real crowd API yet: generated virtual players answer the day's mix
     using the curated difficulty + rarity tiers, seeded from the daily seed so
     every device sees the same crowd all day (~1,000 players). resolveCrowd()
     is the single seam for future real aggregates: pass a live snapshot and it
     switches once live players reach CROWD_LIVE_MIN_PLAYERS; otherwise the
     simulated crowd is used (never blended into live percentages). */

  var CROWD_SIM_TARGET_PLAYERS = 1000;
  var CROWD_SIM_MIN_PLAYERS = 850;
  var CROWD_SIM_MAX_PLAYERS = 1150;
  var CROWD_LIVE_MIN_PLAYERS = 50;
  var TIER_WEIGHTS = { 2: 26, 3: 11, 4: 4, 5: 1 };

  /* Curated item difficulty is 1 (easy) .. 3 (hard). Profiles set accuracy,
     estimate spread/skip rates and rarity skip/unmatched rates. */
  var CROWD_PROFILES = {
    1: { mc: 0.66, multi: 0.42, mcSkip: 0.04, multiSkip: 0.05, estimateSkip: 0.08, estimateSigma: 0.55, raritySkip: 0.07, rarityUnmatched: 0.04 },
    2: { mc: 0.52, multi: 0.28, mcSkip: 0.06, multiSkip: 0.07, estimateSkip: 0.14, estimateSigma: 0.70, raritySkip: 0.11, rarityUnmatched: 0.06 },
    3: { mc: 0.38, multi: 0.15, mcSkip: 0.08, multiSkip: 0.09, estimateSkip: 0.20, estimateSigma: 0.85, raritySkip: 0.16, rarityUnmatched: 0.08 }
  };

  function difficultyOf(item) {
    var d = item && Number(item.difficulty);
    if (!isFinite(d)) return 2;
    return Math.max(1, Math.min(3, Math.round(d)));
  }

  function profileFor(item) { return CROWD_PROFILES[difficultyOf(item)] || CROWD_PROFILES[2]; }
  function crowdPct(count, n) { return n > 0 ? Math.round(100 * count / n) : 0; }
  function crowdShare(count, n) { return n > 0 ? Math.round(1000 * count / n) / 10 : 0; }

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
   * Simulate players on a mix. When `n` is omitted the deterministic daily
   * count is drawn around 1,000 (850–1,150) from the seed. Returns total
   * scores, score counts and per-prompt crowd stats/frequency shares.
   * Assumptions (clearly simulated): per item difficulty sets mc/multi
   * accuracy, estimate log-normal spread (and within-2× rate) and rarity
   * skip/unmatched rates; valid rarity answers follow curated tier weights.
   */
  function simulateDive(mix, seed, n) {
    var rng = mulberry32(hashString('dive:' + seed));
    var auto = n == null || !isFinite(n) || Number(n) <= 0;
    if (auto) {
      n = CROWD_SIM_MIN_PLAYERS + Math.floor(rng() * (CROWD_SIM_MAX_PLAYERS - CROWD_SIM_MIN_PLAYERS + 1));
    } else {
      n = Math.max(1, Math.floor(Number(n)));
    }
    var maxScore = mix.length * POINTS_PER_PROMPT;
    var scores = [];
    var scoreTotals = [];
    for (var sc = 0; sc <= maxScore; sc++) scoreTotals.push(0);
    var perIndex = mix.map(function (c) {
      var item = c.item || {};
      var d = { kind: c.kind, difficulty: difficultyOf(item), correct: 0, within2x: 0, answered: 0 };
      if (c.kind === 'mc' || c.kind === 'multi') {
        var optCount = Array.isArray(item.options) && item.options.length ? item.options.length : 4;
        d._options = [];
        for (var oi = 0; oi < optCount; oi++) d._options.push(0);
        d._skip = 0;
      } else if (c.kind === 'rarity') {
        var ansCount = Array.isArray(item.answers) ? item.answers.length : 0;
        d._answers = [];
        for (var ai = 0; ai < ansCount; ai++) d._answers.push(0);
        d._unmatched = 0;
        d._skip = 0;
      } else {
        d._bands = [0, 0, 0, 0, 0, 0];
        d._skip = 0;
      }
      return d;
    });

    for (var p = 0; p < n; p++) {
      var total = 0;
      for (var i = 0; i < mix.length; i++) {
        var cur = mix[i], item = cur.item || {}, kind = cur.kind, pts = 0;
        var stat = perIndex[i], prof = profileFor(item);
        if (kind === 'mc') {
          if (rng() < prof.mcSkip) { stat._skip++; }
          else {
            stat.answered++;
            var optLen = stat._options.length;
            var correctIdx = Number.isInteger(item.correct) && item.correct >= 0 && item.correct < optLen ? item.correct : 0;
            var chosen;
            if (rng() < prof.mc) {
              chosen = correctIdx;
              pts = 5;
              stat.correct++;
            } else {
              var wrong = optLen > 1 ? 1 + Math.floor(rng() * (optLen - 1)) : 0;
              chosen = (correctIdx + wrong) % optLen;
            }
            stat._options[chosen]++;
          }
        } else if (kind === 'multi') {
          if (rng() < prof.multiSkip) { stat._skip++; }
          else {
            stat.answered++;
            var mOpts = stat._options.length;
            var correctSet = Array.isArray(item.correct) ? item.correct : [];
            if (rng() < prof.multi) {
              pts = 5;
              stat.correct++;
              for (var ci = 0; ci < correctSet.length; ci++) {
                if (stat._options[correctSet[ci]] != null) stat._options[correctSet[ci]]++;
              }
            } else {
              /* Below-par attempt: misses/adds at least one option. */
              var picked = [], exact = true;
              for (var mo = 0; mo < mOpts; mo++) {
                var inSet = correctSet.indexOf(mo) !== -1;
                var take = rng() < (inSet ? 0.62 : 0.28);
                if (take) picked.push(mo);
                if (take !== inSet) exact = false;
              }
              if (exact) {
                var flip = Math.floor(rng() * mOpts);
                if (picked.indexOf(flip) === -1) picked.push(flip);
                else picked = picked.filter(function (x) { return x !== flip; });
              }
              for (var pi = 0; pi < picked.length; pi++) stat._options[picked[pi]]++;
            }
          }
        } else if (kind === 'mag' || kind === 'numeric' || kind === 'sizing') {
          if (rng() < prof.estimateSkip) { stat._skip++; }
          else {
            stat.answered++;
            var answer = Number(item.answer);
            if (isFinite(answer) && answer > 0) {
              var f = Math.exp(gaussian(rng) * prof.estimateSigma);
              var guess = answer * f;
              if (kind === 'sizing') {
                var bounds = sizingBounds(item);
                guess = Math.max(bounds.min, Math.min(bounds.max, guess));
              }
              pts = kind === 'numeric' ? numericPoints(guess, answer) : magPoints(guess, answer);
              var factor = magFactor(guess, answer);
              if (factor <= 2) stat.within2x++;
            }
            stat._bands[pts]++;
          }
        } else {
          if (rng() < prof.raritySkip) { stat._skip++; }
          else {
            stat.answered++;
            if (rng() < prof.rarityUnmatched || !stat._answers.length) {
              stat._unmatched++;
            } else {
              var shares = rarityShares(item), r = rng() * 100, acc = 0;
              for (var j = 0; j < shares.length; j++) {
                acc += shares[j].share;
                if (r <= acc || j === shares.length - 1) {
                  var pickedAns = shares[j].answer;
                  pts = rarityPoints(pickedAns.tier);
                  stat.correct++;
                  for (var k = 0; k < item.answers.length; k++) {
                    if (sameRarityAnswer(item.answers[k], pickedAns)) { stat._answers[k]++; break; }
                  }
                  break;
                }
              }
            }
          }
        }
        total += pts;
      }
      scores.push(total);
      if (total < 0) total = 0;
      if (total > maxScore) total = maxScore;
      scoreTotals[total]++;
    }
    var scoreCounts = scoreTotals.map(function (count, score) { return { score: score, count: count }; });
    perIndex.forEach(function (d) {
      d.correctPct = crowdPct(d.correct, n);
      d.within2xPct = crowdPct(d.within2x, n);
      d.answeredPct = crowdPct(d.answered, n);
      if (d._options) {
        d.optionShares = d._options.map(function (c) { return crowdShare(c, n); });
        d.skipPct = crowdShare(d._skip, n);
        delete d._options; delete d._skip;
      } else if (d._answers) {
        d.answerShares = d._answers.map(function (c) { return crowdShare(c, n); });
        d.unmatchedPct = crowdShare(d._unmatched, n);
        d.skipPct = crowdShare(d._skip, n);
        delete d._answers; delete d._unmatched; delete d._skip;
      } else {
        d.bandShares = d._bands.map(function (c) { return crowdShare(c, n); });
        d.skipPct = crowdShare(d._skip, n);
        delete d._bands; delete d._skip;
      }
    });
    return { source: 'simulated', players: n, scores: scores, scoreCounts: scoreCounts, perIndex: perIndex };
  }

  /** Percentage of the population that scored strictly lower than `score`. */
  function percentileOf(score, population) {
    if (!population || !population.length) return 0;
    var lower = 0;
    for (var i = 0; i < population.length; i++) if (population[i] < score) lower++;
    return Math.floor(100 * lower / population.length);
  }

  /** Percentile from aggregated score counts: [{ score, count }] (ties not lower). */
  function percentileFromCounts(score, scoreCounts) {
    var total = 0, lower = 0;
    (scoreCounts || []).forEach(function (row) {
      var s = Number(row && row.score), c = Number(row && row.count);
      if (!isFinite(s) || !(c > 0)) return;
      total += c;
      if (s < score) lower += c;
    });
    if (!(total > 0)) return 0;
    return Math.floor(100 * lower / total);
  }

  /** Score histogram from aggregated counts: [{ score, count }] -> [{ lo, hi, count }]. */
  function histogramFromCounts(scoreCounts, max, bucket) {
    bucket = bucket || 5;
    var n = Math.ceil((max + 1) / bucket);
    var out = [];
    for (var i = 0; i < n; i++) out.push({ lo: i * bucket, hi: Math.min(max, i * bucket + bucket - 1), count: 0 });
    (scoreCounts || []).forEach(function (row) {
      var s = Number(row && row.score), c = Number(row && row.count);
      if (!isFinite(s) || !(c > 0)) return;
      var idx = Math.min(n - 1, Math.floor(s / bucket));
      if (idx < 0) idx = 0;
      out[idx].count += c;
    });
    return out;
  }

  function liveShare(distribution, key) {
    if (!Array.isArray(distribution)) return 0;
    for (var i = 0; i < distribution.length; i++) {
      var row = distribution[i];
      if (row && row.key === key) {
        var v = Number(row.share);
        return isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
      }
    }
    return 0;
  }

  function usableLiveCrowd(live, mix, minPlayers) {
    if (!live || typeof live !== 'object') return false;
    if (!(Number(live.players) >= minPlayers)) return false;
    if (!Array.isArray(live.scoreCounts) || !live.scoreCounts.length) return false;
    if (!Array.isArray(live.prompts) || live.prompts.length !== mix.length) return false;
    var total = 0;
    for (var i = 0; i < live.scoreCounts.length; i++) {
      var c = Number(live.scoreCounts[i] && live.scoreCounts[i].count);
      if (c > 0) total += c;
    }
    return total > 0;
  }

  function normalizeLiveCrowd(live, mix, minLivePlayers) {
    var maxScore = mix.length * POINTS_PER_PROMPT;
    var totals = [];
    for (var s = 0; s <= maxScore; s++) totals.push(0);
    live.scoreCounts.forEach(function (row) {
      var score = Number(row && row.score), count = Number(row && row.count);
      if (Number.isInteger(score) && score >= 0 && score <= maxScore && isFinite(count) && count > 0) totals[score] += count;
    });
    var prompts = mix.map(function (c, i) {
      var item = c.item || {}, lp = live.prompts[i] || {}, dist = lp.distribution;
      var out = {
        kind: c.kind, difficulty: difficultyOf(item),
        correct: Number(lp.correct) || 0, within2x: Number(lp.within2x) || 0, answered: Number(lp.answered) || 0,
        correctPct: Math.round(Number(lp.correctPct) || 0),
        within2xPct: Math.round(Number(lp.within2xPct) || 0),
        answeredPct: Math.round(Number(lp.answeredPct) || 0)
      };
      if (c.kind === 'mc' || c.kind === 'multi') {
        var optCount = Array.isArray(item.options) && item.options.length ? item.options.length : 4;
        out.optionShares = [];
        for (var oi = 0; oi < optCount; oi++) out.optionShares.push(liveShare(dist, 'opt:' + oi));
        out.skipPct = liveShare(dist, 'skip');
      } else if (c.kind === 'rarity') {
        var ansCount = Array.isArray(item.answers) ? item.answers.length : 0;
        out.answerShares = [];
        for (var ai = 0; ai < ansCount; ai++) out.answerShares.push(liveShare(dist, 'ans:' + ai));
        out.unmatchedPct = liveShare(dist, 'unmatched');
        out.skipPct = liveShare(dist, 'skip');
      } else {
        out.bandShares = [];
        for (var bi = 0; bi <= 5; bi++) out.bandShares.push(liveShare(dist, 'band:' + bi));
        out.skipPct = liveShare(dist, 'skip');
      }
      return out;
    });
    return {
      source: 'live',
      players: Math.round(Number(live.players)),
      minLivePlayers: minLivePlayers,
      scoreCounts: totals.map(function (count, score) { return { score: score, count: count }; }),
      prompts: prompts,
      perIndex: prompts
    };
  }

  /**
   * Resolve the Dive Log crowd for a mix: optional live aggregated snapshot
   * ({ players, scoreCounts, prompts } shaped like GET /api/crowd/daily) wins
   * only when players >= minLivePlayers (default 50); otherwise deterministic
   * simulated crowd. Simulated players are never mixed into live percentages.
   */
  function resolveCrowd(mix, seed, options) {
    options = options || {};
    var minLive = options.minLivePlayers != null && isFinite(options.minLivePlayers)
      ? Math.max(0, Number(options.minLivePlayers)) : CROWD_LIVE_MIN_PLAYERS;
    if (usableLiveCrowd(options.live, mix, minLive)) {
      return normalizeLiveCrowd(options.live, mix, minLive);
    }
    var sim = simulateDive(mix, seed, options.players);
    sim.minLivePlayers = minLive;
    sim.prompts = sim.perIndex;
    return sim;
  }

  /** Display a simulated answer share: 13% · 5.2% · <1% (never a misleading 0% for a real answer).
      Spanish uses a decimal comma and a space before the percent sign: 13 % · 5,2 % · <1 %. */
  function formatShare(share, lang) {
    var es = lang === 'es';
    var pct = es ? ' %' : '%';
    var dec = es ? ',' : '.';
    if (!(share > 0)) return '0' + pct;
    if (share < 1) return '<1' + pct;
    if (share < 10) return String(Math.round(share * 10) / 10).replace('.', dec) + pct;
    return Math.round(share) + pct;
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
    DAILY_PROMPT_COUNT: DAILY_PROMPT_COUNT, POINTS_PER_PROMPT: POINTS_PER_PROMPT,
    DAILY_MAX_POINTS: DAILY_MAX_POINTS, normalizeDailyScore: normalizeDailyScore,
    MIX_KINDS: MIX_KINDS, BANK_KINDS: BANK_KINDS, MIX_TO_BANK: MIX_TO_BANK, BANK_TO_MIX: BANK_TO_MIX,
    CATEGORY_IDS: CATEGORY_IDS, CATEGORIES: CATEGORIES,
    PRESETS: PRESETS, PRESET_IDS: PRESET_IDS, PRESET_CATALOG_IDS: PRESET_CATALOG_IDS,
    FEATURED_PRESET_IDS: FEATURED_PRESET_IDS, LEGACY_PRESET_IDS: LEGACY_PRESET_IDS,
    migratePresetSelection: migratePresetSelection, presetOf: presetOf, resolvePreset: resolvePreset,
    bankForMixKind: bankForMixKind, bankItems: bankItems,
    patternForPreset: patternForPreset, countPattern: countPattern, presetCategories: presetCategories,
    itemCategories: itemCategories, itemMatchesCategories: itemMatchesCategories,
    resolveItemVariant: resolveItemVariant, resolveScheduledVariant: resolveScheduledVariant,
    variantCount: variantCount, scheduledDailyMix: scheduledDailyMix, presetKeyOf: presetKeyOf,
    buildPresetMix: buildPresetMix, buildMix: buildMix, dailyPresetMix: dailyPresetMix,
    dailyMix: dailyMix, practicePresetMix: practicePresetMix, practiceMix: practiceMix,
    presetPreview: presetPreview, modesForMix: modesForMix,
    slugifyPresetId: slugifyPresetId, validateCustomPreset: validateCustomPreset,
    validateTournament: validateTournament, tournamentDayDate: tournamentDayDate,
    parseNumber: parseNumber, magFactor: magFactor, magPoints: magPoints,
    normalizeMultiSet: normalizeMultiSet, isMultiCorrect: isMultiCorrect, multiPoints: multiPoints,
    numericError: numericError, numericPoints: numericPoints,
    sizingBounds: sizingBounds, sizingValueAt: sizingValueAt, sizingTFor: sizingTFor, sizingPoints: sizingPoints,
    normalizePlayers: normalizePlayers, gameWinners: gameWinners,
    createTurnGame: createTurnGame, turnAvailableCategories: turnAvailableCategories,
    turnPickCategory: turnPickCategory, turnAutoPick: turnAutoPick, turnAnswer: turnAnswer, turnContinue: turnContinue,
    createGoldenGame: createGoldenGame, goldenAnswer: goldenAnswer, goldenContinue: goldenContinue,
    createGridGame: createGridGame, gridGuess: gridGuess,
    UNITS: UNITS, DIMENSIONS: DIMENSIONS, unitInfo: unitInfo, unitLabel: unitLabel,
    unitsForItem: unitsForItem, itemDimension: itemDimension, itemBaseUnit: itemBaseUnit,
    convertUnit: convertUnit, convertToItemUnit: convertToItemUnit,
    resolveMagnitudeGuess: resolveMagnitudeGuess,
    normalizeText: normalizeText, compactText: compactText, tokenize: tokenize,
    stemToken: stemToken, prepareQuery: prepareQuery, scoreCandidate: scoreCandidate,
    matchRarity: matchRarity, levenshtein: levenshtein, damerauLevenshtein: damerauLevenshtein,
    ACCEPT_MIN: ACCEPT_MIN, SUGGEST_MIN: SUGGEST_MIN,
    findRarityAnswer: findRarityAnswer, closestRarityName: closestRarityName,
    rarityPoints: rarityPoints, maxPointsFor: maxPointsFor, emojiFor: emojiFor,
    formatNumber: formatNumber, shareText: shareText, dayIndex: dayIndex, dateKey: dateKey,
    TIER_WEIGHTS: TIER_WEIGHTS, rarityShares: rarityShares, rarityShareFor: rarityShareFor,
    sameRarityAnswer: sameRarityAnswer,
    CROWD_SIM_TARGET_PLAYERS: CROWD_SIM_TARGET_PLAYERS, CROWD_SIM_MIN_PLAYERS: CROWD_SIM_MIN_PLAYERS,
    CROWD_SIM_MAX_PLAYERS: CROWD_SIM_MAX_PLAYERS, CROWD_LIVE_MIN_PLAYERS: CROWD_LIVE_MIN_PLAYERS,
    CROWD_PROFILES: CROWD_PROFILES, difficultyOf: difficultyOf, resolveCrowd: resolveCrowd,
    simulateDive: simulateDive, percentileOf: percentileOf, scoreHistogram: scoreHistogram,
    percentileFromCounts: percentileFromCounts, histogramFromCounts: histogramFromCounts,
    formatShare: formatShare
  };

  root.SaberLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
