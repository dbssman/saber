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
    k: 1e3, thousand: 1e3, mil: 1e3,
    m: 1e6, million: 1e6, millon: 1e6, millones: 1e6,
    bn: 1e9, b: 1e9, billion: 1e9, millardo: 1e9, millardos: 1e9,
    billon: 1e12, billones: 1e12, trillion: 1e12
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

  /* Signless plain number with EN/ES separators and space grouping. */
  function parsePlainNumber(s) {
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

  function parseUnsuffixedNumber(s) {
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
      var mant = parsePlainNumber(sci[1].trim());
      if (!isNaN(mant)) return mant * Math.pow(10, Number(sci[2]));
    }
    // Multiplication scientific notation: 1.5 × 10^6, 1.5 x 10^6, 1.5*10^6.
    var mul = s.match(/^(.+?)\s*(?:×|·|\*|[xX])\s*10\s*\^\s*([+-]?\d+)$/);
    if (mul) {
      var mm = parsePlainNumber(mul[1].trim());
      if (!isNaN(mm)) return mm * Math.pow(10, Number(mul[2]));
    }
    return parsePlainNumber(s);
  }

  function parseWithSuffix(s) {
    // Spanish multi-word scale: "mil millones" = 10^9.
    var multi = s.match(/^(.+?)\s*mil\s+millones$/i);
    if (multi) {
      var baseMulti = parseUnsuffixedNumber(multi[1].trim());
      if (!isNaN(baseMulti)) return baseMulti * 1e9;
    }
    var m = s.match(/^(.*?)\s*([A-Za-z\u00C0-\u024F]+)$/);
    if (!m) return NaN;
    var prefix = m[1].trim();
    if (!prefix) return NaN;
    var suffix = m[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!Object.prototype.hasOwnProperty.call(NUMBER_SUFFIXES, suffix)) return NaN;
    var base = parseUnsuffixedNumber(prefix);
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
    var n = parseUnsuffixedNumber(s);
    if (isNaN(n)) n = parseWithSuffix(s);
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
      var opts = (n && Math.abs(n) < 0.01)
        ? { maximumSignificantDigits: 3 }
        : { maximumFractionDigits: 2 };
      return new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-US', opts).format(n);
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
      high: 'Casi perfecto: hasta los dioses del trivia aplauden.',
      mid: 'Un buen cóctel de ingenio, de los que enganchan.',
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
    PRESETS: PRESETS, presetOf: presetOf, buildMix: buildMix,
    dailyMix: dailyMix, practiceMix: practiceMix,
    parseNumber: parseNumber, magFactor: magFactor, magPoints: magPoints,
    UNITS: UNITS, DIMENSIONS: DIMENSIONS, unitInfo: unitInfo, unitLabel: unitLabel,
    unitsForItem: unitsForItem, itemDimension: itemDimension, itemBaseUnit: itemBaseUnit,
    convertUnit: convertUnit, convertToItemUnit: convertToItemUnit,
    resolveMagnitudeGuess: resolveMagnitudeGuess,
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
