#!/usr/bin/env node
/* Saber — question bank validator (zero dependencies, Node 18+).
   Library: const { validateBanks, validateBankDir, formatReport } = require('./validate')
   CLI:     node scripts/questions/validate.js [--strict] [--bank content/bank] */
'use strict';

const path = require('path');
const lib = require('./lib');
const logic = require('../../public/logic.js');

const DIMENSION_IDS = Object.keys(logic.DIMENSIONS);
const CATEGORY_IDS = Object.keys(logic.CATEGORIES || {});

const KINDS = lib.KINDS;
const STATUSES = lib.STATUSES;

const LIMITS = {
  question: 160, // per language (mc/magnitude question, rarity prompt)
  option: 60,    // mc option text, rarity answer names/aliases
  explain: 240   // per language
};

const MAX_CORRECT_INDEX_SHARE = 0.45;
const NEAR_DUP_THRESHOLD = 0.65;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function nonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isDateString(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function checkBilingual(obj, label, errors, warnings) {
  if (!isPlainObject(obj)) {
    errors.push(label + ': expected bilingual object {en, es}');
    return false;
  }
  let ok = true;
  for (const lang of ['en', 'es']) {
    if (!nonEmptyString(obj[lang])) {
      errors.push(label + ': missing or empty "' + lang + '"');
      ok = false;
    }
  }
  if (warnings && (nonEmptyString(obj.en) && obj.en !== obj.en.trim() || nonEmptyString(obj.es) && obj.es !== obj.es.trim())) {
    // only used when explicitly requested; kept as a no-op hook for future lint rules
  }
  return ok;
}

function checkLengthWarnings(val, label, max, warnings) {
  if (!isPlainObject(val)) return;
  for (const lang of ['en', 'es']) {
    const s = val[lang];
    if (typeof s === 'string' && s.length > max) {
      warnings.push(label + '.' + lang + ': ' + s.length + ' chars exceeds ' + max);
    }
  }
}

/* EN/ES parity lint: warning-level checks that catch copy-editing slips
   without rejecting legacy phrasing. Strict mode promotes them to errors. */
function checkParity(kind, item, warnings) {
  if (!isPlainObject(item)) return;
  const id = nonEmptyString(item.id) ? item.id : '(missing id)';
  const tag = kind + ' ' + id;
  const prompt = kind === 'rarity' ? item.prompt : item.question;
  function lintProse(obj, field) {
    if (!isPlainObject(obj)) return;
    const en = nonEmptyString(obj.en) ? obj.en.trim() : '';
    const es = nonEmptyString(obj.es) ? obj.es.trim() : '';
    if (es) {
      if (es.indexOf('?') !== -1 && es.indexOf('¿') === -1) {
        warnings.push(tag + ': ' + field + '.es contains "?" without opening "¿"');
      }
      if (es.indexOf('!') !== -1 && es.indexOf('¡') === -1) {
        warnings.push(tag + ': ' + field + '.es contains "!" without opening "¡"');
      }
      if (field !== 'hint' && field !== 'unit' && /\d\.\d{1,2}(?!\d)/.test(es)) {
        warnings.push(tag + ': ' + field + '.es uses a decimal point (Spanish uses a comma)');
      }
    }
    const prose = field === 'question' || field === 'prompt' || field === 'explain';
    if (prose && en && es && lib.normalizeText(en) === lib.normalizeText(es) && en.length > 15) {
      warnings.push(tag + ': ' + field + '.en and .es are identical (expected a Spanish translation)');
    }
  }
  lintProse(prompt, kind === 'rarity' ? 'prompt' : 'question');
  lintProse(item.explain, 'explain');
  lintProse(item.hint, 'hint');
  lintProse(item.unit, 'unit');
  if (Array.isArray(item.options)) {
    item.options.forEach((opt, i) => lintProse(opt, 'option[' + i + ']'));
  }
  if (Array.isArray(item.variants)) {
    item.variants.forEach((v, i) => lintProse(v, 'variant[' + i + ']'));
  }
  if (kind === 'rarity' && Array.isArray(item.answers)) {
    item.answers.forEach((a, i) => {
      if (!isPlainObject(a)) return;
      if (!nonEmptyString(a.es) && nonEmptyString(a.en)) {
        warnings.push(tag + ': answer[' + i + '] missing Spanish name');
      }
    });
  }
}

function validateItem(kind, item, errors, warnings) {
  if (!isPlainObject(item)) {
    errors.push(kind + ': item is not an object');
    return;
  }
  const id = nonEmptyString(item.id) ? item.id : '(missing id)';
  const tag = kind + ' ' + id;
  if (!nonEmptyString(item.id)) errors.push(tag + ': missing id');

  if (item.kind !== undefined && item.kind !== kind) {
    errors.push(tag + ': kind "' + item.kind + '" does not match bank kind "' + kind + '"');
  }

  if (!nonEmptyString(item.category)) errors.push(tag + ': missing category');
  else if (CATEGORY_IDS.length && CATEGORY_IDS.indexOf(item.category) === -1) {
    errors.push(tag + ': unknown category ' + JSON.stringify(item.category));
  }

  if (item.categories !== undefined) {
    if (!Array.isArray(item.categories) || item.categories.length === 0) {
      errors.push(tag + ': categories must be a non-empty array of category ids');
    } else {
      const seenCats = new Set();
      item.categories.forEach((c, ci) => {
        if (!nonEmptyString(c)) {
          errors.push(tag + ': categories[' + ci + '] must be a non-empty string');
        } else {
          if (CATEGORY_IDS.length && CATEGORY_IDS.indexOf(c) === -1) {
            errors.push(tag + ': categories[' + ci + '] unknown category ' + JSON.stringify(c));
          }
          if (seenCats.has(c)) {
            errors.push(tag + ': duplicate category ' + JSON.stringify(c) + ' in categories');
          }
          seenCats.add(c);
        }
      });
      if (nonEmptyString(item.category) && !seenCats.has(item.category)) {
        errors.push(tag + ': categories must include primary category ' + JSON.stringify(item.category));
      }
    }
  }

  if (item.factKey !== undefined && !nonEmptyString(item.factKey)) {
    errors.push(tag + ': factKey must be a non-empty string when present');
  }

  if (item.variants !== undefined) {
    if (!Array.isArray(item.variants)) {
      errors.push(tag + ': variants must be an array of bilingual {en, es} prompts');
    } else {
      item.variants.forEach((v, vi) => {
        const label = tag + ' variant[' + vi + ']';
        checkBilingual(v, label, errors);
        checkLengthWarnings(v, label, LIMITS.question, warnings);
      });
    }
  }

  if (item.reviewedBy !== undefined && !nonEmptyString(item.reviewedBy)) {
    errors.push(tag + ': reviewedBy must be a non-empty string when present');
  }
  if (item.reviewedAt !== undefined && !isDateString(item.reviewedAt)) {
    errors.push(tag + ': reviewedAt must be YYYY-MM-DD');
  }
  if (item.sourceAccessedAt !== undefined && !isDateString(item.sourceAccessedAt)) {
    errors.push(tag + ': sourceAccessedAt must be YYYY-MM-DD');
  }
  if (item.sourceTitle !== undefined) {
    checkBilingual(item.sourceTitle, tag + ' sourceTitle', errors);
  }
  if (item.source2 !== undefined && (!nonEmptyString(item.source2) || !/^https?:\/\/\S+$/i.test(item.source2))) {
    errors.push(tag + ': source2 must be an http(s) URL when present');
  }
  if (item.sourceSnapshotUrl !== undefined && (!nonEmptyString(item.sourceSnapshotUrl) || !/^https?:\/\/\S+$/i.test(item.sourceSnapshotUrl))) {
    errors.push(tag + ': sourceSnapshotUrl must be an http(s) URL when present');
  }
  if (item.asOf !== undefined && !nonEmptyString(item.asOf)) {
    errors.push(tag + ': asOf must be a non-empty string when present');
  }
  if (item.reviewAfter !== undefined && item.reviewAfter !== null && !isDateString(item.reviewAfter)) {
    errors.push(tag + ': reviewAfter must be YYYY-MM-DD or null');
  }
  if (item.releaseDate !== undefined && !isDateString(item.releaseDate)) {
    errors.push(tag + ': releaseDate must be YYYY-MM-DD');
  }
  if (item.retiredAt !== undefined && item.retiredAt !== null && !isDateString(item.retiredAt)) {
    errors.push(tag + ': retiredAt must be YYYY-MM-DD or null');
  }
  if (item.languageReview !== undefined) {
    if (!Array.isArray(item.languageReview) || !item.languageReview.length ||
        item.languageReview.some((l) => l !== 'en' && l !== 'es')) {
      errors.push(tag + ': languageReview must be a non-empty array containing only "en"/"es"');
    }
  }

  if (!STATUSES.includes(item.status)) {
    errors.push(tag + ': invalid status ' + JSON.stringify(item.status) + ' (expected one of ' + STATUSES.join(', ') + ')');
  }

  if (item.source !== undefined && !nonEmptyString(item.source)) {
    errors.push(tag + ': source must be a non-empty string when present');
  }
  if (item.status === 'published') {
    if (!nonEmptyString(item.source)) errors.push(tag + ': published item requires a source');
    if (!Number.isInteger(item.difficulty) || item.difficulty < 1 || item.difficulty > 3) {
      errors.push(tag + ': published item requires integer difficulty 1-3');
    }
    if (!isDateString(item.addedAt)) {
      errors.push(tag + ': published item requires addedAt as YYYY-MM-DD');
    }
  } else {
    if (item.difficulty !== undefined && (!Number.isInteger(item.difficulty) || item.difficulty < 1 || item.difficulty > 3)) {
      errors.push(tag + ': difficulty must be an integer 1-3');
    }
    if (item.addedAt !== undefined && !isDateString(item.addedAt)) {
      errors.push(tag + ': addedAt must be YYYY-MM-DD');
    }
  }
  if (nonEmptyString(item.source)) {
    if (!/^https?:\/\/\S+$/i.test(item.source)) {
      warnings.push(tag + ': source is not an http(s) URL: ' + JSON.stringify(item.source));
    } else {
      try {
        const parsed = new URL(item.source);
        if (!parsed.hostname) warnings.push(tag + ': source URL has no host: ' + JSON.stringify(item.source));
      } catch (err) {
        warnings.push(tag + ': source URL is not parseable: ' + JSON.stringify(item.source));
      }
    }
  }

  if (kind === 'mc') {
    checkBilingual(item.question, tag + ' question', errors);
    checkBilingual(item.explain, tag + ' explain', errors);
    checkLengthWarnings(item.question, tag + ' question', LIMITS.question, warnings);
    checkLengthWarnings(item.explain, tag + ' explain', LIMITS.explain, warnings);

    if (!Array.isArray(item.options)) {
      errors.push(tag + ': options must be an array');
    } else {
      if (item.options.length !== 4) {
        errors.push(tag + ': expected exactly 4 options, found ' + item.options.length);
      }
      const seen = new Map();
      item.options.forEach((opt, idx) => {
        const label = tag + ' option[' + idx + ']';
        checkBilingual(opt, label, errors);
        checkLengthWarnings(opt, label, LIMITS.option, warnings);
        if (isPlainObject(opt)) {
          const own = new Set();
          for (const lang of ['en', 'es']) {
            if (!nonEmptyString(opt[lang])) continue;
            const norm = normalizeFlat(opt[lang]);
            if (!norm) {
              errors.push(label + ': normalized text is empty');
              continue;
            }
            own.add(norm);
          }
          own.forEach((norm) => {
            if (seen.has(norm) && seen.get(norm) !== idx) {
              errors.push(tag + ': duplicate normalized option "' + norm + '" (options ' + seen.get(norm) + ' and ' + idx + ')');
            } else if (!seen.has(norm)) {
              seen.set(norm, idx);
            }
          });
        }
      });
    }

    if (!Number.isInteger(item.correct)) {
      errors.push(tag + ': correct must be an integer option index');
    } else if (item.correct < 0 || item.correct >= 4 || (Array.isArray(item.options) && item.correct >= item.options.length)) {
      errors.push(tag + ': correct index ' + item.correct + ' out of bounds (0-3)');
    }
    return;
  }

  if (kind === 'multi') {
    checkBilingual(item.question, tag + ' question', errors);
    checkBilingual(item.explain, tag + ' explain', errors);
    checkLengthWarnings(item.question, tag + ' question', LIMITS.question, warnings);
    checkLengthWarnings(item.explain, tag + ' explain', LIMITS.explain, warnings);
    if (!Array.isArray(item.options)) {
      errors.push(tag + ': options must be an array');
    } else {
      if (item.options.length !== 4) {
        errors.push(tag + ': expected exactly 4 options, found ' + item.options.length);
      }
      const seen = new Map();
      item.options.forEach((opt, idx) => {
        const label = tag + ' option[' + idx + ']';
        checkBilingual(opt, label, errors);
        checkLengthWarnings(opt, label, LIMITS.option, warnings);
        if (isPlainObject(opt)) {
          const own = new Set();
          for (const lang of ['en', 'es']) {
            if (!nonEmptyString(opt[lang])) continue;
            const norm = normalizeFlat(opt[lang]);
            if (!norm) { errors.push(label + ': normalized text is empty'); continue; }
            own.add(norm);
          }
          own.forEach((norm) => {
            if (seen.has(norm) && seen.get(norm) !== idx) {
              errors.push(tag + ': duplicate normalized option "' + norm + '" (options ' + seen.get(norm) + ' and ' + idx + ')');
            } else if (!seen.has(norm)) seen.set(norm, idx);
          });
        }
      });
    }
    if (!Array.isArray(item.correct)) {
      errors.push(tag + ': correct must be an array of option indices');
    } else {
      const seenCorrect = new Set();
      item.correct.forEach((idx, ci) => {
        if (!Number.isInteger(idx)) {
          errors.push(tag + ': correct[' + ci + '] must be an integer option index');
        } else if (idx < 0 || idx >= 4 || (Array.isArray(item.options) && idx >= item.options.length)) {
          errors.push(tag + ': correct index ' + idx + ' out of bounds (0-3)');
        } else if (seenCorrect.has(idx)) {
          errors.push(tag + ': duplicate correct index ' + idx);
        } else {
          seenCorrect.add(idx);
        }
      });
      if (item.correct.length < 2) errors.push(tag + ': multiple-correct needs at least 2 correct options');
      if (Array.isArray(item.options) && item.correct.length >= item.options.length) {
        errors.push(tag + ': multiple-correct needs at least one incorrect option');
      }
    }
    return;
  }

  if (kind === 'magnitude' || kind === 'numeric') {
    checkBilingual(item.question, tag + ' question', errors);
    checkBilingual(item.hint, tag + ' hint', errors);
    checkBilingual(item.explain, tag + ' explain', errors);
    checkBilingual(item.unit, tag + ' unit', errors);
    checkLengthWarnings(item.question, tag + ' question', LIMITS.question, warnings);
    checkLengthWarnings(item.explain, tag + ' explain', LIMITS.explain, warnings);
    if (typeof item.answer !== 'number' || !isFinite(item.answer) || item.answer <= 0) {
      errors.push(tag + ': answer must be a positive finite number');
    }
    // Optional convertible-unit metadata (`dimension`). Count-like items omit it.
    if (item.dimension !== undefined) {
      if (typeof item.dimension !== 'string' || DIMENSION_IDS.indexOf(item.dimension) === -1) {
        errors.push(tag + ': invalid dimension ' + JSON.stringify(item.dimension) +
          ' (expected one of ' + DIMENSION_IDS.join(', ') + ')');
      } else if (!logic.itemBaseUnit(item)) {
        const guessed = logic.itemDimension({ unit: item.unit });
        if (guessed && guessed !== item.dimension) {
          warnings.push(tag + ': unit ' + JSON.stringify(item.unit && item.unit.en) +
            ' belongs to "' + guessed + '" but dimension is "' + item.dimension + '"');
        } else {
          warnings.push(tag + ': dimension "' + item.dimension + '" has unit ' +
            JSON.stringify(item.unit && item.unit.en) + ' which is not a recognised unit of that dimension');
        }
      }
    } else {
      const inferred = logic.itemDimension({ unit: item.unit });
      if (inferred) {
        warnings.push(tag + ': convertible unit ' + JSON.stringify(item.unit && item.unit.en) +
          ' looks like "' + inferred + '" — declare "dimension": "' + inferred + '"');
      }
    }
    return;
  }

  if (kind === 'sizing') {
    checkBilingual(item.question, tag + ' question', errors);
    checkBilingual(item.hint, tag + ' hint', errors);
    checkBilingual(item.explain, tag + ' explain', errors);
    checkBilingual(item.unit, tag + ' unit', errors);
    checkLengthWarnings(item.question, tag + ' question', LIMITS.question, warnings);
    checkLengthWarnings(item.explain, tag + ' explain', LIMITS.explain, warnings);
    if (typeof item.answer !== 'number' || !isFinite(item.answer) || item.answer <= 0) {
      errors.push(tag + ': answer must be a positive finite number');
    }
    if (typeof item.min !== 'number' || !isFinite(item.min) || item.min <= 0) {
      errors.push(tag + ': min must be a positive finite number');
    }
    if (typeof item.max !== 'number' || !isFinite(item.max)) {
      errors.push(tag + ': max must be a finite number');
    }
    if (typeof item.min === 'number' && typeof item.max === 'number' && isFinite(item.min) && isFinite(item.max) && item.max <= item.min) {
      errors.push(tag + ': max must be greater than min');
    }
    if (typeof item.answer === 'number' && typeof item.min === 'number' && typeof item.max === 'number' &&
        (item.answer < item.min || item.answer > item.max)) {
      errors.push(tag + ': answer must lie between min and max');
    }
    return;
  }

  if (kind === 'rarity') {
    checkBilingual(item.prompt, tag + ' prompt', errors);
    checkBilingual(item.hint, tag + ' hint', errors);
    checkLengthWarnings(item.prompt, tag + ' prompt', LIMITS.question, warnings);

    if (!Array.isArray(item.answers)) {
      errors.push(tag + ': answers must be an array');
      return;
    }
    if (item.answers.length < 5) {
      errors.push(tag + ': rarity prompt needs at least 5 answers, found ' + item.answers.length);
    }
    const seenNames = new Map(); // normalized name -> answer index
    item.answers.forEach((ans, idx) => {
      const label = tag + ' answer[' + idx + ']';
      if (!isPlainObject(ans)) {
        errors.push(label + ': answer is not an object');
        return;
      }
      checkBilingual(ans, label, errors);
      if (!Number.isInteger(ans.tier) || ans.tier < 2 || ans.tier > 5) {
        errors.push(label + ': tier must be an integer 2-5, got ' + JSON.stringify(ans.tier));
      }
      for (const listKey of ['aliases', 'synonyms']) {
        if (ans[listKey] !== undefined) {
          if (!Array.isArray(ans[listKey])) {
            errors.push(label + ': ' + listKey + ' must be an array of strings');
          } else {
            ans[listKey].forEach((nm, ai) => {
              if (!nonEmptyString(nm)) {
                errors.push(label + ': ' + listKey + '[' + ai + '] must be a non-empty string');
              } else if (nm.length > LIMITS.option) {
                warnings.push(label + ': ' + listKey + '[' + ai + '] is ' + nm.length + ' chars (max ' + LIMITS.option + ')');
              }
            });
          }
        }
      }
      checkLengthWarnings(ans, label, LIMITS.option, warnings);
      if (!isPlainObject(ans)) return;
      const own = new Set();
      const names = [ans.en, ans.es].concat(Array.isArray(ans.aliases) ? ans.aliases : []).concat(Array.isArray(ans.synonyms) ? ans.synonyms : []);
      for (const nm of names) {
        if (!nonEmptyString(nm)) continue;
        const norm = normalizeFlat(nm);
        if (!norm) {
          errors.push(label + ': normalized answer name is empty for ' + JSON.stringify(nm));
          continue;
        }
        own.add(norm);
      }
      own.forEach((norm) => {
        if (seenNames.has(norm) && seenNames.get(norm) !== idx) {
          errors.push(tag + ': duplicate normalized answer "' + norm + '" (answers ' + seenNames.get(norm) + ' and ' + idx + ')');
        } else if (!seenNames.has(norm)) {
          seenNames.set(norm, idx);
        }
      });
    });
  }
}

function normalizeFlat(s) {
  return lib.normalizeText(s);
}

function bankPrompt(kind, item) {
  return kind === 'rarity' ? item.prompt : item.question;
}

function validateBanks(banks, opts) {
  opts = opts || {};
  const strict = !!opts.strict;
  const errors = [];
  const warnings = [];
  const report = {
    counts: {},
    categories: {},
    allCategories: {},
    mcCorrect: { counts: [0, 0, 0, 0], total: 0 },
    nearDuplicates: []
  };

  if (Array.isArray(banks)) {
    const byKind = {};
    banks.forEach((b, i) => { byKind[KINDS[i]] = b; });
    banks = byKind;
  }
  if (!isPlainObject(banks)) {
    errors.push('Banks input must be an object keyed by kind');
    return finish();
  }

  const idOwners = new Map();
  const publishedByKind = {};
  KINDS.forEach((kind) => { publishedByKind[kind] = []; });

  for (const kind of KINDS) {
    const bank = banks[kind];
    if (!isPlainObject(bank)) {
      errors.push(kind + ': bank file missing or not an object');
      continue;
    }
    if (bank.version !== 1) {
      errors.push(kind + ': version must be 1');
    }
    if (bank.kind !== kind) {
      errors.push(kind + ': bank kind field must be "' + kind + '"');
    }
    if (!Array.isArray(bank.items)) {
      errors.push(kind + ': items must be an array');
      continue;
    }
    const counts = { total: bank.items.length, published: 0, retired: 0, draft: 0, other: 0 };
    const cats = {};
    const allCats = {};
    const kindFactKeys = new Map();
    bank.items.forEach((item, idx) => {
      if (isPlainObject(item) && nonEmptyString(item.id)) {
        if (idOwners.has(item.id)) {
          errors.push('duplicate id "' + item.id + '" (' + idOwners.get(item.id) + ' and ' + kind + ')');
        } else {
          idOwners.set(item.id, kind);
        }
      } else if (isPlainObject(item)) {
        errors.push(kind + ' item[' + idx + ']: missing id');
      }
      validateItem(kind, item, errors, warnings);
      if (isPlainObject(item) && item.status === 'published') checkParity(kind, item, warnings);
      if (!isPlainObject(item)) return;
      if (item.status === 'published') {
        counts.published += 1;
        if (nonEmptyString(item.category)) cats[item.category] = (cats[item.category] || 0) + 1;
        const itemCatList = Array.isArray(item.categories) && item.categories.length
          ? Array.from(new Set([item.category].concat(item.categories).filter(nonEmptyString)))
          : (nonEmptyString(item.category) ? [item.category] : []);
        itemCatList.forEach((c) => { allCats[c] = (allCats[c] || 0) + 1; });
        if (nonEmptyString(item.factKey)) {
          const fk = item.factKey.trim();
          if (kindFactKeys.has(fk)) {
            errors.push('duplicate factKey "' + fk + '" within ' + kind + ' (' + kindFactKeys.get(fk) + ' and ' + item.id + ')');
          } else {
            kindFactKeys.set(fk, item.id);
          }
        }
        publishedByKind[kind].push(item);
        if (kind === 'mc' && Number.isInteger(item.correct) && item.correct >= 0 && item.correct < 4) {
          report.mcCorrect.counts[item.correct] += 1;
          report.mcCorrect.total += 1;
        }
      } else if (item.status === 'retired') counts.retired += 1;
      else if (item.status === 'draft') counts.draft += 1;
      else counts.other += 1;
    });
    report.counts[kind] = counts;
    report.categories[kind] = cats;
    report.allCategories[kind] = allCats;

    // Near-duplicate published questions within the same kind.
    const items = publishedByKind[kind];
    const tokenPairs = items.map((it) => {
      const p = bankPrompt(kind, it);
      return isPlainObject(p) ? [lib.contentTokens(p.en), lib.contentTokens(p.es)] : [[], []];
    });
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const en = lib.jaccard(tokenPairs[i][0], tokenPairs[j][0]);
        const es = lib.jaccard(tokenPairs[i][1], tokenPairs[j][1]);
        if (en >= NEAR_DUP_THRESHOLD || es >= NEAR_DUP_THRESHOLD) {
          const pair = { kind, a: items[i].id, b: items[j].id, en: Number(en.toFixed(2)), es: Number(es.toFixed(2)) };
          report.nearDuplicates.push(pair);
          warnings.push('near-duplicate ' + kind + ' questions: ' + pair.a + ' ~ ' + pair.b + ' (en ' + pair.en + ', es ' + pair.es + ')');
        }
      }
    }
  }

  // Cross-kind duplicate check: identical normalized prompt text or identical numeric+magnitude fact.
  const seenPrompts = new Map();
  const seenNumericFacts = new Map();
  for (const kind of KINDS) {
    for (const item of publishedByKind[kind]) {
      const p = bankPrompt(kind, item);
      if (isPlainObject(p)) {
        for (const lang of ['en', 'es']) {
          const norm = lib.normalizeText(p[lang]);
          if (!norm) continue;
          const key = lang + ':' + norm;
          if (seenPrompts.has(key)) {
            const prev = seenPrompts.get(key);
            const sameFactForm = nonEmptyString(item.factKey) && prev.factKey && prev.factKey === item.factKey.trim();
            if (prev.kind !== kind && !sameFactForm) {
              warnings.push('cross-kind duplicate prompt (' + lang + '): ' + prev.id + ' and ' + item.id);
            }
          } else {
            seenPrompts.set(key, { kind, id: item.id, factKey: nonEmptyString(item.factKey) ? item.factKey.trim() : null });
          }
        }
      }
      if ((kind === 'numeric' || kind === 'magnitude') && typeof item.answer === 'number' && isPlainObject(item.unit)) {
        const factKey = [item.category, item.answer, lib.normalizeText(item.unit.en)].join('|');
        if (seenNumericFacts.has(factKey)) {
          const prev = seenNumericFacts.get(factKey);
          const sameFactForm = nonEmptyString(item.factKey) && prev.factKey && prev.factKey === item.factKey.trim();
          if (!sameFactForm) {
            warnings.push('duplicate numeric fact across ' + prev.kind + '/' + kind + ': ' + prev.id + ' and ' + item.id);
          }
        } else {
          seenNumericFacts.set(factKey, { kind, id: item.id, factKey: nonEmptyString(item.factKey) ? item.factKey.trim() : null });
        }
      }
    }
  }

  const totalMc = report.mcCorrect.total;
  if (totalMc > 0) {
    for (let idx = 0; idx < 4; idx++) {
      const share = report.mcCorrect.counts[idx] / totalMc;
      if (share > MAX_CORRECT_INDEX_SHARE) {
        warnings.push('correct-answer index ' + idx + ' is used by ' +
          report.mcCorrect.counts[idx] + '/' + totalMc + ' mc items (' +
          Math.round(share * 100) + '%, limit ' + Math.round(MAX_CORRECT_INDEX_SHARE * 100) + '%)');
      }
    }
  }

  return finish();

  function finish() {
    let finalErrors = errors.slice();
    let finalWarnings = warnings.slice();
    if (strict) {
      finalErrors = finalErrors.concat(finalWarnings.map((w) => 'strict: ' + w));
      finalWarnings = [];
    }
    return {
      ok: finalErrors.length === 0,
      strict,
      errors: finalErrors,
      warnings: finalWarnings,
      report
    };
  }
}

function validateBankDir(bankDir, opts) {
  const dir = bankDir || lib.DEFAULT_PATHS.bank;
  const { banks, errors } = lib.readBanks(dir);
  if (errors.length) {
    const strict = !!(opts && opts.strict);
    return {
      ok: false,
      strict,
      errors,
      warnings: [],
      report: { counts: {}, categories: {}, mcCorrect: { counts: [0, 0, 0, 0], total: 0 }, nearDuplicates: [] }
    };
  }
  return validateBanks(banks, opts);
}

function pct(n, total) {
  if (!total) return '0%';
  return Math.round((100 * n) / total) + '%';
}

function formatReport(result) {
  const lines = [];
  lines.push('Question bank validation' + (result.strict ? ' (strict)' : ''));
  const r = result.report || {};
  for (const kind of KINDS) {
    const c = (r.counts && r.counts[kind]) || { total: 0, published: 0, retired: 0, draft: 0, other: 0 };
    lines.push('  ' + kind + ': ' + c.total + ' total · ' + c.published + ' published · ' +
      c.retired + ' retired' + (c.draft ? ' · ' + c.draft + ' draft' : '') +
      (c.other ? ' · ' + c.other + ' invalid-status' : ''));
    const cats = (r.categories && r.categories[kind]) || {};
    const names = Object.keys(cats).sort((a, b) => cats[b] - cats[a] || a.localeCompare(b));
    if (names.length) {
      lines.push('    categories: ' + names.map((n) => n + ' ' + cats[n] + ' (' + pct(cats[n], c.published) + ')').join(', '));
    }
  }
  const mc = (r.mcCorrect && r.mcCorrect.total) ? r.mcCorrect : { counts: [0, 0, 0, 0], total: 0 };
  lines.push('  correct-index distribution (published mc): ' + mc.counts.map((n, i) => i + ':' + n + ' (' + pct(n, mc.total) + ')').join(' · '));
  if (r.nearDuplicates && r.nearDuplicates.length) {
    lines.push('  near-duplicates: ' + r.nearDuplicates.length);
  }
  if (result.errors && result.errors.length) {
    lines.push('Errors (' + result.errors.length + '):');
    result.errors.forEach((e) => lines.push('  ✗ ' + e));
  } else {
    lines.push('Errors: none');
  }
  if (result.warnings && result.warnings.length) {
    lines.push('Warnings (' + result.warnings.length + '):');
    result.warnings.forEach((w) => lines.push('  ! ' + w));
  } else {
    lines.push('Warnings: none');
  }
  lines.push(result.ok ? 'OK' : 'FAILED');
  return lines.join('\n');
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/validate.js [--strict] [--bank <dir>]\n');
    return 0;
  }
  const bankDir = path.resolve(args.get('bank', lib.DEFAULT_PATHS.bank));
  const result = validateBankDir(bankDir, { strict: args.has('strict') });
  process.stdout.write(formatReport(result) + '\n');
  return result.ok ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  LIMITS,
  MAX_CORRECT_INDEX_SHARE,
  NEAR_DUP_THRESHOLD,
  validateBanks,
  validateBankDir,
  validateItem,
  checkParity,
  formatReport,
  main
};
