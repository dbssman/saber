#!/usr/bin/env node
/* Saber — ahead-of-time frozen daily schedule builder + integrity validator
   (zero dependencies, Node 18+).

   Generates a deterministic manifest of daily mixes (ordered item ids + chosen
   phrasing variant) for a rolling horizon, enforcing:
     - exact preset patterns (8 prompts);
     - per-preset cooldown on item id, factKey and item+variant phrasing;
     - no item twice on the same day across presets;
     - active-date rules (releaseDate/addedAt <= date, reviewAfter, retiredAt);
     - immutable days <= frozenThrough (copied verbatim from an existing manifest);
     - release-calendar buffer target (>= bufferTargetDays future days queued).

   CLI:
     node scripts/questions/schedule.js --build
     node scripts/questions/schedule.js --check
     node scripts/questions/schedule.js --validate
     node scripts/questions/schedule.js [--bank dir] [--public dir]
        [--config content/schedule-config.json] [--calendar content/release-calendar.json]
*/
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');
const logic = require('../../public/logic.js');

const DEFAULT_CONFIG_FILE = path.join(lib.ROOT, 'content', 'schedule-config.json');
const DEFAULT_CALENDAR_FILE = path.join(lib.ROOT, 'content', 'release-calendar.json');
const MIX_TO_BANK = { mc: 'mc', multi: 'multi', numeric: 'numeric', mag: 'magnitude', sizing: 'sizing', rarity: 'rarity' };
const BANK_TO_MIX = { mc: 'mc', multi: 'multi', numeric: 'numeric', magnitude: 'mag', sizing: 'sizing', rarity: 'rarity' };

const DEFAULT_CONFIG = {
  version: 1,
  scheduleVersion: 1,
  startDate: '2026-12-24',
  releaseStartDate: '2027-01-01',
  horizonDays: 90,
  cooldownDays: 14,
  bufferTargetDays: 28,
  frozenThrough: '2027-01-01',
  presets: ['classic', 'full', 'general', 'naming'],
  generatedAt: '2026-12-31T00:00:00Z',
  bankVersion: '2026-12-31',
  seed: 'saber-schedule-v1'
};

/* ---------------- date helpers ---------------- */

function isDateString(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function parseDate(v) {
  return Date.parse(v + 'T00:00:00Z');
}

function formatDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(dateStr, delta) {
  return formatDate(parseDate(dateStr) + delta * 86400000);
}

function daysBetween(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}

function dateRange(startDate, endDate) {
  const out = [];
  let d = startDate;
  while (d <= endDate) {
    out.push(d);
    d = addDays(d, 1);
  }
  return out;
}

function tieHash(seed, parts) {
  return lib.sha256Hex([seed].concat(parts).join('|'));
}

/* ---------------- calendar / eligibility ---------------- */

/** Effective release date for a bank item: explicit releaseDate, else addedAt. */
function effectiveReleaseDate(item) {
  return (item && (item.releaseDate || item.addedAt)) || null;
}

/** Is an item allowed to appear on `date` in a generated schedule? */
function itemActiveOnDate(item, date, scheduleOrConfig) {
  if (!item) return false;
  if (item.status === 'draft') return false;
  if (item.status === 'retired') {
    if (item.retiredAt && date < item.retiredAt) {
      // Was still live before retirement; valid only for already-frozen past days.
    } else {
      return false;
    }
  } else if (item.status !== 'published') {
    return false;
  }
  const releaseStart = scheduleOrConfig.releaseStartDate || '';
  if (releaseStart && date < releaseStart) return true; // legacy archive freeze window
  const rel = effectiveReleaseDate(item);
  if (rel && date < rel) return false;
  if (item.reviewAfter && date > item.reviewAfter) return false;
  return true;
}

function variantCount(item) {
  return 1 + (item && Array.isArray(item.variants) ? item.variants.length : 0);
}

function variantText(kind, item, index) {
  if (!item) return '';
  const field = kind === 'rarity' ? 'prompt' : 'question';
  if (index === 0) return item[field] ? String(item[field].en || '') : '';
  const v = item.variants && item.variants[index - 1];
  return v && v.en ? String(v.en) : '';
}

function presetAuthoringOrder(presets) {
  // Most constrained pools first: General (4 multi/day out of 56+), Naming
  // (4 rarity/day out of 56), then Classic and Full.
  const priority = ['general', 'naming', 'classic', 'full'];
  return priority.filter((p) => presets.indexOf(p) !== -1)
    .concat(presets.filter((p) => priority.indexOf(p) === -1));
}

function cooldownOk(map, key, dayIdx, days) {
  if (!key) return true;
  if (!map.has(key)) return true;
  return (dayIdx - map.get(key)) >= days;
}

/* ---------------- generation ---------------- */

function readConfig(configFile) {
  const file = path.resolve(configFile || DEFAULT_CONFIG_FILE);
  let raw = {};
  if (fs.existsSync(file)) raw = lib.readJson(file);
  return Object.assign({}, DEFAULT_CONFIG, raw);
}

function configToScheduleMeta(config) {
  return {
    releaseStartDate: config.releaseStartDate,
    cooldownDays: config.cooldownDays,
    bufferTargetDays: config.bufferTargetDays,
    frozenThrough: config.frozenThrough,
    generatedAt: config.generatedAt,
    seed: config.seed
  };
}

function bankItemsById(banks) {
  const map = new Map();
  for (const kind of lib.KINDS) {
    const items = banks[kind] && Array.isArray(banks[kind].items) ? banks[kind].items : [];
    for (const item of items) {
      if (item && item.id) map.set(item.id, { kind, item });
    }
  }
  return map;
}

function buildReleaseCalendar(banks, schedule, config) {
  const generatedDate = String(config.generatedAt || '').slice(0, 10);
  const firstScheduled = {};
  const daysSummary = {};
  const dates = Object.keys(schedule.days || {}).sort();
  for (const date of dates) {
    const entry = schedule.days[date];
    const firsts = [];
    let totalSlots = 0;
    for (const preset of schedule.presets || []) {
      const slots = entry && entry[preset] && Array.isArray(entry[preset].all) ? entry[preset].all : [];
      totalSlots += slots.length;
      for (const slot of slots) {
        if (!slot || !slot.id) continue;
        if (!firstScheduled[slot.id]) {
          firstScheduled[slot.id] = date;
          firsts.push(slot.id);
        }
      }
    }
    daysSummary[date] = { totalSlots, firstAppearances: firsts };
  }
  const queued = [];
  for (const kind of lib.KINDS) {
    const items = banks[kind] && Array.isArray(banks[kind].items) ? banks[kind].items : [];
    for (const item of items) {
      if (!item || item.status !== 'published') continue;
      const explicit = typeof item.releaseDate === 'string' && item.releaseDate.length > 0;
      const futureAdded = typeof item.addedAt === 'string' && generatedDate && item.addedAt > generatedDate;
      if (!explicit && !futureAdded) continue;
      const releaseDate = explicit ? item.releaseDate : item.addedAt;
      queued.push({
        id: item.id,
        kind,
        releaseDate,
        firstScheduledDate: firstScheduled[item.id] || null,
        inHorizon: !!firstScheduled[item.id]
      });
    }
  }
  queued.sort((a, b) => (a.releaseDate < b.releaseDate ? -1 : (a.releaseDate > b.releaseDate ? 1 : (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)))));
  return { queued, days: daysSummary, firstScheduled };
}

/**
 * Generate a deterministic schedule. `options.existing` is the previous
 * manifest: days with date <= frozenThrough are copied verbatim (append-only
 * immutability) and their cooldown usage is fed into the state for later days.
 */
function generateSchedule(banks, config, options) {
  const opts = options || {};
  const cfg = Object.assign({}, DEFAULT_CONFIG, config || {});
  const errors = [];
  const cooldown = Number(cfg.cooldownDays);
  if (!Number.isInteger(cooldown) || cooldown < 1) errors.push('cooldownDays must be a positive integer');
  if (!isDateString(cfg.startDate)) errors.push('startDate must be YYYY-MM-DD');
  if (!Number.isInteger(cfg.horizonDays) || cfg.horizonDays < 1) errors.push('horizonDays must be a positive integer');
  if (!isDateString(cfg.generatedAt ? String(cfg.generatedAt).slice(0, 10) : '')) errors.push('generatedAt must start with YYYY-MM-DD');
  if (!isDateString(cfg.releaseStartDate)) errors.push('releaseStartDate must be YYYY-MM-DD');
  if (!Array.isArray(cfg.presets) || !cfg.presets.length) errors.push('presets must be a non-empty array');
  else cfg.presets.forEach((p) => { if (!logic.PRESETS[p]) errors.push('unknown preset: ' + p); });
  if (errors.length) return { ok: false, errors, schedule: null };

  const endDate = addDays(cfg.startDate, cfg.horizonDays - 1);
  const dates = dateRange(cfg.startDate, endDate);
  const idMap = bankItemsById(banks);
  const publishedByKind = {};
  for (const kind of lib.KINDS) {
    const items = banks[kind] && Array.isArray(banks[kind].items) ? banks[kind].items : [];
    publishedByKind[kind] = items.filter((it) => it && it.status === 'published');
  }

  const existing = opts.existing && opts.existing.days ? opts.existing : null;
  const frozenThrough = cfg.frozenThrough && isDateString(cfg.frozenThrough) ? cfg.frozenThrough : '';
  const lastId = {};
  const lastFact = {};
  const lastVariant = {};
  for (const preset of cfg.presets) {
    lastId[preset] = new Map();
    lastFact[preset] = new Map();
    lastVariant[preset] = new Map();
  }

  function chooseVariant(preset, kind, item, date, dayIdx, days) {
    const count = variantCount(item);
    let best = null;
    for (let v = 0; v < count; v++) {
      const key = item.id + '#' + v;
      const prev = lastVariant[preset].get(key);
      const last = prev === undefined ? -1000000 : prev;
      if (prev !== undefined && (dayIdx - prev) < days) continue;
      const text = variantText(kind, item, v);
      const tie = tieHash(cfg.seed, ['variant', preset, date, item.id, String(v), text.slice(0, 40)]);
      if (!best || last < best.last || (last === best.last && tie < best.tie)) {
        best = { index: v, last, tie };
      }
    }
    return best ? best.index : null;
  }

  function recordUsage(preset, dayIdx, slot, item) {
    lastId[preset].set(slot.id, dayIdx);
    if (item.factKey) lastFact[preset].set(String(item.factKey).trim(), dayIdx);
    lastVariant[preset].set(slot.id + '#' + slot.variant, dayIdx);
  }

  const days = {};
  for (let di = 0; di < dates.length; di++) {
    const date = dates[di];
    const frozen = !!(frozenThrough && date <= frozenThrough && existing && existing.days[date]);
    if (frozen) {
      days[date] = lib.clone(existing.days[date]);
      // Rebuild cooldown state from frozen days so future days respect them.
      for (const preset of cfg.presets) {
        const entry = days[date][preset];
        const slots = entry && Array.isArray(entry.all) ? entry.all : [];
        for (const slot of slots) {
          const found = slot && idMap.get(slot.id);
          if (!found) continue;
          const vCount = variantCount(found.item);
          const variant = Number.isInteger(slot.variant) && slot.variant >= 0 && slot.variant < vCount ? slot.variant : 0;
          recordUsage(preset, di, { id: slot.id, variant }, found.item);
        }
      }
      continue;
    }

    const usedToday = new Set();
    const usedTodayFacts = new Set();
    const dayObj = {};
    for (const preset of presetAuthoringOrder(cfg.presets)) {
      const pattern = logic.patternForPreset(preset);
      const usedCats = new Set();
      const diffCount = {};
      const slots = [];
      for (const mixKind of pattern) {
        const bankKind = MIX_TO_BANK[mixKind] || mixKind;
        const pool = publishedByKind[bankKind] || [];
        const candidates = [];
        for (const item of pool) {
          if (usedToday.has(item.id)) continue;
          if (!itemActiveOnDate(item, date, cfg)) continue;
          if (!cooldownOk(lastId[preset], item.id, di, cooldown)) continue;
          const fk = item.factKey ? String(item.factKey).trim() : '';
          if (fk && !cooldownOk(lastFact[preset], fk, di, cooldown)) continue;
          const variant = chooseVariant(preset, mixKind, item, date, di, cooldown);
          if (variant === null) continue;
          const prevLast = lastId[preset].has(item.id) ? lastId[preset].get(item.id) : -1000000;
          const factToday = fk && usedTodayFacts.has(fk) ? 1 : 0;
          const catRepeated = usedCats.has(item.category) ? 1 : 0;
          const diffUsed = diffCount[item.difficulty] || 0;
          const tie = tieHash(cfg.seed, ['slot', preset, date, mixKind, item.id]);
          candidates.push({ item, variant, prevLast, factToday, catRepeated, diffUsed, tie });
        }
        if (!candidates.length) {
          errors.push(date + ' ' + preset + ' ' + mixKind + ': no eligible item satisfies cooldown/active/variant gates');
          continue;
        }
        candidates.sort((a, b) => {
          if (a.prevLast !== b.prevLast) return a.prevLast - b.prevLast;
          if (a.factToday !== b.factToday) return a.factToday - b.factToday;
          if (a.catRepeated !== b.catRepeated) return a.catRepeated - b.catRepeated;
          if (a.diffUsed !== b.diffUsed) return a.diffUsed - b.diffUsed;
          return a.tie < b.tie ? -1 : (a.tie > b.tie ? 1 : 0);
        });
        const chosen = candidates[0];
        const slot = { id: chosen.item.id, kind: mixKind, variant: chosen.variant };
        slots.push(slot);
        recordUsage(preset, di, slot, chosen.item);
        usedToday.add(chosen.item.id);
        if (chosen.item.factKey) usedTodayFacts.add(String(chosen.item.factKey).trim());
        if (chosen.item.category) usedCats.add(chosen.item.category);
        diffCount[chosen.item.difficulty] = (diffCount[chosen.item.difficulty] || 0) + 1;
      }
      dayObj[preset] = { all: slots };
    }
    // Keep configured preset key order stable in JSON output.
    const ordered = {};
    for (const preset of cfg.presets) ordered[preset] = dayObj[preset];
    days[date] = ordered;
  }

  if (errors.length) return { ok: false, errors, schedule: null };

  const generatedDate = String(cfg.generatedAt).slice(0, 10);
  const futureDays = dates.filter((d) => d > generatedDate).length;
  const schedule = {
    version: 1,
    scheduleVersion: cfg.scheduleVersion || 1,
    generatedAt: cfg.generatedAt,
    bankVersion: cfg.bankVersion || generatedDate,
    startDate: cfg.startDate,
    endDate,
    horizonDays: cfg.horizonDays,
    releaseStartDate: cfg.releaseStartDate,
    frozenThrough: cfg.frozenThrough || '',
    cooldownDays: cooldown,
    bufferTargetDays: cfg.bufferTargetDays,
    futureDaysQueued: futureDays,
    meetsBufferTarget: futureDays >= cfg.bufferTargetDays,
    presets: cfg.presets.slice(),
    days
  };
  const cal = buildReleaseCalendar(banks, schedule, cfg);
  schedule.releaseCalendar = cal.queued;
  return { ok: true, errors: [], schedule, calendarDays: cal.days };
}

/* ---------------- validation ---------------- */

function validateSchedule(schedule, banks, opts) {
  const options = opts || {};
  const errors = [];
  const warnings = [];
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
    return { ok: false, errors: ['schedule must be an object'], warnings: [], report: {} };
  }
  const report = {
    days: 0, slots: 0, futureDaysQueued: 0, bufferTargetDays: 0,
    presets: {}, itemsUsed: 0, variantsUsed: 0
  };
  function err(msg) { errors.push(msg); }

  if (schedule.version !== 1) err('schedule version must be 1');
  if (!Number.isInteger(schedule.scheduleVersion) || schedule.scheduleVersion < 1) err('scheduleVersion must be a positive integer');
  if (!isDateString(schedule.startDate)) err('startDate must be YYYY-MM-DD');
  if (!isDateString(schedule.endDate)) err('endDate must be YYYY-MM-DD');
  if (!Number.isInteger(schedule.horizonDays) || schedule.horizonDays < 1) err('horizonDays must be a positive integer');
  const cooldown = schedule.cooldownDays;
  if (!Number.isInteger(cooldown) || cooldown < 1) err('cooldownDays must be a positive integer');
  if (!Number.isInteger(schedule.bufferTargetDays) || schedule.bufferTargetDays < 1) err('bufferTargetDays must be a positive integer');
  else if (schedule.bufferTargetDays < 28) warnings.push('bufferTargetDays is below the recommended 28 days');
  if (!Array.isArray(schedule.presets) || !schedule.presets.length) err('presets must be a non-empty array');
  const presets = Array.isArray(schedule.presets) ? schedule.presets.slice() : [];
  for (const p of presets) if (!logic.PRESETS[p]) err('unknown preset in schedule: ' + p);
  if (!schedule.days || typeof schedule.days !== 'object' || Array.isArray(schedule.days)) {
    err('days must be an object keyed by YYYY-MM-DD');
    return { ok: false, errors, warnings, report };
  }
  const generatedDate = typeof schedule.generatedAt === 'string' ? schedule.generatedAt.slice(0, 10) : '';
  if (!isDateString(generatedDate)) err('generatedAt must be an ISO timestamp starting with YYYY-MM-DD');

  const expectedDates = isDateString(schedule.startDate) && Number.isInteger(schedule.horizonDays)
    ? dateRange(schedule.startDate, addDays(schedule.startDate, schedule.horizonDays - 1))
    : [];
  if (expectedDates.length) {
    const expectedEnd = expectedDates[expectedDates.length - 1];
    if (schedule.endDate !== expectedEnd) err('endDate ' + schedule.endDate + ' does not match startDate + horizonDays - 1 (' + expectedEnd + ')');
    for (const d of expectedDates) {
      if (!Object.prototype.hasOwnProperty.call(schedule.days, d)) err('missing schedule day ' + d);
    }
  }
  const idMap = bankItemsById(banks);
  const dates = Object.keys(schedule.days).sort();
  for (const d of dates) {
    if (!isDateString(d)) err('invalid schedule date key ' + JSON.stringify(d));
    else if (expectedDates.length && (d < expectedDates[0] || d > expectedDates[expectedDates.length - 1])) {
      err('schedule day outside horizon: ' + d);
    }
  }
  report.days = dates.length;
  report.bufferTargetDays = schedule.bufferTargetDays;
  const futureDays = dates.filter((d) => generatedDate && d > generatedDate).length;
  report.futureDaysQueued = futureDays;
  if (schedule.futureDaysQueued !== futureDays) {
    err('futureDaysQueued field (' + schedule.futureDaysQueued + ') does not match manifest (' + futureDays + ')');
  }
  if (Number.isInteger(schedule.bufferTargetDays) && futureDays < schedule.bufferTargetDays) {
    err('future schedule buffer is ' + futureDays + ' days, below bufferTargetDays ' + schedule.bufferTargetDays);
  }
  if (schedule.meetsBufferTarget !== (futureDays >= schedule.bufferTargetDays)) {
    err('meetsBufferTarget flag does not match futureDaysQueued/bufferTargetDays');
  }
  if (schedule.meetsBufferTarget !== true) err('release calendar buffer target is not met');

  const usedItems = new Set();
  const usedVariants = new Set();
  const firstScheduled = {};
  const lastId = {};
  const lastFact = {};
  const lastVariant = {};
  for (const p of presets) {
    lastId[p] = new Map();
    lastFact[p] = new Map();
    lastVariant[p] = new Map();
    report.presets[p] = { slots: 0, uniqueItems: new Set() };
  }

  for (let di = 0; di < dates.length; di++) {
    const date = dates[di];
    const day = schedule.days[date];
    if (!day || typeof day !== 'object' || Array.isArray(day)) { err(date + ': day entry must be an object'); continue; }
    const dayIds = new Map();
    for (const p of Object.keys(day)) {
      if (presets.indexOf(p) === -1) err(date + ': unexpected preset ' + p);
    }
    for (const preset of presets) {
      const entry = day[preset];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        err(date + ' ' + preset + ': missing preset entry');
        continue;
      }
      if (!entry.all || !Array.isArray(entry.all)) {
        err(date + ' ' + preset + ': missing .all slot list');
        continue;
      }
      const slots = entry.all;
      const pattern = logic.patternForPreset(preset);
      if (slots.length !== pattern.length) {
        err(date + ' ' + preset + ': expected ' + pattern.length + ' prompts, found ' + slots.length);
      }
      const seenLocal = new Set();
      for (let si = 0; si < slots.length; si++) {
        const slot = slots[si];
        const label = date + ' ' + preset + '[' + si + ']';
        if (!slot || typeof slot !== 'object') { err(label + ': slot must be an object'); continue; }
        const expectedKind = pattern[si];
        if (slot.kind !== expectedKind) err(label + ': kind ' + JSON.stringify(slot.kind) + ' does not match pattern ' + expectedKind);
        if (typeof slot.id !== 'string' || !slot.id) { err(label + ': missing id'); continue; }
        if (seenLocal.has(slot.id)) err(label + ': duplicate id ' + slot.id + ' within day/preset');
        seenLocal.add(slot.id);
        if (dayIds.has(slot.id)) err(label + ': item ' + slot.id + ' already used on ' + date + ' in ' + dayIds.get(slot.id));
        else dayIds.set(slot.id, preset);
        const found = idMap.get(slot.id);
        if (!found) { err(label + ': unknown item id ' + slot.id); continue; }
        const bankKind = MIX_TO_BANK[slot.kind] || slot.kind;
        if (found.kind !== bankKind) err(label + ': item ' + slot.id + ' is ' + found.kind + ', slot kind is ' + slot.kind);
        if (!itemActiveOnDate(found.item, date, schedule)) {
          const rel = effectiveReleaseDate(found.item);
          err(label + ': item ' + slot.id + ' is not active on ' + date +
            (found.item.status === 'retired' ? ' (retiredAt ' + found.item.retiredAt + ')' : ' (releaseDate ' + rel + ')'));
        }
        const vCount = variantCount(found.item);
        if (!Number.isInteger(slot.variant) || slot.variant < 0 || slot.variant >= vCount) {
          err(label + ': variant ' + JSON.stringify(slot.variant) + ' out of range 0..' + (vCount - 1));
        }
        const variant = Number.isInteger(slot.variant) ? slot.variant : 0;
        if (!cooldownOk(lastId[preset], slot.id, di, cooldown)) {
          err(label + ': item ' + slot.id + ' repeats within ' + cooldown + '-day cooldown (last ' + dates[lastId[preset].get(slot.id)] + ')');
        }
        const fk = found.item.factKey ? String(found.item.factKey).trim() : '';
        if (fk && !cooldownOk(lastFact[preset], fk, di, cooldown)) {
          err(label + ': factKey ' + fk + ' repeats within ' + cooldown + '-day cooldown');
        }
        const vk = slot.id + '#' + variant;
        if (!cooldownOk(lastVariant[preset], vk, di, cooldown)) {
          err(label + ': variant ' + vk + ' repeats within ' + cooldown + '-day cooldown');
        }
        lastId[preset].set(slot.id, di);
        if (fk) lastFact[preset].set(fk, di);
        lastVariant[preset].set(vk, di);
        report.slots += 1;
        report.presets[preset].slots += 1;
        report.presets[preset].uniqueItems.add(slot.id);
        usedItems.add(slot.id);
        usedVariants.add(vk);
        if (!firstScheduled[slot.id]) firstScheduled[slot.id] = date;
      }
    }
  }
  report.itemsUsed = usedItems.size;
  report.variantsUsed = usedVariants.size;
  for (const p of presets) report.presets[p].uniqueItems = report.presets[p].uniqueItems.size;

  // Release calendar consistency: queued items may not be scheduled before releaseDate.
  const expectedCal = buildReleaseCalendar(banks, schedule, { generatedAt: schedule.generatedAt || '' });
  if (Array.isArray(schedule.releaseCalendar)) {
    for (const row of expectedCal.queued) {
      if (row.firstScheduledDate && row.releaseDate && row.firstScheduledDate < row.releaseDate) {
        err('release calendar: ' + row.id + ' first scheduled ' + row.firstScheduledDate + ' before releaseDate ' + row.releaseDate);
      }
    }
    const byId = new Map(schedule.releaseCalendar.map((r) => [r && r.id, r]));
    for (const row of expectedCal.queued) {
      const got = byId.get(row.id);
      if (!got) { err('release calendar missing queued item ' + row.id); continue; }
      if (got.releaseDate !== row.releaseDate) err('release calendar ' + row.id + ': releaseDate ' + got.releaseDate + ' != ' + row.releaseDate);
      if (got.firstScheduledDate !== row.firstScheduledDate) err('release calendar ' + row.id + ': firstScheduledDate mismatch');
    }
  } else {
    err('schedule missing releaseCalendar array');
  }

  if (options.today && isDateString(options.today) && isDateString(schedule.endDate)) {
    const remaining = Math.max(0, daysBetween(options.today, schedule.endDate) + 1);
    report.remainingDaysFromToday = remaining;
    if (remaining < schedule.bufferTargetDays) {
      warnings.push('only ' + remaining + ' schedule days remain from ' + options.today + ' (buffer target ' + schedule.bufferTargetDays + ')');
    }
  }

  return { ok: errors.length === 0, errors, warnings, report };
}

/* ---------------- rendering / build ---------------- */

function renderScheduleJson(schedule) {
  return JSON.stringify(schedule, null, 2) + '\n';
}

function renderScheduleJs(schedule) {
  return [
    '/* Saber — GENERATED FILE, do not edit by hand.',
    '   Frozen ahead-of-time daily schedule (mixes + phrasing variants).',
    '   Source: content/bank/*.json + content/schedule-config.json.',
    '   Run `npm run questions:schedule` to rebuild. */',
    '(function (root) {',
    "  'use strict';",
    '',
    '  var SCHEDULE = ' + JSON.stringify(schedule, null, 2) + ';',
    '',
    '  root.SABER_SCHEDULE = SCHEDULE;',
    "  if (typeof module !== 'undefined' && module.exports) module.exports = SCHEDULE;",
    "})(typeof window !== 'undefined' ? window : globalThis);",
    ''
  ].join('\n');
}

function renderReleaseCalendar(schedule, calendarDays, config) {
  const queued = Array.isArray(schedule.releaseCalendar) ? schedule.releaseCalendar : [];
  return {
    version: 1,
    updatedAt: schedule.generatedAt,
    horizonStartDate: schedule.startDate,
    horizonEndDate: schedule.endDate,
    horizonDays: schedule.horizonDays,
    releaseStartDate: schedule.releaseStartDate,
    cooldownDays: schedule.cooldownDays,
    bufferTargetDays: schedule.bufferTargetDays,
    futureDaysQueued: schedule.futureDaysQueued,
    meetsBufferTarget: schedule.meetsBufferTarget,
    presets: schedule.presets.slice(),
    queued,
    days: calendarDays || {}
  };
}

function formatReport(result) {
  const lines = [];
  lines.push('Daily schedule validation');
  const r = result.report || {};
  lines.push('  days: ' + (r.days || 0) + ' · slots: ' + (r.slots || 0) + ' · items used: ' + (r.itemsUsed || 0) +
    ' · item+variant phrasings: ' + (r.variantsUsed || 0));
  lines.push('  future days queued: ' + (r.futureDaysQueued || 0) + ' / buffer target ' + (r.bufferTargetDays || 0));
  if (r.presets) {
    Object.keys(r.presets).forEach((p) => {
      lines.push('    ' + p + ': ' + r.presets[p].slots + ' slots · ' + r.presets[p].uniqueItems + ' unique items');
    });
  }
  if (result.errors && result.errors.length) {
    lines.push('Errors (' + result.errors.length + '):');
    result.errors.slice(0, 40).forEach((e) => lines.push('  ✗ ' + e));
    if (result.errors.length > 40) lines.push('  … ' + (result.errors.length - 40) + ' more');
  } else {
    lines.push('Errors: none');
  }
  if (result.warnings && result.warnings.length) {
    lines.push('Warnings (' + result.warnings.length + '):');
    result.warnings.forEach((w) => lines.push('  ! ' + w));
  }
  lines.push(result.ok ? 'OK' : 'FAILED');
  return lines.join('\n');
}

function loadScheduleFile(publicDir) {
  const jsonFile = path.join(publicDir, 'schedule.json');
  if (fs.existsSync(jsonFile)) return lib.readJson(jsonFile);
  return null;
}

/**
 * Build/check schedule files.
 * options: { bankDir, publicDir, configFile, calendarFile, check, today }
 */
function buildSchedule(options) {
  const opts = options || {};
  const bankDir = path.resolve(opts.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(opts.publicDir || lib.DEFAULT_PATHS.public);
  const configFile = path.resolve(opts.configFile || DEFAULT_CONFIG_FILE);
  const calendarFile = path.resolve(opts.calendarFile || DEFAULT_CALENDAR_FILE);
  const { banks, errors: readErrors } = lib.readBanks(bankDir);
  if (readErrors.length) return { ok: false, errors: readErrors, warnings: [], stale: [], written: [] };
  let validation;
  try {
    validation = validator.validateBanks(banks);
  } catch (err) {
    return { ok: false, errors: ['bank validation failed: ' + err.message], warnings: [], stale: [], written: [] };
  }
  if (!validation.ok) return { ok: false, errors: validation.errors, warnings: validation.warnings, stale: [], written: [] };
  let config;
  try { config = readConfig(configFile); } catch (err) {
    return { ok: false, errors: ['invalid schedule config ' + configFile + ': ' + err.message], warnings: [], stale: [], written: [] };
  }
  const existing = loadScheduleFile(publicDir);
  const gen = generateSchedule(banks, config, { existing });
  if (!gen.ok) return { ok: false, errors: gen.errors, warnings: [], stale: [], written: [] };
  const schedule = gen.schedule;
  const check = validateSchedule(schedule, banks, { today: opts.today });
  const warnings = check.warnings.slice();
  if (!check.ok) return { ok: false, errors: check.errors, warnings, stale: [], written: [], report: check.report };
  const calendar = renderReleaseCalendar(schedule, gen.calendarDays, config);
  const files = {
    'schedule.json': renderScheduleJson(schedule),
    'schedule.js': renderScheduleJs(schedule)
  };
  const calendarText = JSON.stringify(calendar, null, 2) + '\n';
  if (opts.check) {
    const stale = [];
    for (const name of Object.keys(files)) {
      const file = path.join(publicDir, name);
      let cur = null;
      try { cur = fs.readFileSync(file, 'utf8'); } catch (e) { cur = null; }
      if (cur !== files[name]) stale.push(name);
    }
    let curCal = null;
    try { curCal = fs.readFileSync(calendarFile, 'utf8'); } catch (e) { curCal = null; }
    if (curCal !== calendarText) stale.push(path.relative(lib.ROOT, calendarFile));
    return { ok: stale.length === 0, errors: [], warnings, stale, written: [], schedule, report: check.report, calendar };
  }
  if (opts.validateOnly) {
    const existingSchedule = loadScheduleFile(publicDir);
    if (!existingSchedule) return { ok: false, errors: ['public/schedule.json is missing'], warnings, stale: [], written: [], report: check.report };
    const res = validateSchedule(existingSchedule, banks, { today: opts.today });
    return { ok: res.ok, errors: res.errors, warnings: res.warnings, stale: [], written: [], schedule: existingSchedule, report: res.report };
  }
  const written = [];
  for (const name of Object.keys(files)) {
    fs.mkdirSync(publicDir, { recursive: true });
    fs.writeFileSync(path.join(publicDir, name), files[name]);
    written.push(name);
  }
  fs.mkdirSync(path.dirname(calendarFile), { recursive: true });
  fs.writeFileSync(calendarFile, calendarText);
  written.push(path.relative(lib.ROOT, calendarFile));
  return { ok: true, errors: [], warnings, stale: [], written, schedule, report: check.report, calendar };
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/schedule.js (--build | --check | --validate) ' +
      '[--bank <dir>] [--public <dir>] [--config <file>] [--calendar <file>] [--today YYYY-MM-DD]\n');
    return 0;
  }
  const mode = args.has('check') ? 'check' : (args.has('validate') ? 'validate' : 'build');
  const res = buildSchedule({
    bankDir: args.get('bank', lib.DEFAULT_PATHS.bank),
    publicDir: args.get('public', lib.DEFAULT_PATHS.public),
    configFile: args.get('config', DEFAULT_CONFIG_FILE),
    calendarFile: args.get('calendar', DEFAULT_CALENDAR_FILE),
    check: mode === 'check',
    validateOnly: mode === 'validate',
    today: args.get('today')
  });
  if (!res.ok) {
    if (res.errors && res.errors.length) {
      process.stderr.write('Schedule failed:\n');
      res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    }
    if (res.stale && res.stale.length) {
      process.stderr.write('Generated schedule files are stale: ' + res.stale.join(', ') + '\n');
      process.stderr.write('Run `npm run questions:schedule` to regenerate.\n');
    }
    return 1;
  }
  (res.warnings || []).forEach((w) => process.stderr.write('warning: ' + w + '\n'));
  if (res.report) process.stdout.write(formatReport({ ok: true, errors: [], warnings: res.warnings || [], report: res.report }) + '\n');
  if (mode === 'build') process.stdout.write('ok questions:schedule — wrote ' + res.written.join(', ') + '\n');
  else if (mode === 'check') process.stdout.write('ok questions:schedule --check — schedule files match generated manifest\n');
  else process.stdout.write('ok questions:schedule --validate — manifest is valid\n');
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  DEFAULT_CONFIG,
  DEFAULT_CONFIG_FILE,
  DEFAULT_CALENDAR_FILE,
  isDateString,
  addDays,
  dateRange,
  daysBetween,
  effectiveReleaseDate,
  itemActiveOnDate,
  variantCount,
  readConfig,
  generateSchedule,
  validateSchedule,
  buildReleaseCalendar,
  renderScheduleJson,
  renderScheduleJs,
  renderReleaseCalendar,
  formatReport,
  buildSchedule,
  main
};
