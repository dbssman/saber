/* Saber PoC v2 — app / UI (vanilla JS, no dependencies).
   Adds: Dive Log (simulated percentiles + answer distributions), Mix Lab (classic vs naming),
   friend challenges via link, archive, Blitz (25 s), tolerant answer matching + suggestions,
   fun votes and a local stats/experiment dashboard. */
(function () {
  'use strict';

  var L = window.SaberLogic;
  var D = window.SABER_DATA;
  var STORAGE_KEY = 'saber.v1';
  var SUG_KEY = 'saber.suggestions.v1';
  var PARAMS = new URLSearchParams(location.search);
  var DATE_OVERRIDE = PARAMS.get('date');
  var RESET = PARAMS.get('reset');
  var BLITZ_MS = 25000;
  /* Opt-in layout mock only: ?ads=1 (both), ?ads=banner, ?ads=native. Default is ad-free. */
  var ADS_MOCK = (function () { var a = PARAMS.get('ads'); return (a === '1' || a === 'banner' || a === 'native') ? a : ''; })();

  /* ---------------- i18n (copy lives in i18n.js) ---------------- */
  var I18N = window.SABER_I18N || { en: {}, es: {} };

  function t(key) {
    return (I18N[S.lang] && I18N[S.lang][key]) || I18N.en[key] || key;
  }
  function tpl(key, vars) {
    var s = (I18N[S.lang] && I18N[S.lang][key]) || I18N.en[key] || key;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? String(vars[k]) : m; });
  }
  function pick(obj) { return obj ? (obj[S.lang] != null ? obj[S.lang] : obj.en) : ''; }
  function customPresetById(id) {
    if (!S || !Array.isArray(S.customPresets)) return null;
    for (var i = 0; i < S.customPresets.length; i++) if (S.customPresets[i] && S.customPresets[i].id === id) return S.customPresets[i];
    return null;
  }
  function presetObjFor(idOrObj) {
    if (idOrObj && typeof idOrObj === 'object' && Array.isArray(idOrObj.pattern)) return idOrObj;
    var id = typeof idOrObj === 'string' ? idOrObj : S.mix;
    if (L.PRESETS[id]) return L.PRESETS[id];
    var cp = customPresetById(id);
    if (cp) return cp;
    return L.PRESETS.classic;
  }
  function mixName(preset) {
    var id = typeof preset === 'string' ? preset : (preset && preset.id) || preset;
    if (L.PRESETS[id]) return t('mixName_' + id);
    var cp = customPresetById(id);
    if (cp && cp.name) return pick(cp.name);
    return id || t('mixName_classic');
  }
  function presetDesc(id) {
    if (L.PRESETS[id]) return t('presetDesc_' + id);
    return '';
  }
  function categoryLabel(cat) { return cat === 'all' ? t('categoryAll') : t('cat_' + cat); }
  function effectiveCategoryLabel(presetId, category) {
    if (category && category !== 'all' && L.CATEGORIES[category]) return t('cat_' + category);
    var p = presetObjFor(presetId);
    var cats = p && Array.isArray(p.categories) ? p.categories : ['*'];
    if (cats.length && cats.indexOf('*') === -1) return cats.map(function (c) { return t('cat_' + c); }).join(' · ');
    return t('categoryAll');
  }
  function kindCls(kind) {
    return kind === 'mc' ? 'mc' : (kind === 'mag' ? 'mag' : (kind === 'rarity' ? 'rar' :
      (kind === 'multi' ? 'multi' : (kind === 'numeric' ? 'num' : (kind === 'sizing' ? 'siz' : 'rar')))));
  }
  function kindLabel(kind) {
    var key = kind === 'mc' ? 'kind_mc' : (kind === 'mag' ? 'kind_mag' : (kind === 'rarity' ? 'kind_rarity' :
      (kind === 'multi' ? 'kind_multi' : (kind === 'numeric' ? 'kind_numeric' : (kind === 'sizing' ? 'kind_sizing' : 'kind_rarity')))));
    return t(key);
  }

  var TIER = { 2: 'tier2', 3: 'tier3', 4: 'tier4', 5: 'tier5' };

  /* ---------------- state ---------------- */
  function defaultMetrics() {
    return { runs: 0, dailies: 0, shares: 0, challengesCreated: 0, challengesWon: 0, challengesLost: 0,
      hints: 0, repairs: 0, suggestions: 0, diveLogs: 0, blitzRuns: 0, archiveRuns: 0, challengeRuns: 0, funUp: 0, funDown: 0 };
  }
  function defaultState() {
    var lang = 'en';
    try { if ((navigator.language || '').toLowerCase().indexOf('es') === 0) lang = 'es'; } catch (e) {}
    return { lang: lang, mix: 'classic', category: 'all', customPresets: [], tournaments: [],
      lastDailyDate: null, streak: 0, best: 0, days: 0, today: null, dailyResults: {},
      settingsUpdatedAt: null,
      adsToday: { date: null, n: 0 }, history: [], metrics: defaultMetrics() };
  }
  function loadState() {
    var s = defaultState();
    if (RESET) { try { localStorage.removeItem(STORAGE_KEY); } catch (e) {} }
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        for (var k in parsed) if (Object.prototype.hasOwnProperty.call(parsed, k)) s[k] = parsed[k];
        var dm = defaultMetrics();
        s.metrics = s.metrics || {};
        for (var m in dm) if (s.metrics[m] == null) s.metrics[m] = dm[m];
        if (!Array.isArray(s.history)) s.history = [];
      }
    } catch (e) {}
    var lp = PARAMS.get('lang');
    if (lp === 'en' || lp === 'es') s.lang = lp;
    if (!I18N[s.lang]) s.lang = 'en';
    if (!Array.isArray(s.customPresets)) s.customPresets = [];
    // keep only valid custom presets (defensive against stale/edited localStorage)
    var validCustom = [];
    s.customPresets.forEach(function (p) {
      var v = L.validateCustomPreset(p);
      if (v.ok) { v.preset.id = p.id && /^custom-[a-z0-9-]{1,44}$/.test(p.id) ? p.id : v.preset.id; validCustom.push(v.preset); }
    });
    s.customPresets = validCustom;
    if (!Array.isArray(s.tournaments)) s.tournaments = [];
    s.tournaments = s.tournaments.filter(function (t) {
      var v = L.validateTournament(t, s.customPresets);
      return v.ok;
    }).map(function (t) {
      return { id: t.id, name: t.name, presetId: t.presetId, category: t.category || 'all', days: t.days || 1,
        startDate: t.startDate || null, doneDays: Array.isArray(t.doneDays) ? t.doneDays.filter(function (n) { return Number.isInteger(n) && n >= 0; }) : [], createdAt: t.createdAt || null };
    });
    if (!s.dailyResults || typeof s.dailyResults !== 'object' || Array.isArray(s.dailyResults)) s.dailyResults = {};
    /* Keep all past and current daily scores on the fixed DAILY_MAX_POINTS (40) scale. */
    if (s.today && typeof s.today === 'object') {
      var nt = L.normalizeDailyScore(s.today.score, s.today.max);
      s.today.score = nt.score; s.today.max = nt.max;
    }
    Object.keys(s.dailyResults).forEach(function (dk) {
      var dr = s.dailyResults[dk];
      if (!dr || typeof dr !== 'object') return;
      var nd = L.normalizeDailyScore(dr.score, dr.max);
      dr.score = nd.score; dr.max = nd.max;
    });
    s.history.forEach(function (h) {
      if (h && h.mode === 'daily') {
        var nh = L.normalizeDailyScore(h.score, h.max);
        h.score = nh.score; h.max = nh.max;
      }
    });
    if (!L.PRESETS[s.mix] && !s.customPresets.some(function (p) { return p.id === s.mix; })) s.mix = 'classic';
    if (s.category !== 'all' && !L.CATEGORIES[s.category]) s.category = 'all';
    /* Migrate old category-baked presets (geo-*) to a pure preset + category. */
    if (L.migratePresetSelection) {
      var mig = L.migratePresetSelection(s.mix, s.category);
      s.mix = mig.preset; s.category = mig.category;
    }
    return s;
  }
  function saveState(noSync) {
    try {
      var fp = settingsSnapshot();
      if (lastSettingsSnapshot !== null && fp !== lastSettingsSnapshot) S.settingsUpdatedAt = new Date().toISOString();
      lastSettingsSnapshot = fp;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(S));
    } catch (e) {}
    if (!noSync) scheduleSyncPush();
  }
  function loadSuggestions() { try { var a = JSON.parse(localStorage.getItem(SUG_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveSuggestions(arr) { try { localStorage.setItem(SUG_KEY, JSON.stringify(arr)); } catch (e) {} }

  var S = loadState();
  var view = 'home';
  var run = null;
  var resultView = null;
  var diveView = null;
  var formError = '';
  var adTimer = null;
  var chModal = null;
  var exportText = '';
  var dismissedChallenge = false;
  var groupRoute = null;
  var AUTH = window.SaberAuth || null;
  var authReady = false;
  var authErrorRaw = '';
  var authBusy = false;
  var lastSettingsSnapshot = null;
  var syncTimer = null;
  var syncInFlight = false;
  var syncLastAt = null;
  lastSettingsSnapshot = settingsSnapshot();

  var CH = parseChallengeParams();

  function challengeMixFromIds(raw) {
    if (!raw) return null;
    var tokens = String(raw).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (tokens.length !== 8) return null;
    var seen = {}, out = [];
    var kinds = L.MIX_KINDS;
    for (var i = 0; i < tokens.length; i++) {
      var token = tokens[i];
      var variant = 0;
      var id = token;
      var at = token.lastIndexOf('@v');
      if (at !== -1) {
        id = token.slice(0, at);
        var vRaw = token.slice(at + 2);
        if (!/^\d+$/.test(vRaw)) return null;
        variant = Number(vRaw);
      }
      if (!id || seen[id]) return null;
      seen[id] = 1;
      var found = null;
      for (var k = 0; k < kinds.length; k++) {
        var item = findItem(kinds[k], id);
        if (!item) continue;
        var resolved = variant ? L.resolveScheduledVariant(kinds[k], item, variant) : item;
        if (!resolved) return null;
        found = { kind: kinds[k], item: resolved, variant: variant };
        break;
      }
      if (!found) return null;
      out.push(found);
    }
    return out;
  }
  function parseChallengeParams() {
    var sc = parseInt(PARAMS.get('ch'), 10);
    var d = PARAMS.get('chdate') || '';
    var mx = PARAMS.get('chmix') || '';
    if (!isFinite(sc) || sc < 0 || sc > 40 || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !L.PRESETS[mx]) return null;
    var name = (PARAMS.get('chn') || '').replace(/[<>]/g, '').trim().slice(0, 24);
    var mixItems = null;
    if (PARAMS.has('chitems')) {
      mixItems = challengeMixFromIds(PARAMS.get('chitems'));
      if (!mixItems) return null; // corrupted/unknown custom mix: don't compare against a different mix
    }
    return { score: sc, date: d, mix: mx, name: name, mixItems: mixItems };
  }

  function todayKey() { return DATE_OVERRIDE || L.dateKey(new Date()); }
  function addDays(dateStr, delta) {
    var p = dateStr.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta));
    return dt.toISOString().slice(0, 10);
  }
  function normalize() {
    var tk = todayKey();
    if (S.today && S.today.date !== tk) S.today = null;
    if (!S.adsToday || S.adsToday.date !== tk) S.adsToday = { date: tk, n: 0 };
  }
  normalize();

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* ---------------- icons (inline SVG, currentColor) ---------------- */
  var ICONS = {
    spark: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5L4.2 16.5"/>',
    quiz: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 1.9"/><circle cx="12" cy="17.1" r=".8" fill="currentColor" stroke="none"/>',
    estimate: '<path d="M4 9c2.5-2.1 5-2.1 7.5 0s5 2.1 7.5 0"/><path d="M4 15c2.5-2.1 5-2.1 7.5 0s5 2.1 7.5 0"/>',
    name: '<path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
    flame: '<path d="M12 3c.6 3.2 4.6 5 4.6 9.6A4.6 4.6 0 0 1 12 17.2a4.6 4.6 0 0 1-4.6-4.6c0-2 .9-3.4 2-4.6.2 1.6 1 2.6 2 3.2C11 8.6 11.4 5.6 12 3z"/>',
    star: '<path d="M12 3.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 17l-5.3 2.9 1.2-6L3.4 9.8l6-.7z"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>',
    bolt: '<path d="M13 2L5 13.5h6L10 22l8-11.5h-6z"/>',
    refresh: '<path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5M20 4.5v5h-5"/><path d="M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5M4 19.5v-5h5"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 19.5c0-3.2 2.6-5.2 6-5.2s6 2 6 5.2"/><circle cx="17" cy="9.2" r="2.2"/><path d="M16.4 14.6c2.6.2 4.6 1.9 4.6 4.6"/>',
    share: '<path d="M12 15V4M8.5 7.5L12 4l3.5 3.5"/><path d="M5 13.5v5.5h14v-5.5"/>',
    dive: '<path d="M12 4v10.5M8.2 10.8L12 14.6l3.8-3.8"/><path d="M4 18.5c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 4 0"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    bulb: '<path d="M9.5 18h5M10.3 21h3.4"/><path d="M12 3.2a5.8 5.8 0 0 0-3.4 10.5c.6.5 1 1.1 1 1.8v.5h4.8v-.5c0-.7.4-1.3 1-1.8A5.8 5.8 0 0 0 12 3.2z"/>',
    chart: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
    bag: '<path d="M5.5 8h13l1 12.5h-15z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 5.5H5.2a2.8 2.8 0 0 0 2.9 3M16 5.5h2.8a2.8 2.8 0 0 1-2.9 3M12 13v3.5M8.5 20h7M10 16.5h4v3.5h-4z"/>',
    edit: '<path d="M4 20h4l10.5-10.5-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    user: '<circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20c.9-3.6 3.7-5.5 7.2-5.5s6.3 1.9 7.2 5.5"/>',
    multi: '<path d="M4.5 7l1.8 1.8L9.5 5.6M4.5 13l1.8 1.8L9.5 11.6M4.5 19l1.8 1.8L9.5 17.6M12.5 7H20M12.5 13H20M12.5 19H20"/>',
    numeric: '<path d="M9.5 4L7 20M17 4l-2.5 16M4 9.5h16M3 15h16"/>',
    sizing: '<path d="M3.5 15.5l12-12 5 5-12 12z"/><path d="M8 11l2 2M11 8l2 2M14 5l2 2"/>',
    turn: '<path d="M4 8.5h13l-3-3M20 15.5H7l3 3"/>',
    golden: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    thumbUp: '<path d="M7 11v9H4v-9h3zm0 0 4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 1.9 2.5l-1.3 5A2 2 0 0 1 16.7 20H7"/>',
    thumbDown: '<path d="M17 13V4h3v9h-3zm0 0-4 7a2 2 0 0 1-2-2v-4H6a2 2 0 0 1-1.9-2.5l1.3-5A2 2 0 0 1 7.3 4H17"/>',
    shield: '<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3z"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function kindIcon(kind) {
    var name = kind === 'mc' ? 'quiz' : (kind === 'mag' ? 'estimate' : (kind === 'rarity' ? 'name' :
      (kind === 'multi' ? 'multi' : (kind === 'numeric' ? 'numeric' : (kind === 'sizing' ? 'sizing' : 'name')))));
    return icon(name);
  }
  function modeIcon(mode) { return icon(mode === 'turn' ? 'turn' : (mode === 'golden' ? 'golden' : 'grid')); }

  function $app() { return document.getElementById('app'); }

  /* ---------------- DOM morphing ----------------
     Update the existing DOM tree in place instead of replacing #app via
     innerHTML on every state change. Keeps focused inputs, scroll position and
     running animations intact, so hint/validation/poll updates don't flicker. */
  function sameNodeKind(a, b) {
    if (a.nodeType !== b.nodeType) return false;
    return a.nodeType !== 1 || a.tagName === b.tagName;
  }
  function morphAttrs(el, src) {
    var i, attr, name;
    for (i = el.attributes.length - 1; i >= 0; i--) {
      name = el.attributes[i].name;
      if (!src.hasAttribute(name)) el.removeAttribute(name);
    }
    for (i = 0; i < src.attributes.length; i++) {
      attr = src.attributes[i];
      name = attr.name;
      if ((name === 'value' || name === 'checked' || name === 'selected') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'OPTION')) continue;
      if (el.getAttribute(name) !== attr.value) el.setAttribute(name, attr.value);
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      if (document.activeElement !== el) {
        var want = src.getAttribute('value');
        want = want == null ? '' : want;
        if (el.value !== want) el.value = want;
      }
      if (el.tagName === 'INPUT') el.disabled = !!src.disabled;
      if (src.hasAttribute('disabled')) el.setAttribute('disabled', ''); else el.removeAttribute('disabled');
    }
  }
  function morphChildren(parent, srcParent) {
    var cur = parent.firstChild;
    var srcNodes = [];
    var n = srcParent.firstChild;
    while (n) { srcNodes.push(n); n = n.nextSibling; }
    for (var i = 0; i < srcNodes.length; i++) {
      var s = srcNodes[i];
      if (!cur) {
        parent.appendChild(document.importNode(s, true));
        continue;
      }
      if (!sameNodeKind(cur, s)) {
        var replacement = document.importNode(s, true);
        parent.replaceChild(replacement, cur);
        cur = replacement.nextSibling;
        continue;
      }
      if (cur.nodeType === 1) {
        morphAttrs(cur, s);
        morphChildren(cur, s);
      } else if (cur.nodeType === 3 && cur.nodeValue !== s.nodeValue) {
        cur.nodeValue = s.nodeValue;
      }
      cur = cur.nextSibling;
    }
    while (cur) {
      var rm = cur;
      cur = cur.nextSibling;
      parent.removeChild(rm);
    }
  }
  /* ---------------- legal footer + sign-in links ---------------- */
  var LEGAL_PATHS = {
    en: { privacy: '/privacy', cookies: '/cookies', terms: '/terms', legal: '/legal', deleteAccount: '/delete-account', contact: '/contact' },
    es: { privacy: '/es/privacidad', cookies: '/es/cookies', terms: '/es/terminos', legal: '/es/aviso-legal', deleteAccount: '/es/eliminar-cuenta', contact: '/es/contacto' }
  };
  function legalHref(page) {
    var map = LEGAL_PATHS[S.lang] || LEGAL_PATHS.en;
    return map[page] || '/';
  }
  function legalLink(page, labelKey) {
    return '<a class="text-link" href="' + esc(legalHref(page)) + '">' + esc(t(labelKey)) + '</a>';
  }
  function consentActive() {
    try {
      return !!(window.SaberConsent && typeof window.SaberConsent.isActive === 'function' && window.SaberConsent.isActive());
    } catch (e) { return false; }
  }
  function renderSiteFooter() {
    var links = [
      legalLink('privacy', 'legalFooterPrivacy'),
      legalLink('cookies', 'legalFooterCookies'),
      legalLink('terms', 'legalFooterTerms'),
      legalLink('legal', 'legalFooterLegal'),
      legalLink('deleteAccount', 'legalFooterDelete'),
      legalLink('contact', 'legalFooterContact')
    ];
    var html = '<footer class="site-footer" aria-label="' + esc(t('legalFooterAria')) + '">' +
      '<nav class="site-footer-links" aria-label="' + esc(t('legalFooterAria')) + '">' + links.join('') + '</nav>';
    if (consentActive()) {
      html += '<button type="button" class="text-link site-footer-cookie" data-action="cookie-settings">' + esc(t('cookieSettings')) + '</button>';
    }
    html += '<div class="site-footer-note">' + esc(t('legalFooterNote')) + '</div></footer>';
    return html;
  }
  function refreshSiteFooter() {
    try {
      var footer = document.querySelector('#app .site-footer');
      if (!footer) return;
      var holder = document.createElement('div');
      holder.innerHTML = renderSiteFooter();
      var next = holder.firstChild;
      if (next && footer.parentNode) footer.parentNode.replaceChild(next, footer);
    } catch (e) {}
  }
  function authLegalNoteHtml(includeConsentSentence) {
    var html = '<div class="auth-legal">';
    if (includeConsentSentence) {
      html += '<p>' + esc(t('authLegalLead')) + ' <a href="' + esc(legalHref('terms')) + '" target="_blank" rel="noopener">' +
        esc(t('authLegalTermsLink')) + '</a> ' + esc(t('authLegalMiddle')) + ' <a href="' + esc(legalHref('privacy')) +
        '" target="_blank" rel="noopener">' + esc(t('authLegalPrivacyLink')) + '</a>' + esc(t('authLegalEnd')) + '</p>';
    }
    html += '<p class="auth-legal-links">' +
      '<a href="' + esc(legalHref('privacy')) + '" target="_blank" rel="noopener">' + esc(t('legalFooterPrivacy')) + '</a> · ' +
      '<a href="' + esc(legalHref('cookies')) + '" target="_blank" rel="noopener">' + esc(t('legalFooterCookies')) + '</a> · ' +
      '<a href="' + esc(legalHref('terms')) + '" target="_blank" rel="noopener">' + esc(t('legalFooterTerms')) + '</a> · ' +
      '<a href="' + esc(legalHref('deleteAccount')) + '" target="_blank" rel="noopener">' + esc(t('legalFooterDelete')) + '</a> · ' +
      '<a href="' + esc(legalHref('contact')) + '" target="_blank" rel="noopener">' + esc(t('legalFooterContact')) + '</a>' +
      '</p></div>';
    return html;
  }
  function paintApp(html) {
    var app = $app();
    if (!app) return;
    if (String(html).indexOf('class="site-footer"') === -1) html = html + renderSiteFooter();
    if (!app.firstChild) { app.innerHTML = html; return; }
    var tpl = document.createElement('template');
    if (!('content' in tpl)) { app.innerHTML = html; return; }
    tpl.innerHTML = html;
    morphChildren(app, tpl.content);
  }
  function daysBetween(a, b) {
    var pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }
  function formatDateLabel(key) {
    var p = key.split('-').map(Number);
    var dt = new Date(p[0], p[1] - 1, p[2]);
    try { return dt.toLocaleDateString(S.lang === 'es' ? 'es-ES' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); }
    catch (e) { return key; }
  }
  function findItem(kind, id) {
    var bank = L.bankForMixKind(D, kind);
    for (var i = 0; i < bank.length; i++) if (bank[i].id === id) return bank[i];
    var legacy = (typeof window !== 'undefined' && window.SABER_LEGACY_DATA) ? L.bankForMixKind(window.SABER_LEGACY_DATA, kind) : [];
    for (var j = 0; j < legacy.length; j++) if (legacy[j].id === id) return legacy[j];
    return null;
  }
  function itemTitle(kind, item) {
    if (!item) return '';
    var s = kind === 'rarity' ? pick(item.prompt) : pick(item.question);
    return s.length > 56 ? s.slice(0, 55) + '…' : s;
  }
  function safeHttpUrl(raw) {
    var s = String(raw || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }
  function sourceLinkHtml(item, cls) {
    if (!item) return '';
    var url = safeHttpUrl(item.source);
    if (!url) return '';
    var title = item.sourceTitle && (pick(item.sourceTitle) || item.sourceTitle.en) ? pick(item.sourceTitle) : '';
    if (!title) {
      try { title = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { title = url; }
    }
    var label = t('sourceLabel') + ': ' + title;
    return '<a class="fb-source' + (cls ? ' ' + cls : '') + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' +
      icon('bulb') + '<span>' + esc(label) + '</span></a>';
  }
  function rankFor(score, max) {
    var m = max || L.DAILY_MAX_POINTS;
    var pct = m > 0 ? score / m : 0;
    if (pct >= 0.85) return t('resRank4');
    if (pct >= 0.65) return t('resRank3');
    if (pct >= 0.4) return t('resRank2');
    return t('resRank1');
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 2100);
  }
  function copyText(text, okMsg, onFail) {
    function fail() { if (onFail) onFail(); }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(okMsg || t('copied')); }, fail);
        return;
      }
    } catch (e) {}
    fail();
  }
  function isSignedInClient() {
    if (!AUTH) return false;
    try { return !!(AUTH.isConfigured() && AUTH.isSignedIn()); } catch (e) { return false; }
  }
  function authDisplayName(user) {
    if (!user) return '';
    var meta = user.user_metadata || {};
    var name = user.displayName || meta.full_name || meta.name || user.name || user.email || '';
    return String(name).trim();
  }
  /* Topbar account entry point: always visible so sign-in is reachable on
     mobile and desktop. When the custom backend has Google auth configured the
     modal starts the same-origin OAuth flow; otherwise it explains local-only mode. */
  function authAccountPill() {
    if (isSignedInClient()) {
      var user = null;
      try { user = AUTH.getUser(); } catch (e) {}
      var name = authDisplayName(user) || t('accountSignedIn');
      var initial = name.trim().charAt(0).toUpperCase() || 'S';
      return '<button class="pill-btn round acct-pill signed-in" data-action="account" aria-label="' +
        esc(tpl('accountAriaSignedIn', { name: name })) + '" title="' + esc(name) + '">' +
        '<span class="acct-initial" aria-hidden="true">' + esc(initial) + '</span></button>';
    }
    return '<button class="pill-btn acct-pill sign-in" data-action="account" aria-label="' + esc(t('signInAria')) +
      '" title="' + esc(t('signInAria')) + '">' + icon('user') +
      '<span class="acct-label">' + esc(t('signInCta')) + '</span></button>';
  }
  function langSwitch() {
    function opt(code, labelKey, text, title) {
      var active = S.lang === code;
      return '<button type="button" class="lang-opt' + (active ? ' active' : '') + '" data-action="lang" data-lang="' + code +
        '" aria-pressed="' + (active ? 'true' : 'false') + '" aria-label="' + esc(t(labelKey)) + '" title="' + esc(title) + '">' + text + '</button>';
    }
    return '<div class="lang-switch" role="group" aria-label="' + esc(t('langAria')) + '">' +
      opt('en', 'langEn', 'EN', 'English') + opt('es', 'langEs', 'ES', 'Español') + '</div>';
  }
  function topbar(extra) {
    return '<div class="topbar">' +
      '<div class="brand"><div class="brand-mark">' + icon('spark') + '</div><div class="brand-text"><div class="brand-name">Saber</div>' +
      '<div class="brand-tag">' + esc(t('brandTag')) + '</div></div></div>' +
      '<div class="top-actions">' + authAccountPill() + (extra || '') + langSwitch() +
      '</div></div>';
  }

  /* ---------------- home ---------------- */
  function compositionCounts(presetObj) {
    return L.countPattern(L.patternForPreset(presetObj));
  }
  function compositionText(presetObj) {
    var c = compositionCounts(presetObj);
    var parts = [];
    L.MIX_KINDS.forEach(function (k) { if (c[k] > 0) parts.push(c[k] + ' ' + kindLabel(k)); });
    return parts.join(' · ');
  }
  function categoriesText(cats) {
    if (!Array.isArray(cats) || !cats.length || cats.indexOf('*') !== -1) return t('categoryAll');
    return cats.map(function (c) { return t('cat_' + c); }).join(' · ');
  }
  function presetCatalogIds() {
    var ids = L.PRESET_CATALOG_IDS.slice();
    (S.customPresets || []).forEach(function (p) {
      if (p && p.id && ids.indexOf(p.id) === -1) ids.push(p.id);
    });
    return ids;
  }
  function homePresetIds() {
    var ids = [];
    if (S.mix && (L.PRESET_CATALOG_IDS.indexOf(S.mix) !== -1 || customPresetById(S.mix))) ids.push(S.mix);
    L.FEATURED_PRESET_IDS.forEach(function (id) {
      if (ids.length < 2 && ids.indexOf(id) === -1) ids.push(id);
    });
    return ids;
  }
  function presetDescFor(id) {
    return customPresetById(id) ? t('customPresetDesc') : presetDesc(id);
  }
  function presetCardHtml(id) {
    var cp = customPresetById(id);
    var active = S.mix === id;
    var name = mixName(id);
    var desc = presetDescFor(id);
    return '<div class="preset-wrap' + (active ? ' active' : '') + '">' +
      '<button type="button" class="preset-btn' + (active ? ' active' : '') + '" data-action="mix" data-mix="' + esc(id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
      '<span class="preset-name">' + esc(name) + '</span>' +
      '<span class="preset-desc">' + esc(desc) + '</span>' +
      '</button>' +
      (cp ? '<button type="button" class="preset-del" data-action="custom-delete" data-id="' + esc(id) + '" aria-label="' + esc(t('customDelete') + ' · ' + name) + '" title="' + esc(t('customDelete')) + '">' + icon('x') + '</button>' : '') +
      '</div>';
  }
  function renderTypesBlock(sample) {
    var html = '<div class="setup-block">' +
      '<div class="setup-label">' + esc(t('typesTitle')) + '</div>' +
      '<div class="type-grid" role="list" aria-label="' + esc(t('typesTitle')) + '">';
    L.MIX_KINDS.forEach(function (k) {
      var n = (sample && sample.counts && sample.counts[k]) || 0;
      html += '<span class="type-chip ' + kindCls(k) + (n ? '' : ' off') + '" role="listitem">' +
        kindIcon(k) + '<span class="type-chip-label">' + esc(kindLabel(k)) + '</span>' +
        '<span class="type-chip-n">' + (n ? '×' + n : '—') + '</span></span>';
    });
    html += '</div></div>';
    return html;
  }
  function renderCategoryBlock(sample) {
    var html = '<div class="setup-block">' +
      '<div class="setup-label">' + esc(t('categoryTitle')) + '</div>' +
      '<div class="cat-chips" role="group" aria-label="' + esc(t('categoryTitle')) + '">';
    var allActive = S.category === 'all';
    html += '<button type="button" class="cat-chip' + (allActive ? ' active' : '') + '" data-action="category" data-cat="all" aria-pressed="' + (allActive ? 'true' : 'false') + '">' + esc(t('categoryAll')) + '</button>';
    L.CATEGORY_IDS.forEach(function (c) {
      var on = S.category === c;
      html += '<button type="button" class="cat-chip' + (on ? ' active' : '') + '" data-action="category" data-cat="' + esc(c) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(t('cat_' + c)) + '</button>';
    });
    html += '</div>';
    if (sample && sample.length < 8) {
      var catName = (S.category && S.category !== 'all') ? categoryLabel(S.category) : t('categoryAll');
      html += '<div class="setup-note" role="status">' + esc(tpl('roundShortNote', { n: sample.length, category: catName })) + '</div>';
    }
    html += '</div>';
    return html;
  }
  function renderSetupSection(sample) {
    var homeIds = homePresetIds();
    var html = '<section class="card tight setup-card">' +
      '<div class="setup-head"><div class="eyebrow">' + esc(t('setupTitle')) + '</div>' +
      '<span class="setup-summary">' + esc(tpl('roundSummary', { n: sample.length, pts: sample.length * 5 })) + '</span></div>' +
      '<div class="setup-block">' +
      '<div class="setup-label">' + esc(t('presetsTitle')) + '</div>' +
      '<div class="preset-grid">';
    homeIds.forEach(function (id) { html += presetCardHtml(id); });
    html += '</div>' +
      '<button type="button" class="more-presets" data-action="more-presets" aria-haspopup="dialog">' +
      '<span>' + esc(t('presetsMore')) + '</span>' + icon('arrow') + '</button>' +
      '</div>' +
      renderTypesBlock(sample) +
      renderCategoryBlock(sample) +
      '<div class="fineprint setup-note-line">' + esc(t('presetsNote')) + '</div>' +
      '</section>';
    return html;
  }
  function openPresetsModal() {
    var ids = presetCatalogIds();
    var html = '<h2>' + esc(t('presetsModalTitle')) + '</h2>' +
      '<p>' + esc(t('presetsModalSub')) + '</p><div class="preset-list">';
    ids.forEach(function (id) {
      var cp = customPresetById(id);
      var active = S.mix === id;
      var name = mixName(id);
      html += '<div class="preset-row-wrap">' +
        '<button type="button" class="preset-row' + (active ? ' active' : '') + '" data-action="mix" data-mix="' + esc(id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        '<span class="preset-row-main"><span class="preset-row-name">' + esc(name) + '</span>' +
        '<span class="preset-row-desc">' + esc(presetDescFor(id)) + '</span></span>' +
        '<span class="preset-row-check" aria-hidden="true">' + (active ? icon('check') : '') + '</span>' +
        '</button>' +
        (cp ? '<button type="button" class="preset-del preset-del-row" data-action="custom-delete" data-id="' + esc(id) + '" aria-label="' + esc(t('customDelete') + ' · ' + name) + '" title="' + esc(t('customDelete')) + '">' + icon('x') + '</button>' : '') +
        '</div>';
    });
    html += '</div>' +
      '<button class="btn secondary small" type="button" data-action="custom-new">' + icon('plus') + esc(t('customCreate')) + '</button>' +
      '<button class="btn secondary" type="button" data-action="modal-close">' + esc(t('close')) + '</button>';
    openModal(html);
  }
  function renderModesSection(sample) {
    var presetObj = presetObjFor(S.mix);
    var modes = L.modesForMix(sample.mix).filter(function (m) { return m === 'turn' || m === 'golden' || m === 'grid'; });
    if (Array.isArray(presetObj.modes)) {
      modes = modes.filter(function (m) { return presetObj.modes.indexOf(m) !== -1; });
    }
    if (!modes.length) return '';
    var html = '<section class="card tight modes-card"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('modesTitle')) + '</div><div class="mode-grid">';
    modes.forEach(function (m) {
      html += '<button type="button" class="mode-btn" data-action="start-mode" data-mode="' + m + '">' +
        '<span class="mode-ic ' + m + '">' + modeIcon(m) + '</span>' +
        '<span class="mode-text"><b>' + esc(t('mode_' + m + '_name')) + '</b><small>' + esc(t('mode_' + m + '_desc')) + '</small></span>' +
        '</button>';
    });
    html += '</div><div class="fineprint" style="text-align:left;padding:8px 0 0">' + esc(t('modesNote')) + '</div></section>';
    return html;
  }
  function tournamentNextDay(t) {
    var done = Array.isArray(t.doneDays) ? t.doneDays : [];
    var next = 0;
    while (done.indexOf(next) !== -1 && next < t.days) next++;
    return next;
  }
  function renderCustomSection() {
    var tours = Array.isArray(S.tournaments) ? S.tournaments : [];
    var html = '<section class="card tight custom-card"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('customTitle')) + '</div>' +
      '<div class="btn-row custom-actions">' +
      '<button type="button" class="btn secondary small" data-action="custom-new">' + icon('plus') + esc(t('customCreate')) + '</button>' +
      '<button type="button" class="btn secondary small" data-action="tournament-new">' + icon('calendar') + esc(t('tournamentCreate')) + '</button>' +
      '</div>';
    if (S.customPresets && S.customPresets.length) {
      html += '<div class="fineprint" style="text-align:left;padding:8px 0 0">' + esc(t('customManageNote')) + '</div>';
    }
    if (!tours.length) {
      html += '<div class="empty-state">' + esc(t('tournamentEmpty')) + '</div>';
    } else {
      html += '<div class="tour-list">';
      tours.forEach(function (tor) {
        var done = Array.isArray(tor.doneDays) ? tor.doneDays : [];
        var next = tournamentNextDay(tor);
        var complete = next >= tor.days;
        var available = !!(L.PRESETS[tor.presetId] || customPresetById(tor.presetId));
        html += '<div class="tour-row"><div class="tour-info"><b>' + esc(pick(tor.name)) + '</b>' +
          '<span>' + esc(mixName(tor.presetId)) + ' · ' + esc(effectiveCategoryLabel(tor.presetId, tor.category || 'all')) + ' · ' +
          esc(tpl('tournamentProgress', { done: done.length, days: tor.days })) + '</span></div>' +
          (complete
            ? '<span class="tour-done">' + esc(t('tournamentDone')) + '</span>'
            : '<button type="button" class="btn small accent" data-action="play-tournament" data-id="' + esc(tor.id) + '"' + (available ? '' : ' disabled') + '>' + esc(tpl('tournamentPlay', { n: next + 1 })) + '</button>') +
          '<button type="button" class="tour-del" data-action="tournament-delete" data-id="' + esc(tor.id) + '" aria-label="' + esc(t('customDelete') + ' · ' + pick(tor.name)) + '" title="' + esc(t('customDelete')) + '">' + icon('x') + '</button>' +
          '</div>';
      });
      html += '</div>';
    }
    html += '</section>';
    return html;
  }
  function renderHome() {
    var tk = todayKey();
    var day = L.dayIndex(tk);
    var todayRes = (S.today && S.today.date === tk) ? S.today : null;
    var samePreset = todayRes && todayRes.preset === S.mix && (todayRes.category || 'all') === S.category;
    var streakTxt = S.streak > 0 ? String(S.streak) : '—';
    var sample = L.presetPreview(D, presetObjFor(S.mix), S.category);
    var html = topbar();

    if (CH && !dismissedChallenge) {
      html += '<div class="banner"><div class="banner-main">' + icon('users') + '<span>' + esc(tpl('challengeBanner', {
        name: CH.name || t('friendFallback'), score: CH.score, mix: mixName(CH.mix), date: formatDateLabel(CH.date)
      })) + '</span></div><div class="btn-row"><button class="btn small" data-action="accept-challenge">' + esc(t('acceptChallenge')) +
        '</button><button class="btn small secondary" data-action="dismiss-challenge">' + esc(t('dismiss')) + '</button></div></div>';
    }

    html += '<section class="card hero">' +
      '<div class="eyebrow">' + esc(tpl('heroEyebrow', { day: day, date: formatDateLabel(tk) })) + '</div>' +
      '<h1 class="hero-title"><span class="ht-line ht-1">' + esc(t('heroA')) + '</span><em class="ht-line ht-2">' + esc(t('heroB')) + '</em><span class="ht-line ht-3">' + esc(t('heroC')) + '</span></h1>' +
      '<p class="hero-sub">' + esc(t('heroSub')) + '</p>' +
      '<div class="mix-chips">' + renderKindChips(sample.counts) + '</div>' +
      '<div class="hero-active">' + esc(mixName(S.mix)) + ' · ' + esc(effectiveCategoryLabel(S.mix, S.category)) + '</div></section>';

    // Groups / live sessions entry
    html += '<section class="group-cta">' +
      '<div class="gc-head"><span class="gc-icon">' + icon('users') + '</span>' +
      '<div class="gc-titles"><div class="gc-eyebrow">' + esc(t('gEyebrow')) + '</div>' +
      '<div class="gc-title">' + esc(t('gTitle')) + '</div></div>' +
      '<span class="gc-pulse" title="' + esc(t('liveTag')) + '"></span></div>' +
      '<p class="gc-sub">' + esc(t('gSub')) + '</p>' +
      '<div class="gc-actions">' +
      '<button class="btn gc-primary" data-action="go-groups" data-mode="create">' + icon('users') + esc(t('gCreateBtn')) + '</button>' +
      '<button class="btn gc-ghost" data-action="go-groups" data-mode="join">' + esc(t('gJoinTab')) + '</button>' +
      '</div></section>';

    html += '<div class="stats">' +
      '<div class="stat' + (S.streak > 0 ? ' hot' : '') + (S.streak >= 3 ? ' milestone' : '') + '"><span class="sic">' + icon('flame') + '</span><div class="num">' + esc(streakTxt) + '</div><div class="lbl">' + esc(t('statStreak')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('star') + '</span><div class="num">' + (S.best || 0) + '<small>/' + L.DAILY_MAX_POINTS + '</small></div><div class="lbl">' + esc(t('statBest')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('calendar') + '</span><div class="num">' + (S.days || 0) + '</div><div class="lbl">' + esc(t('statDays')) + '</div></div>' +
      '</div>';

    html += renderSetupSection(sample);

    if (samePreset) {
      html += '<button class="btn accent" data-action="see-result">' + esc(t('seeResult')) + ' · ' + todayRes.score + '/' + todayRes.max + '</button>';
    } else {
      html += '<button class="btn accent btn-hero" data-action="start-daily">' + icon('play') + esc(t('playToday')) + '</button>';
      if (todayRes) {
        html += '<button class="text-link" data-action="see-result" style="width:100%">' + esc(tpl('seeResultOther', { mix: mixName(todayRes.preset) })) + '</button>';
      }
    }
    html += '<div class="btn-row"><button class="btn secondary" data-action="start-practice">' + icon('refresh') + esc(t('practice')) + '</button>' +
      '<button class="btn secondary" data-action="start-blitz">' + icon('bolt') + esc(t('blitz')) + '</button></div>' +
      '<div class="fineprint">' + esc(t('blitzNote')) + '</div>';

    html += renderModesSection(sample);
    html += renderCustomSection();

    // Archive (past 7 days, classic mix)
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('archiveTitle')) + '</div><div class="arch">';
    for (var i = 1; i <= 7; i++) {
      var d = addDays(tk, -i);
      html += '<div class="arch-row"><div class="arch-day">#' + L.dayIndex(d) + '</div><div class="arch-info"><b>' + esc(formatDateLabel(d)) + '</b><span>' + esc(t('mixClassic')) + '</span></div>' +
        '<button class="btn small secondary" data-action="archive" data-date="' + d + '">' + esc(t('playArrow')) + '</button></div>';
    }
    html += '</div></section>';

    html += '<section class="card"><div class="eyebrow" style="margin-bottom:10px">' + esc(t('howTitle')) + '</div><div class="how">' +
      '<div class="how-row"><div class="how-icon mc">' + icon('quiz') + '</div><div><b>' + esc(t('how1t')) + '</b><span>' + esc(t('how1d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon multi">' + icon('multi') + '</div><div><b>' + esc(t('how4t')) + '</b><span>' + esc(t('how4d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon num">' + icon('numeric') + '</div><div><b>' + esc(t('how5t')) + '</b><span>' + esc(t('how5d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon mag">' + icon('estimate') + '</div><div><b>' + esc(t('how2t')) + '</b><span>' + esc(t('how2d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon siz">' + icon('sizing') + '</div><div><b>' + esc(t('how6t')) + '</b><span>' + esc(t('how6d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon rar">' + icon('name') + '</div><div><b>' + esc(t('how3t')) + '</b><span>' + esc(t('how3d')) + '</span></div></div>' +
      '</div></section>';

    html += '<div class="footer-nav"><button class="text-link" data-action="stats">' + icon('chart') + esc(t('statsLink')) + '</button>' +
      '<button class="text-link" data-action="store">' + icon('bag') + esc(t('storeBtn')) + '</button></div>' +
      '<div class="fineprint">' + esc(t('fairNote')) + '</div>';
    paintApp(html);
  }
  function renderKindChips(counts) {
    var html = '';
    L.MIX_KINDS.forEach(function (k) {
      var n = (counts && counts[k]) || 0;
      if (!n) return;
      html += '<span class="chip ' + kindCls(k) + '">' + kindIcon(k) + ' ' + n + ' ' + esc(kindLabel(k)) + '</span>';
    });
    return html;
  }

  /* ---------------- play ---------------- */
  function clearTimer() {
    if (run && run._timer) { clearInterval(run._timer); run._timer = null; }
  }

  function blankDrafts() {
    return { _draftMag: '', _draftUnit: '', _draftRar: '', _draftMulti: [], _draftSizing: null, _draftGrid: '' };
  }
  function resetDrafts() {
    if (!run) return;
    var d = blankDrafts();
    for (var k in d) if (Object.prototype.hasOwnProperty.call(d, k)) run[k] = d[k];
    formError = '';
  }

  function startRun(opts) {
    clearTimer();
    var presetObj = presetObjFor(opts.presetObj || opts.preset || S.mix);
    var presetId = typeof opts.preset === 'string' ? opts.preset : (presetObj.id || S.mix);
    var category = opts.category != null ? opts.category : S.category;
    var date = opts.date || todayKey();
    var mix = opts.customMix ? opts.customMix : (opts.randomMix ? L.practicePresetMix(D, null, presetObj, category) : L.dailyPresetMix(D, date, presetObj, category));
    var drafts = blankDrafts();
    run = {
      isDaily: !!opts.isDaily, date: date, preset: presetId, presetObj: presetObj, category: category, mode: opts.mode || 'practice',
      blitz: !!opts.blitz, archive: opts.archive || null, challenge: opts.challenge || null, tournament: opts.tournament || null,
      mix: mix, idx: 0, answers: [], hintShown: false, hintHidden: [], _suggestSent: {},
      _draftMag: drafts._draftMag, _draftUnit: drafts._draftUnit, _draftRar: drafts._draftRar,
      _draftMulti: drafts._draftMulti, _draftSizing: drafts._draftSizing, _deadline: null, _deadlineIdx: -1, _timer: null
    };
    formError = '';
    view = 'play';
    render();
  }

  /** Evaluate any question-type payload → { ok, ans } or { ok:false, error }. */
  function evaluateAnswer(kind, item, payload) {
    payload = payload || {};
    if (kind === 'mc') {
      var k = Number(payload.chosen);
      if (!Number.isInteger(k) || k < 0 || k >= item.options.length) return { ok: false, error: 'formErrSelect' };
      return { ok: true, ans: { kind: 'mc', id: item.id, pts: k === item.correct ? 5 : 0, max: 5, chosen: k, correct: item.correct } };
    }
    if (kind === 'multi') {
      var sel = L.normalizeMultiSet(payload.selected);
      if (!sel.length) return { ok: false, error: 'formErrMulti' };
      var mpts = L.multiPoints(sel, item.correct);
      return { ok: true, ans: { kind: 'multi', id: item.id, pts: mpts, max: 5, selected: sel, correct: item.correct.slice() } };
    }
    if (kind === 'numeric' || kind === 'mag') {
      if (payload.skip) return { ok: true, ans: { kind: kind, id: item.id, pts: 0, max: 5, guess: null, timeout: false } };
      var res = L.resolveMagnitudeGuess(payload.raw, payload.unitId || null, item, S.lang);
      if (!res.ok) return { ok: false, error: res.error || 'formErrMag' };
      var pts = kind === 'numeric' ? L.numericPoints(res.value, item.answer) : L.magPoints(res.value, item.answer);
      return { ok: true, ans: { kind: kind, id: item.id, pts: pts, max: 5, guess: res.value, entered: res.entered, unitId: res.unitId, raw: res.raw } };
    }
    if (kind === 'sizing') {
      var v = Number(payload.value);
      if (!isFinite(v) || v <= 0) return { ok: false, error: 'formErrMagRange' };
      return { ok: true, ans: { kind: 'sizing', id: item.id, pts: L.sizingPoints(v, item.answer), max: 5, guess: v } };
    }
    if (payload.skip || payload.raw == null) {
      return { ok: true, ans: { kind: 'rarity', id: item.id, pts: 0, max: 5, matched: null, text: '' } };
    }
    var txt = String(payload.raw || '').trim();
    if (!txt) return { ok: false, error: 'formErrRar' };
    var m = L.matchRarity(item, txt);
    var matched = m ? m.answer : null;
    var mk = m ? m.kind : null;
    return { ok: true, ans: { kind: 'rarity', id: item.id, pts: matched ? L.rarityPoints(matched.tier) : 0, max: 5,
      matched: matched, text: txt, fuzzy: !!(m && mk !== 'exact'), matchKind: mk, typoish: !!(m && /typo|fuzzy|prefix/.test(mk)) } };
  }

  function submitMC(k) {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    var ev = evaluateAnswer('mc', item, { chosen: k });
    if (!ev.ok) return;
    clearTimer();
    run.answers[run.idx] = ev.ans;
    render();
  }

  function toggleMulti(idx) {
    if (!run) return;
    if (run.gameMode && run.game && run.game.phase !== 'question') return;
    if (!run.gameMode && run.answers[run.idx]) return;
    var n = Number(idx);
    if (!Number.isInteger(n)) return;
    var arr = Array.isArray(run._draftMulti) ? run._draftMulti.slice() : [];
    var pos = arr.indexOf(n);
    if (pos === -1) arr.push(n); else arr.splice(pos, 1);
    run._draftMulti = arr;
    formError = '';
    render();
  }

  function submitMulti() {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    var ev = evaluateAnswer('multi', item, { selected: run._draftMulti || [] });
    if (!ev.ok) { formError = ev.error || 'formErrMulti'; render(); return; }
    formError = ''; clearTimer();
    run.answers[run.idx] = ev.ans;
    render();
  }

  function currentSizingValue(item) {
    var b = L.sizingBounds(item);
    var rng = document.getElementById('siz-range');
    var t = rng ? Number(rng.value) / 1000 : (run && run._draftSizing != null ? run._draftSizing : L.sizingTFor(Math.sqrt(b.min * b.max), b.min, b.max));
    return L.sizingValueAt(t, b.min, b.max);
  }

  function submitSizing() {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    var ev = evaluateAnswer('sizing', item, { value: currentSizingValue(item) });
    if (!ev.ok) { formError = ev.error || 'formErrMagRange'; render(); return; }
    formError = ''; clearTimer();
    run.answers[run.idx] = ev.ans;
    render();
  }

  function magUnitText(unitId, item) {
    if (unitId && L.unitInfo(unitId)) return L.unitLabel(unitId, S.lang);
    return item ? pick(item.unit) : '';
  }

  function currentMagUnit(item) {
    if (!run) return null;
    var units = L.unitsForItem(item);
    if (!units.length) return null;
    if (run._draftUnit && units.indexOf(run._draftUnit) !== -1) return run._draftUnit;
    var base = L.itemBaseUnit(item);
    return (base && units.indexOf(base) !== -1) ? base : units[0];
  }

  function magEquivText(raw, unitId, item) {
    if (!item || !unitId) return '';
    var base = L.itemBaseUnit(item);
    if (!base || unitId === base) return '';
    var n = L.parseNumber(raw, S.lang);
    if (!isFinite(n) || n <= 0) return '';
    var val = L.convertUnit(n, unitId, base);
    if (!isFinite(val) || val <= 0) return '';
    return tpl('magEquiv', { value: L.formatNumber(val, S.lang), unit: magUnitText(base, item) });
  }

  /* Display a stored estimate guess in the unit the player entered (or the
     canonical item unit for legacy answers saved before units existed). */
  function magGuessDisplay(ans, item, withEquiv) {
    var base = L.itemBaseUnit(item);
    var entered = ans.entered != null ? ans.entered : ans.guess;
    var unitId = ans.unitId || null;
    var displayUnit = (unitId && unitId !== base) ? magUnitText(unitId, item) : (item ? pick(item.unit) : magUnitText(unitId, item));
    var txt = L.formatNumber(entered, S.lang) + (displayUnit ? ' ' + displayUnit : '');
    if (withEquiv && base && unitId && unitId !== base) {
      txt += ' (' + tpl('magEquiv', { value: L.formatNumber(ans.guess, S.lang), unit: magUnitText(base, item) }) + ')';
    }
    return txt;
  }

  function activeQuestionItem(prefix) {
    if (!run) return null;
    if (run.gameMode) {
      var g = run.game;
      if (!g || g.currentIdx == null || !run.mix[g.currentIdx]) return null;
      return run.mix[g.currentIdx].item;
    }
    var cur = run.mix[run.idx];
    return cur ? cur.item : null;
  }

  function updateUnitHint(prefix) {
    var el = document.getElementById(prefix + '-equiv');
    if (!el || !run) return;
    var item = activeQuestionItem(prefix);
    if (!item) return;
    var inp = document.getElementById(prefix + '-input');
    var sel = document.getElementById(prefix + '-unit');
    if (!inp || !sel) return;
    var text = magEquivText(inp.value, sel.value, item);
    if (el.textContent !== text) el.textContent = text;
  }
  function updateMagHint() { updateUnitHint('mag'); }
  function updateNumHint() { updateUnitHint('num'); }

  function submitNumericLike(kind, prefix) {
    var inp = document.getElementById(prefix + '-input');
    if (!inp) return;
    var cur = run.mix[run.idx], item = cur.item;
    var sel = document.getElementById(prefix + '-unit');
    var unitId = sel ? sel.value : null;
    run._draftMag = inp.value;
    if (sel) run._draftUnit = sel.value;
    var ev = evaluateAnswer(kind, item, { raw: inp.value, unitId: unitId });
    if (!ev.ok) { formError = ev.error || 'formErrMag'; render(); return; }
    formError = '';
    clearTimer();
    run.answers[run.idx] = ev.ans;
    render();
  }
  function submitMag() { submitNumericLike('mag', 'mag'); }
  function submitNumeric() { submitNumericLike('numeric', 'num'); }

  function submitRarity(raw) {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    if (raw === null) {
      formError = ''; clearTimer();
      run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: 0, max: 5, matched: null, text: '' };
      render(); return;
    }
    var txt = String(raw || '').trim();
    if (!txt) { formError = 'formErrRar'; render(); return; }
    formError = '';
    clearTimer();
    var m = L.matchRarity(item, txt);
    var matched = m ? m.answer : null;
    var matchKind = m ? m.kind : null;
    run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: matched ? L.rarityPoints(matched.tier) : 0, max: 5,
      matched: matched, text: txt, fuzzy: !!(m && matchKind !== 'exact'), matchKind: matchKind,
      typoish: !!(m && /typo|fuzzy|prefix/.test(matchKind)) };
    render();
  }

  function acceptSuggestion(ai) {
    if (!run) return;
    var cur = run.mix[run.idx], item = cur && cur.item;
    if (!item || cur.kind !== 'rarity') return;
    var prev = run.answers[run.idx];
    if (!prev || prev.matched) return;
    var a = item.answers && item.answers[Number(ai)];
    if (!a) return;
    run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: L.rarityPoints(a.tier), max: 5,
      matched: a, text: prev.text, fuzzy: true, matchKind: 'suggestion', viaSuggestion: true };
    render();
  }

  function recordTimeout() {
    if (!run || run.answers[run.idx]) return;
    var cur = run.mix[run.idx], item = cur.item;
    if (cur.kind === 'mc') run.answers[run.idx] = { kind: 'mc', id: item.id, pts: 0, max: 5, chosen: -1, correct: item.correct, timeout: true };
    else if (cur.kind === 'multi') run.answers[run.idx] = { kind: 'multi', id: item.id, pts: 0, max: 5, selected: [], correct: item.correct.slice(), timeout: true };
    else if (cur.kind === 'mag' || cur.kind === 'numeric' || cur.kind === 'sizing') run.answers[run.idx] = { kind: cur.kind, id: item.id, pts: 0, max: 5, guess: null, timeout: true };
    else run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: 0, max: 5, matched: null, text: '', timeout: true };
  }

  function blitzTick() {
    if (!run || view !== 'play') { clearTimer(); return; }
    var cur = run.mix[run.idx];
    if (!cur || run.answers[run.idx] || !run.blitz) { clearTimer(); return; }
    var remaining = run._deadline - Date.now();
    var sec = Math.max(0, Math.ceil(remaining / 1000));
    var te = document.getElementById('blitz-sec');
    var fe = document.getElementById('blitz-fill');
    var be = document.getElementById('blitz');
    if (te) te.textContent = sec + ' s';
    if (be) be.classList.toggle('low', remaining <= 10000 && remaining > 0);
    if (fe) fe.style.width = Math.max(0, Math.min(100, remaining / BLITZ_MS * 100)) + '%';
    if (remaining <= 0) { clearTimer(); recordTimeout(); render(); }
  }

  function onNext() {
    clearTimer();
    if (run.idx + 1 >= run.mix.length) { finishRun(); return; }
    run.idx += 1; run.hintShown = false; run.hintHidden = [];
    resetDrafts();
    render();
  }

  function finishRun() {
    clearTimer();
    var rawTotal = 0, rawMax = run.mix.length * L.POINTS_PER_PROMPT, marks = [], items = [];
    run.answers.forEach(function (a, ai) {
      rawTotal += a.pts; marks.push(L.emojiFor(a.pts, a.max));
      var mixEntry = run.mix[ai];
      var variantIdx = mixEntry && typeof mixEntry.variant === 'number' ? mixEntry.variant : 0;
      items.push({ kind: a.kind, id: a.id, variant: variantIdx, pts: a.pts, max: a.max });
    });
    var normDaily = run.isDaily ? L.normalizeDailyScore(rawTotal, rawMax) : null;
    var total = normDaily ? normDaily.score : rawTotal;
    var max = normDaily ? normDaily.max : rawMax;
    var tk = todayKey();
    var m = S.metrics;
    m.runs += 1;
    if (run.mode === 'blitz') m.blitzRuns += 1;
    if (run.mode === 'archive') m.archiveRuns += 1;
    if (run.mode === 'challenge') m.challengeRuns += 1;

    var answersCopy = JSON.parse(JSON.stringify(run.answers));
    var prevBest = S.best || 0;
    var rv = { isDaily: run.isDaily, mode: run.mode, date: run.date, preset: run.preset, category: run.category, blitz: run.blitz,
      archive: run.archive, challenge: null, tournament: run.tournament ? { id: run.tournament.id, day: run.tournament.day, days: run.tournament.days } : null,
      score: total, max: max, marks: marks, items: items, answers: answersCopy, fun: null, newBest: false };

    if (run.isDaily) {
      var prev = S.lastDailyDate;
      var newStreak = S.streak, repair = null;
      if (prev === tk) { /* already counted today */ }
      else if (prev && daysBetween(prev, tk) === 1) { newStreak = S.streak + 1; }
      else if (prev && daysBetween(prev, tk) === 2 && S.streak >= 2) { repair = { oldStreak: S.streak }; newStreak = 1; }
      else { newStreak = 1; }
      if (prev !== tk) { S.days = (S.days || 0) + 1; m.dailies += 1; }
      S.streak = newStreak; S.lastDailyDate = tk;
      rv.newBest = prevBest > 0 && total > prevBest;
      S.best = Math.max(prevBest, total);
      S.today = { date: tk, preset: run.preset, category: run.category, score: total, max: max, marks: marks, items: items, answers: answersCopy, fun: null, repair: repair };
      if (!S.dailyResults || typeof S.dailyResults !== 'object') S.dailyResults = {};
      S.dailyResults[tk] = { date: tk, preset: run.preset, category: run.category, score: total, max: max, marks: marks, items: items, answers: answersCopy, fun: null, repair: repair, clientUpdatedAt: new Date().toISOString() };
    }
    if (run.tournament) {
      for (var ti = 0; ti < S.tournaments.length; ti++) {
        if (S.tournaments[ti].id === run.tournament.id) {
          var tor = S.tournaments[ti];
          if (!Array.isArray(tor.doneDays)) tor.doneDays = [];
          var dayIdx = run.tournament.day - 1;
          if (tor.doneDays.indexOf(dayIdx) === -1) tor.doneDays.push(dayIdx);
          tor.doneDays.sort(function (a, b) { return a - b; });
          break;
        }
      }
    }
    if (run.challenge) {
      var ch = run.challenge;
      var d = total - ch.score;
      rv.challenge = { name: ch.name, score: ch.score, you: total, result: d > 0 ? 'win' : (d < 0 ? 'lose' : 'tie'), diff: Math.abs(d) };
      if (d > 0) m.challengesWon += 1; else if (d < 0) m.challengesLost += 1;
    }
    S.history.push({ date: run.date, mix: run.preset, preset: run.preset, mode: run.mode, score: total, max: max, fun: null,
      clientId: makeRunId(), clientUpdatedAt: new Date().toISOString() });
    if (S.history.length > 80) S.history = S.history.slice(-80);
    saveState();
    resultView = rv;
    view = 'result';
    render();
  }

  var OPT_KEYS = ['A', 'B', 'C', 'D'];
  function optionRows(item, state, ans) {
    var html = '<div class="options" role="group">';
    for (var k = 0; k < item.options.length; k++) {
      var cls = 'opt';
      if (state === 'live') {
        if (run.hintHidden.indexOf(k) !== -1) cls += ' dim';
        html += '<button type="button" class="' + cls + '" data-action="mc" data-idx="' + k + '">' +
          '<span class="key">' + OPT_KEYS[k] + '</span><span>' + esc(pick(item.options[k])) + '</span></button>';
      } else {
        if (k === ans.correct) cls += ' correct';
        else if (k === ans.chosen) cls += ' wrong';
        html += '<div class="' + cls + '" aria-disabled="true"><span class="key">' + OPT_KEYS[k] + '</span><span>' +
          esc(pick(item.options[k])) + '</span></div>';
      }
    }
    return html + '</div>';
  }
  function optionRowsMulti(item, state, ans) {
    var selected = (ans && ans.selected) || [];
    var html = '<div class="options multi-options" role="group">';
    for (var k = 0; k < item.options.length; k++) {
      var cls = 'opt multi-opt';
      var mark = '';
      if (state === 'live') {
        var on = selected.indexOf(k) !== -1;
        if (on) cls += ' selected';
        html += '<button type="button" class="' + cls + '" data-action="multi-toggle" data-idx="' + k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
          '<span class="key">' + OPT_KEYS[k] + '</span><span>' + esc(pick(item.options[k])) + '</span>' +
          '<span class="multi-mark" aria-hidden="true">' + icon(on ? 'check' : 'plus') + '</span></button>';
      } else {
        var isCorrect = item.correct.indexOf(k) !== -1;
        var picked = selected.indexOf(k) !== -1;
        if (isCorrect && picked) { cls += ' correct'; mark = icon('check'); }
        else if (isCorrect && !picked) { cls += ' missed'; mark = icon('check'); }
        else if (!isCorrect && picked) { cls += ' wrong'; mark = icon('x'); }
        html += '<div class="' + cls + '" aria-disabled="true"><span class="key">' + OPT_KEYS[k] + '</span><span>' +
          esc(pick(item.options[k])) + '</span><span class="multi-mark" aria-hidden="true">' + mark + '</span></div>';
      }
    }
    return html + '</div>';
  }
  function correctLetters(item) {
    return (item.correct || []).slice().sort(function (a, b) { return a - b; }).map(function (i) { return OPT_KEYS[i]; }).join(', ');
  }

  function numericInputHtml(kind, item) {
    var prefix = kind === 'numeric' ? 'num' : 'mag';
    var formId = prefix + '-form';
    var inputId = prefix + '-input';
    var units = L.unitsForItem(item);
    var unit = currentMagUnit(item);
    var inputHtml = '<input id="' + inputId + '" inputmode="decimal" autocomplete="off" placeholder="' + esc(t('phMag')) + '" value="' +
      esc(run._draftMag || '') + '" aria-label="' + esc(t(kind === 'numeric' ? 'fbYourAnswer' : 'fbYourGuess')) + '"' +
      (units.length ? ' aria-describedby="' + prefix + '-equiv"' : '') + '>';
    var row;
    if (units.length) {
      var opts = '';
      for (var i = 0; i < units.length; i++) {
        var uid = units[i];
        opts += '<option value="' + esc(uid) + '"' + (uid === unit ? ' selected' : '') + '>' + esc(magUnitText(uid, item)) + '</option>';
      }
      row = '<div class="input-row"><div class="input-wrap no-unit-pill">' + inputHtml + '</div>' +
        '<span class="unit-select-wrap"><select id="' + prefix + '-unit" class="unit-select" aria-label="' + esc(t('unitAria')) + '">' +
        opts + '</select></span></div>' +
        '<div class="mag-equiv" id="' + prefix + '-equiv" aria-live="polite">' + esc(magEquivText(run._draftMag || '', unit, item)) + '</div>';
    } else {
      row = '<div class="input-row"><div class="input-wrap">' + inputHtml +
        '<span class="input-unit">' + esc(pick(item.unit)) + '</span></div></div>';
    }
    return '<p class="q-sub">' + esc(t(kind === 'numeric' ? 'qSubNumeric' : 'qSubMag')) + '</p>' +
      '<form id="' + formId + '" autocomplete="off" novalidate>' + row +
      '<div class="form-error" role="alert">' + esc(formError ? t(formError) : '') + '</div>' +
      '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button></form>';
  }

  function multiInputHtml(item) {
    return '<p class="q-sub">' + esc(t('qSubMulti')) + '</p>' +
      '<form id="multi-form" autocomplete="off" novalidate>' +
      optionRowsMulti(item, 'live', { selected: run._draftMulti || [] }) +
      '<div class="form-error" role="alert">' + esc(formError ? t(formError) : '') + '</div>' +
      '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button></form>';
  }

  function sizingInputHtml(item) {
    var b = L.sizingBounds(item);
    var pos = run._draftSizing != null ? run._draftSizing : L.sizingTFor(Math.sqrt(b.min * b.max), b.min, b.max);
    var value = L.sizingValueAt(pos, b.min, b.max);
    var sliderVal = Math.round(pos * 1000);
    var readout = L.formatNumber(value, S.lang) + ' ' + pick(item.unit);
    return '<p class="q-sub">' + esc(t('qSubSizing')) + '</p>' +
      '<form id="siz-form" autocomplete="off" novalidate>' +
      '<div class="sizing-box"><div class="sizing-readout"><b id="siz-readout">' + esc(readout) + '</b></div>' +
      '<input id="siz-range" type="range" min="0" max="1000" step="1" value="' + sliderVal + '" ' +
      'aria-label="' + esc(t('kind_sizing')) + '" aria-valuetext="' + esc(readout) + '">' +
      '<div class="sizing-scale"><span>' + esc(L.formatNumber(b.min, S.lang)) + '</span><span>' + esc(L.formatNumber(b.max, S.lang)) + '</span></div></div>' +
      '<div class="form-error" role="alert">' + esc(formError ? t(formError) : '') + '</div>' +
      '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button></form>';
  }

  function rarityInputHtml(item) {
    return '<p class="q-sub">' + esc(t('qSubRar')) + '</p>' +
      '<form id="rar-form" autocomplete="off" novalidate><div class="input-wrap text">' +
      '<input id="rar-input" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="' +
      esc(t('phRar')) + '" value="' + esc(run._draftRar || '') + '"></div>' +
      '<div class="form-error" role="alert">' + esc(formError ? t(formError) : '') + '</div>' +
      '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button>' +
      '<button class="text-link" type="button" data-action="skip" style="width:100%">' + esc(t('skip')) + '</button></form>';
  }

  function renderQuestionInput(kind, item) {
    if (kind === 'mc') return optionRows(item, 'live', null);
    if (kind === 'multi') return multiInputHtml(item);
    if (kind === 'mag') return numericInputHtml('mag', item);
    if (kind === 'numeric') return numericInputHtml('numeric', item);
    if (kind === 'sizing') return sizingInputHtml(item);
    return rarityInputHtml(item);
  }

  function focusQuestionInput(kind) {
    var id = kind === 'mag' ? 'mag-input' : (kind === 'numeric' ? 'num-input' : (kind === 'rarity' ? 'rar-input' : null));
    if (!id) return;
    var inp = document.getElementById(id);
    if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); } }
  }

  function updateSizingReadout() {
    var rng = document.getElementById('siz-range');
    var out = document.getElementById('siz-readout');
    if (!rng || !out || !run) return;
    var item = activeQuestionItem('siz');
    if (!item) return;
    var b = L.sizingBounds(item);
    var t = Number(rng.value) / 1000;
    var text = L.formatNumber(L.sizingValueAt(t, b.min, b.max), S.lang) + ' ' + pick(item.unit);
    if (out.textContent !== text) out.textContent = text;
    rng.setAttribute('aria-valuetext', text);
  }

  function currentRunStreak() {
    if (!run || !Array.isArray(run.answers)) return 0;
    var n = 0;
    for (var i = run.idx; i >= 0; i--) {
      var a = run.answers[i];
      if (!a || !(a.pts >= 4)) break;
      n += 1;
    }
    return n;
  }

  function feedbackHeadHtml(ans, reward) {
    reward = reward || {};
    var badgeCls = ans.pts >= 4 ? 'good' : (ans.pts > 0 ? 'partial' : 'bad');
    var badgeTxt = ans.timeout ? t('fbTimeUp') : (ans.pts >= 4 ? t('fbNailed') : (ans.pts > 0 ? (ans.kind === 'rarity' ? t('fbValidRarity') : t('fbClose')) : t('fbMissed')));
    var badgeIcon = ans.timeout ? 'clock' : (ans.pts >= 4 ? 'check' : (ans.pts > 0 ? 'estimate' : 'x'));
    var pills = '';
    if (reward.rareTier === 5) {
      pills += '<span class="reward-pill rare-5">' + icon('name') + esc(t('rewardRare5')) + '</span>';
    } else if (reward.rareTier === 4) {
      pills += '<span class="reward-pill rare-4">' + icon('name') + esc(t('rewardRare4')) + '</span>';
    }
    if (reward.streak >= 3) {
      pills += '<span class="reward-pill streak-hit">' + icon('flame') + esc(tpl('rewardStreak', { n: reward.streak })) + '</span>';
    }
    var ptsCls = 'fb-pts' + (ans.pts >= 5 || reward.rareTier >= 4 || reward.streak >= 3 ? ' pop' : '');
    return '<div class="fb-head"><div class="fb-badges"><span class="fb-badge ' + badgeCls + '">' + icon(badgeIcon) + esc(badgeTxt) + '</span>' + pills + '</div>' +
      '<span class="' + ptsCls + '">+' + ans.pts + '<small>/5</small></span></div>';
  }

  function feedbackBodyHtml(kind, item, ans, opts) {
    opts = opts || {};
    var html = '';
    if (kind === 'mc') {
      html += optionRows(item, 'review', ans);
      html += '<div class="fb-answer"><small>' + esc(t('fbCorrect')) + '</small>' + esc(pick(item.options[item.correct])) + '</div>';
    } else if (kind === 'multi') {
      html += optionRowsMulti(item, 'review', ans);
      html += '<div class="fb-answer"><small>' + esc(t('fbCorrectSet')) + '</small>' +
        (item.correct || []).slice().sort(function (a, b) { return a - b; }).map(function (i) { return esc(pick(item.options[i])); }).join(' · ') + '</div>';
    } else if (kind === 'mag' || kind === 'numeric') {
      if (ans.timeout || ans.guess == null) {
        html += '<div class="fb-answer"><small>' + esc(t('fbNoAnswer')) + '</small></div>';
      } else {
        var f = L.magFactor(ans.guess, item.answer);
        html += '<div class="fb-answer"><small>' + esc(t(kind === 'numeric' ? 'fbYourAnswer' : 'fbYourGuess')) + '</small>' +
          esc(magGuessDisplay(ans, item, true)) + '</div>';
        var extra = kind === 'numeric'
          ? tpl('fbNumOff', { p: L.formatShare(L.numericError(ans.guess, item.answer) * 100, S.lang) })
          : tpl('fbOffBy', { f: L.formatNumber(f, S.lang) });
        html += '<div class="fb-answer"><small>' + esc(t('fbActual')) + '</small>' +
          esc(L.formatNumber(item.answer, S.lang) + ' ' + pick(item.unit)) + ' · ' + esc(extra) + '</div>';
      }
    } else if (kind === 'sizing') {
      if (ans.timeout || ans.guess == null) {
        html += '<div class="fb-answer"><small>' + esc(t('fbNoAnswer')) + '</small></div>';
      } else {
        var sf = L.magFactor(ans.guess, item.answer);
        html += '<div class="fb-answer"><small>' + esc(t('fbSizingValue')) + '</small>' +
          esc(L.formatNumber(ans.guess, S.lang) + ' ' + pick(item.unit)) + '</div>';
        html += '<div class="fb-answer"><small>' + esc(t('fbSizingActual')) + '</small>' +
          esc(L.formatNumber(item.answer, S.lang) + ' ' + pick(item.unit)) + ' · ' + esc(tpl('fbOffBy', { f: L.formatNumber(sf, S.lang) })) + '</div>';
      }
    } else {
      var nameTxt = ans.matched ? pick(ans.matched) : (ans.text ? ans.text : (ans.timeout ? t('fbNoAnswer') : t('fbSkipped')));
      var line = esc(nameTxt);
      if (ans.matched) line += ' — ' + esc(t(TIER[ans.matched.tier])) + ' (+' + L.rarityPoints(ans.matched.tier) + ')';
      else if (ans.text) line += ' — ' + esc(t('fbNotListed'));
      html += '<div class="fb-answer"><small>' + esc(t('fbYourAnswer')) + '</small>' + line + '</div>';
      if (ans.matched) {
        var share = L.formatShare(L.rarityShareFor(item, ans.matched), S.lang);
        html += '<div class="fb-answer" style="font-size:13.5px;color:var(--muted)">' + esc(tpl('fbCrowdShare', { p: share })) + '</div>';
      }
      if (ans.fuzzy && ans.matchKind !== 'suggestion') {
        var noteKey = ans.matchKind ? (/typo|fuzzy|prefix/.test(ans.matchKind) ? 'fbMatchTypo' : 'fbMatchVariant') : 'fbFuzzyNote';
        html += '<div class="hint-box">' + icon('bulb') + '<span>' + esc(t(noteKey)) + '</span></div>';
      }
      var sorted = item.answers.slice().sort(function (a, b) { return b.tier - a.tier || pick(a).localeCompare(pick(b)); });
      var shown = sorted.slice(0, 12);
      html += '<div class="fb-answer"><small>' + esc(tpl('fbValidCount', { n: item.answers.length })) + '</small></div><div class="answers-cloud">';
      shown.forEach(function (a) {
        var isYou = L.sameRarityAnswer(ans.matched, a);
        var rareHit = isYou && a.tier === 5;
        html += '<span class="ans-chip' + (a.tier === 5 ? ' s5' : '') + (isYou ? ' you' : '') + (rareHit ? ' rare-pulse' : '') + '">' + esc(pick(a)) + ' +' + a.tier + '</span>';
      });
      if (sorted.length > shown.length) html += '<span class="ans-chip">' + esc(tpl('fbMore', { n: sorted.length - shown.length })) + '</span>';
      html += '</div>';
      if (!opts.game && !ans.matched && ans.text) {
        var sug = L.closestRarityName(item, ans.text);
        var sugIdx = sug ? item.answers.indexOf(sug.answer) : -1;
        if (sug && sugIdx >= 0) {
          html += '<button class="suggest-card" data-action="accept-suggest" data-ai="' + sugIdx + '">' +
            '<span class="sg-ic">' + icon('bulb') + '</span>' +
            '<span class="sg-txt"><b>' + esc(tpl('didYouMean', { name: pick(sug.answer) })) + '</b>' +
            '<small>' + esc(t('didYouMeanHint')) + '</small></span>' + icon('arrow') + '</button>';
        }
        html += '<button class="text-link" data-action="suggest" data-id="' + esc(item.id) + '" style="width:100%">' + esc(t('suggestBtn')) + '</button>';
      }
    }
    if (item.explain && kind !== 'rarity') html += '<div class="fb-explain">' + esc(pick(item.explain)) + '</div>';
    html += sourceLinkHtml(item);
    return html;
  }

  function feedbackHtml(kind, item, ans, opts) {
    opts = opts || {};
    var rareTier = (kind === 'rarity' && ans.matched && ans.matched.tier >= 4) ? ans.matched.tier : 0;
    var streak = (!opts.game && ans.pts >= 4) ? currentRunStreak() : 0;
    var reward = { rareTier: rareTier, streak: streak };
    var fbCls = 'fb' + (rareTier === 5 ? ' fb-reward-rare' : (streak >= 3 ? ' fb-reward-streak' : ''));
    var html = '<div class="' + fbCls + '">' + feedbackHeadHtml(ans, reward) + feedbackBodyHtml(kind, item, ans, opts);
    if (opts.nextAction) {
      html += '<button class="btn" data-action="' + esc(opts.nextAction) + '">' + esc(opts.nextLabel || t('gameContinue')) + icon('arrow') + '</button></div>';
    } else {
      var last = run.idx + 1 >= run.mix.length;
      html += '<button class="btn" data-action="next">' + esc(t(last ? 'finish' : 'next')) + icon('arrow') + '</button></div>';
    }
    return html;
  }

  function hintTextFor(kind, item) {
    if (kind === 'mc') return t('hintMc');
    if (kind === 'multi') return t('hintMulti');
    return item && item.hint ? pick(item.hint) : '';
  }

  function renderPlay() {
    var cur = run.mix[run.idx], kind = cur.kind, item = cur.item;
    var ans = run.answers[run.idx];
    var score = 0; run.answers.forEach(function (a) { if (a) score += a.pts; });
    var modeTag = '';
    if (run.blitz) modeTag = '<span class="chip gold">' + icon('bolt') + esc(t('mode_blitz')) + '</span>';
    else if (run.mode === 'archive') modeTag = '<span class="chip plain">' + icon('calendar') + esc(t('mode_archive')) + ' · #' + L.dayIndex(run.date) + '</span>';
    else if (run.mode === 'challenge' && run.challenge) modeTag = '<span class="chip rar">' + icon('users') + esc(tpl('challengeVs', { name: run.challenge.name || t('friendFallback') })) + '</span>';
    else if (run.mode === 'tournament' && run.tournament) modeTag = '<span class="chip gold">' + icon('trophy') + esc(tpl('tournamentProgress', { done: run.tournament.day, days: run.tournament.days })) + '</span>';
    var steps = '';
    for (var di = 0; di < run.mix.length; di++) {
      var dcls = 'pdot' + (run.answers[di] ? ' done' : '') + (di === run.idx ? (ans ? ' current done' : ' current') : '');
      steps += '<i class="' + dcls + '"></i>';
    }
    var html = topbar('<button class="pill-btn round" data-action="quit" aria-label="' + esc(t('quitAria')) + '">' + icon('x') + '</button>');
    html += '<div class="play-top"><span class="progress-meta">' + (run.idx + 1) + ' / ' + run.mix.length + '</span>' +
      '<span class="score-pill">' + esc(tpl('scoreLabel', { s: score })) + '</span></div>' +
      '<div class="steps steps-' + kindCls(kind) + '">' + steps + '</div>';
    var kc = kindCls(kind);
    html += '<section class="card q-card q-' + kc + '">' +
      '<div class="q-tags"><span class="chip ' + kc + '">' + kindIcon(kind) + ' ' + esc(kindLabel(kind)) + '</span>' +
      '<span class="chip plain">' + esc(categoryLabel(item.category)) + '</span>' + modeTag + '</div>' +
      '<h2 class="q-text">' + esc(kind === 'rarity' ? pick(item.prompt) : pick(item.question)) + '</h2>';
    if (!ans) {
      if (run.blitz) {
        html += '<div class="blitz" id="blitz"><span class="blitz-time">' + icon('clock') + '<b id="blitz-sec">25 s</b></span>' +
          '<div class="blitz-bar"><i id="blitz-fill" style="width:100%"></i></div></div>';
      }
      if (run.hintShown) {
        html += '<div class="hint-box' + (kind === 'rarity' ? ' green' : '') + '">' + icon('bulb') + '<span>' + esc(hintTextFor(kind, item)) + '</span></div>';
      }
      html += renderQuestionInput(kind, item);
      if (!run.hintShown) {
        html += '<div class="hint-row"><span></span><button type="button" class="hint-btn" data-action="hint">' + icon('bulb') + esc(t('hintBtn')) + '</button></div>';
      }
    } else {
      html += feedbackHtml(kind, item, ans);
    }
    html += '</section>';
    paintApp(html);
    if (!ans && (kind === 'mag' || kind === 'numeric')) {
      var prefix = kind === 'numeric' ? 'num' : 'mag';
      var sel = document.getElementById(prefix + '-unit');
      var want = currentMagUnit(item);
      if (sel && want && sel.value !== want) sel.value = want;
      updateUnitHint(prefix);
    }
    if (!ans && run.blitz) {
      if (run._deadlineIdx !== run.idx || !run._deadline) { run._deadlineIdx = run.idx; run._deadline = Date.now() + BLITZ_MS; }
      clearTimer();
      run._timer = setInterval(blitzTick, 200);
      blitzTick();
    }
    if (!ans) focusQuestionInput(kind);
  }

  /* ---------------- game modes (hot-seat, opt-in) ---------------- */
  function startGameRun(mode, players) {
    clearTimer();
    var presetObj = presetObjFor(S.mix);
    var date = todayKey();
    var mix = L.dailyPresetMix(D, date, presetObj, S.category);
    if (!mix.length) { toast(t('gameNeedMix')); return; }
    var item = null, game = null;
    if (mode === 'turn') {
      game = L.createTurnGame(mix, players);
      L.turnAutoPick(game, mix);
    } else if (mode === 'golden') {
      game = L.createGoldenGame(mix, players, 2);
    } else if (mode === 'grid') {
      for (var i = 0; i < mix.length; i++) if (mix[i].kind === 'rarity') { item = mix[i].item; break; }
      if (!item) { toast(t('gameNeedGrid')); return; }
      game = L.createGridGame(item, players);
    } else return;
    var drafts = blankDrafts();
    run = {
      isDaily: false, date: date, preset: typeof S.mix === 'string' ? S.mix : presetObj.id, presetObj: presetObj,
      category: S.category, mode: mode, gameMode: mode, mix: mix, gridItem: item, game: game,
      answers: [], blitz: false, archive: null, challenge: null, tournament: null, hintShown: false, hintHidden: [],
      _draftMag: drafts._draftMag, _draftUnit: drafts._draftUnit, _draftRar: drafts._draftRar,
      _draftMulti: drafts._draftMulti, _draftSizing: drafts._draftSizing, _draftGrid: drafts._draftGrid,
      _deadline: null, _deadlineIdx: -1, _timer: null
    };
    formError = '';
    view = 'play';
    render();
  }

  function gameCurrentQuestion() {
    if (!run || !run.game) return null;
    if (run.gameMode !== 'turn' && run.gameMode !== 'golden') return null;
    var idx = run.game.currentIdx;
    if (idx == null || !run.mix[idx]) return null;
    return run.mix[idx];
  }

  function gameAnswer(kind, payload) {
    var cur = gameCurrentQuestion();
    if (!cur) return;
    var ev = evaluateAnswer(kind, cur.item, payload);
    if (!ev.ok) { formError = ev.error || 'formErrMag'; render(); return; }
    formError = '';
    if (run.gameMode === 'turn') L.turnAnswer(run.game, run.mix, ev.ans);
    else if (run.gameMode === 'golden') L.goldenAnswer(run.game, run.mix, ev.ans);
    resetDrafts();
    render();
  }

  function onGameNext() {
    if (!run || !run.game) return;
    var g = run.game;
    if (run.gameMode === 'turn') {
      L.turnContinue(g, run.mix);
      if (!g.done) L.turnAutoPick(g, run.mix);
    } else if (run.gameMode === 'golden') {
      L.goldenContinue(g, run.mix);
    } else return;
    resetDrafts();
    if (g.done) finishGame(); else render();
  }

  function onTurnPick(cat) {
    if (!run || !run.game || run.gameMode !== 'turn') return;
    if (L.turnPickCategory(run.game, run.mix, cat)) { resetDrafts(); render(); }
  }

  function submitGrid(raw) {
    if (!run || !run.game || run.gameMode !== 'grid') return;
    var res = L.gridGuess(run.game, run.gridItem, raw);
    run._draftGrid = '';
    formError = '';
    if (res.done) { finishGame(); return; }
    render();
  }

  function finishGame() {
    clearTimer();
    if (!run || !run.game) return;
    var g = run.game;
    S.metrics.runs = (S.metrics.runs || 0) + 1;
    saveState();
    resultView = {
      isGame: true, gameMode: run.gameMode, mode: run.gameMode, date: run.date, preset: run.preset,
      game: JSON.parse(JSON.stringify(g)), gameItemId: run.gridItem ? run.gridItem.id : null,
      items: (run.mix || []).map(function (x) { return { kind: x.kind, id: x.item.id }; }), fun: null
    };
    run = null;
    view = 'result';
    render();
  }

  function playerScoreCards(g, mode) {
    var html = '<div class="duel-board">';
    for (var i = 0; i < g.players.length; i++) {
      var p = g.players[i];
      var active = !g.done && g.active === i && (g.phase !== 'feedback');
      var meta = '';
      if (mode === 'turn') {
        meta = p.wedges && p.wedges.length
          ? p.wedges.map(function (c) { return '<span class="wedge">' + esc(t('cat_' + c)) + '</span>'; }).join('')
          : '<span class="dp-muted">' + esc(t('gameNoWedges')) + '</span>';
      } else if (mode === 'golden') {
        meta = i === g.active ? '<span class="dp-muted">' + esc(tpl('gameShooter', { name: p.name })) + '</span>' : '';
      } else if (mode === 'grid') {
        var tiles = 0;
        for (var a = 0; a < g.answers.length; a++) if (g.answers[a].found && g.answers[a].owner === i) tiles += 1;
        meta = '<span class="dp-muted">' + tiles + ' / ' + g.total + '</span>';
      }
      html += '<div class="duel-player' + (active ? ' active' : '') + (i === 0 ? ' p0' : ' p1') + '">' +
        '<div class="dp-top"><span class="dp-name">' + esc(p.name) + '</span><span class="dp-score">' + p.score + '</span></div>' +
        '<div class="dp-meta">' + meta + '</div></div>';
    }
    html += '</div>';
    return html;
  }

  function gameQuestionCard(cur, opts) {
    var kind = cur.kind, item = cur.item, kc = kindCls(kind);
    var html = '<section class="card q-card q-' + kc + '">' +
      '<div class="q-tags"><span class="chip ' + kc + '">' + kindIcon(kind) + ' ' + esc(kindLabel(kind)) + '</span>' +
      '<span class="chip plain">' + esc(categoryLabel(item.category)) + '</span></div>' +
      '<h2 class="q-text">' + esc(kind === 'rarity' ? pick(item.prompt) : pick(item.question)) + '</h2>';
    if (opts.ans) {
      html += feedbackHtml(kind, item, opts.ans, { game: true, nextAction: opts.nextAction || 'game-next', nextLabel: opts.nextLabel });
    } else {
      html += renderQuestionInput(kind, item);
    }
    html += '</section>';
    return html;
  }

  function renderGamePlay() {
    var g = run.game, mode = run.gameMode;
    var html = topbar('<button class="pill-btn round" data-action="quit" aria-label="' + esc(t('quitAria')) + '">' + icon('x') + '</button>');
    html += '<div class="play-top"><span class="progress-meta"><span class="chip ' + (mode === 'golden' ? 'gold' : (mode === 'grid' ? 'rar' : 'mc')) + '">' +
      modeIcon(mode) + ' ' + esc(t('mode_' + mode + '_name')) + '</span></span>' +
      (mode === 'golden' ? '<span class="score-pill">' + esc(tpl('gamePot', { s: g.pot })) + '</span>' : '') + '</div>';
    html += playerScoreCards(g, mode);

    if (mode === 'turn') {
      if (g.phase === 'pick') {
        var cats = L.turnAvailableCategories(g, run.mix);
        var who = g.players[g.active].name;
        html += '<section class="card tight mode-panel"><div class="eyebrow">' + esc(tpl('gameTurnOf', { name: who })) + '</div>' +
          '<h2 class="q-text">' + esc(tpl('gamePickCategory', { name: who })) + '</h2>' +
          '<p class="q-sub">' + esc(t('gameTurnRule')) + '</p><div class="cat-chips">';
        cats.forEach(function (c) {
          html += '<button type="button" class="cat-chip" data-action="turn-pick" data-cat="' + esc(c) + '">' + esc(t('cat_' + c)) + '</button>';
        });
        html += '</div></section>';
      } else {
        var curT = run.mix[g.currentIdx];
        if (curT) {
          if (g.phase === 'feedback' && g.last && g.last.ans) {
            html += gameQuestionCard(curT, { ans: g.last.ans, nextAction: 'game-next', nextLabel: g.used.length >= run.mix.length ? t('gameSeeResult') : t('gameContinue') });
          } else {
            html += gameQuestionCard(curT, {});
          }
        }
      }
    } else if (mode === 'golden') {
      if (g.phase === 'question' || g.phase === 'feedback') {
        var curG = run.mix[g.currentIdx];
        if (curG) {
          var awardHtml = '';
          if (g.phase === 'feedback' && g.lastAward) {
            var wname = g.players[g.lastAward.winner].name;
            awardHtml = '<div class="banner award-banner"><div class="banner-main">' + icon('golden') + '<span>' +
              esc(tpl(g.lastAward.reason === 'cleared' ? 'gameAwardedClear' : 'gameAwardedMiss', { winner: wname, amount: g.lastAward.amount })) +
              '</span></div></div>';
          } else if (g.phase === 'question') {
            awardHtml = '<div class="fineprint" style="text-align:left">' + esc(t('gameGoldenRule')) + '</div>';
          }
          if (g.phase === 'feedback' && g.last && g.last.ans) {
            var more = !g.lastAward || g.section + 1 < g.sectionsTotal;
            html += awardHtml + gameQuestionCard(curG, { ans: g.last.ans, nextAction: 'game-next', nextLabel: more ? (g.lastAward ? t('gameContinue') : t('gameContinue')) : t('gameSeeResult') });
          } else {
            html += awardHtml + gameQuestionCard(curG, {});
          }
        }
      }
    } else if (mode === 'grid') {
      var item = run.gridItem;
      var p = g.players[g.active];
      html += '<section class="card q-card q-rar">' +
        '<div class="q-tags"><span class="chip rar">' + icon('name') + ' ' + esc(kindLabel('rarity')) + '</span>' +
        '<span class="chip plain">' + esc(categoryLabel(item.category)) + '</span>' +
        '<span class="chip gold">' + esc(tpl('gridLabel', { found: g.foundCount, total: g.total })) + '</span></div>' +
        '<h2 class="q-text">' + esc(pick(item.prompt)) + '</h2>' +
        '<p class="q-sub">' + esc(t('gridFindAll')) + '</p>' +
        '<div class="grid-board">';
      for (var ai = 0; ai < g.answers.length; ai++) {
        var slot = g.answers[ai];
        if (slot.found) {
          var ownerName = g.players[slot.owner] ? g.players[slot.owner].name : '';
          html += '<div class="grid-tile found owner' + (slot.owner || 0) + '" title="' + esc(ownerName) + '">' +
            '<b>' + esc(slot[S.lang] || slot.en) + '</b><span>' + esc(ownerName) + ' · +' + L.rarityPoints(slot.tier) + '</span></div>';
        } else {
          html += '<div class="grid-tile hidden" aria-label="' + esc(t('gridTileHidden')) + '"><b>?</b><span>' + esc(t('tier' + slot.tier)) + '</span></div>';
        }
      }
      html += '</div>';
      var msg = '';
      if (g.last) {
        if (g.last.type === 'found') {
          var foundAns = g.last[S.lang] || g.last.en;
          msg = tpl('gridFound', { name: g.players[g.last.player].name, answer: foundAns, pts: g.last.pts });
        } else if (g.last.type === 'duplicate') {
          msg = tpl('gridDuplicate', { name: g.players[g.active].name });
        } else if (g.last.type === 'empty') {
          msg = tpl('gridEmpty', { name: g.players[g.active].name });
        } else if (g.last.type === 'invalid') {
          msg = tpl('gridInvalid', { name: g.players[g.active].name });
        }
      }
      html += (msg ? '<div class="grid-msg" role="status">' + esc(msg) + '</div>' : '') +
        '<form id="grid-form" autocomplete="off" novalidate>' +
        '<p class="q-sub"><b>' + esc(tpl('gridTurn', { name: p.name })) + '</b></p>' +
        '<div class="input-wrap text"><input id="grid-input" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="' +
        esc(t('gridInputPh')) + '" value="' + esc(run._draftGrid || '') + '"></div>' +
        '<div class="form-error" role="alert">' + esc(formError ? t(formError) : '') + '</div>' +
        '<button class="btn" type="submit">' + esc(t('gridSubmit')) + '</button>' +
        '<button class="text-link" type="button" data-action="grid-pass" style="width:100%">' + esc(t('gridPass')) + '</button></form></section>';
    }
    paintApp(html);
    if (mode === 'grid') {
      var gi = document.getElementById('grid-input');
      if (gi) { try { gi.focus({ preventScroll: true }); } catch (e) { gi.focus(); } }
    } else {
      var curQ = run.mix[g.currentIdx];
      if (curQ && g.phase !== 'feedback') {
        if (curQ.kind === 'mag' || curQ.kind === 'numeric') {
          var prefix = curQ.kind === 'numeric' ? 'num' : 'mag';
          var sel = document.getElementById(prefix + '-unit');
          var want = currentMagUnit(curQ.item);
          if (sel && want && sel.value !== want) sel.value = want;
          updateUnitHint(prefix);
        }
        focusQuestionInput(curQ.kind);
      }
    }
  }

  /* ---------------- result ---------------- */
  function resultSubtitle(r) {
    if (r.mode === 'daily') return S.streak > 0 ? tpl(S.streak === 1 ? 'resStreakOne' : 'resStreak', { n: S.streak }) : t('resStreakNone');
    if (r.mode === 'blitz') return t('resBlitzSub');
    if (r.mode === 'archive') return t('resArchiveSub');
    if (r.mode === 'challenge') return t('resChallengeSub');
    if (r.mode === 'tournament') {
      if (!r.tournament) return t('resPracticeSub');
      if (r.tournament.day >= r.tournament.days) return t('tournamentResDoneSub');
      return tpl('tournamentResSub', { n: r.tournament.day, days: r.tournament.days });
    }
    return t('resPracticeSub');
  }
  function resultTitle(r) {
    if (r.mode === 'daily') return t('resDaily');
    if (r.mode === 'blitz') return t('resBlitz');
    if (r.mode === 'archive') return tpl('resArchive', { day: L.dayIndex(r.date) });
    if (r.mode === 'challenge') return t('resChallenge');
    if (r.mode === 'tournament') return t('tournamentResTitle');
    return t('resPractice');
  }
  function resultEyebrow(r) {
    if (r.mode === 'daily') return tpl('heroEyebrow', { day: L.dayIndex(r.date), date: formatDateLabel(r.date) });
    if (r.mode === 'archive') return esc(formatDateLabel(r.date));
    if (r.mode === 'blitz') return t('dateLabelBlitz');
    if (r.mode === 'challenge' && r.challenge) return esc(tpl('challengeVs', { name: r.challenge.name || t('friendFallback') }));
    if (r.mode === 'tournament') return esc(t('dateLabelTournament') + ' · ' + formatDateLabel(r.date));
    return t('dateLabelPractice');
  }

  function renderGameResult(r) {
    var g = r.game;
    var gmode = r.gameMode;
    var html = topbar();
    var winners = L.gameWinners(g);
    var headline = winners.length > 1
      ? t('gameTie')
      : tpl('gameWinner', { name: (g.players[winners[0]] || {}).name || '' });
    var title = gmode === 'turn' ? t('resTurn') : (gmode === 'golden' ? t('resGolden') : t('resGrid'));
    html += '<section class="card result-hero">' +
      '<div class="eyebrow">' + esc(t('mode_' + gmode) + ' · ' + formatDateLabel(r.date)) + '</div>' +
      '<h1 class="res-title">' + esc(title) + '</h1>' +
      '<div class="game-headline">' + esc(headline) + '</div>' +
      '<div class="duel-final">';
    g.players.forEach(function (p, i) {
      html += '<div class="duel-final-player p' + i + (winners.indexOf(i) !== -1 ? ' winner' : '') + '">' +
        '<span class="dfp-name">' + esc(p.name) + '</span><b>' + p.score + '</b><small>' + esc(t('gPts')) + '</small></div>';
    });
    html += '</div><div class="result-sub">' + esc(t('resGameSub')) + '</div></section>';

    if (gmode === 'turn') {
      html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('gameWedge')) + '</div>';
      g.players.forEach(function (p) {
        var list = p.wedges && p.wedges.length
          ? p.wedges.map(function (c) { return '<span class="ans-chip you">' + esc(t('cat_' + c)) + '</span>'; }).join('')
          : '<span class="dp-muted">' + esc(t('gameNoWedges')) + '</span>';
        html += '<div class="fb-answer"><small>' + esc(p.name) + '</small><div class="answers-cloud" style="margin-top:4px">' + list + '</div></div>';
      });
      html += '</section>';
    } else if (gmode === 'golden') {
      html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('gameSectionLog')) + '</div>';
      (g.roundLog || []).forEach(function (row) {
        var wname = g.players[row.winner] ? g.players[row.winner].name : '';
        html += '<div class="tour-row"><div class="tour-info"><b>' + esc(tpl('gameSection', { n: row.section + 1 })) + '</b>' +
          '<span>' + esc(tpl(row.reason === 'cleared' ? 'gameSectionCleared' : 'gameSectionMissed', { winner: wname, amount: row.amount })) + '</span></div>' +
          '<span class="chip gold">+' + row.amount + '</span></div>';
      });
      html += '</section>';
    } else if (gmode === 'grid') {
      var item = r.gameItemId ? findItem('rarity', r.gameItemId) : null;
      var tiles = [0, 0];
      g.answers.forEach(function (a) { if (a.found && tiles[a.owner] != null) tiles[a.owner] += 1; });
      html += '<section class="card tight"><div class="q-tags"><span class="chip rar">' + icon('name') + ' ' + esc(kindLabel('rarity')) + '</span>' +
        (item ? '<span class="chip plain">' + esc(categoryLabel(item.category)) + '</span>' : '') + '</div>';
      if (item) html += '<div class="dl-title">' + esc(pick(item.prompt)) + '</div>';
      g.players.forEach(function (p, i) {
        html += '<div class="dl-stat">' + esc(tpl('gridSummary', { name: p.name, tiles: tiles[i] || 0, score: p.score })) + '</div>';
      });
      html += '<div class="eyebrow" style="margin:10px 0 6px">' + esc(t('gameAllAnswers')) + '</div><div class="grid-board">';
      g.answers.forEach(function (a) {
        if (a.found) {
          var on = g.players[a.owner] ? g.players[a.owner].name : '';
          html += '<div class="grid-tile found owner' + (a.owner || 0) + '"><b>' + esc(a[S.lang] || a.en) + '</b><span>' + esc(on) + ' · +' + L.rarityPoints(a.tier) + '</span></div>';
        } else {
          html += '<div class="grid-tile revealed"><b>' + esc(a[S.lang] || a.en) + '</b><span>' + esc(t('tier' + a.tier)) + '</span></div>';
        }
      });
      html += '</div></section>';
    }
    html += '<button class="btn accent" data-action="game-rematch">' + icon('refresh') + esc(t('gameRematch')) + '</button>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
    paintApp(html);
  }

  function renderResult() {
    var r = resultView;
    if (!r) { view = 'home'; renderHome(); return; }
    var tk = todayKey();
    var html = topbar();
    var isMilestone = r.mode === 'daily' && (r.newBest || S.streak >= 3);
    var ribbons = '';
    if (r.mode === 'daily') {
      if (r.newBest) ribbons += '<span class="reward-ribbon best">' + icon('star') + esc(t('rewardNewBest')) + '</span>';
      if (S.streak >= 3) ribbons += '<span class="reward-ribbon streak">' + icon('flame') + esc(tpl('resStreak', { n: S.streak })) + '</span>';
    }
    html += '<section class="card result-hero">' +
      '<div class="eyebrow">' + resultEyebrow(r) + '</div>' +
      '<h1 class="res-title">' + esc(resultTitle(r)) + '</h1>' +
      '<div class="score-ring' + (isMilestone ? ' milestone' : '') + '" style="--p:' + Math.round(100 * r.score / Math.max(1, r.max)) + '"><div class="score-ring-in">' +
      '<div class="result-score">' + r.score + '<small>/' + r.max + '</small></div></div></div>' +
      '<div class="result-rank">' + esc(rankFor(r.score, r.max)) + '</div>' +
      (ribbons ? '<div class="reward-ribbons">' + ribbons + '</div>' : '') +
      '<div class="result-marks">' + r.marks.join('') + '</div>' +
      '<div class="result-sub">' + esc(resultSubtitle(r)) + '</div>' +
      '</section>';

    if (r.challenge) {
      var c = r.challenge;
      var cname = c.name || t('friendFallback');
      var verdict = c.result === 'win' ? tpl(c.diff === 1 ? 'winByOne' : 'winBy', { d: c.diff }) : (c.result === 'lose' ? tpl(c.diff === 1 ? 'loseByOne' : 'loseBy', { d: c.diff }) : t('tie'));
      html += '<div class="banner"><div class="banner-main">' + icon('users') + '<div><b>' + esc(tpl('challengeVs', { name: cname })) + '</b><br>' +
        esc(tpl('challengeLine', { name: cname, score: c.score, you: c.you })) + ' — ' + esc(verdict) + '</div></div></div>';
    }

    if (r.mode === 'daily' && S.today && S.today.date === tk && S.today.repair) {
      html += '<div class="streak-row"><span class="streak-row-main">' + icon('shield') + '<span>' + esc(tpl('repairText', { n: S.today.repair.oldStreak })) + '</span></span>' +
        '<button class="btn small" data-action="repair">' + esc(t('repairBtn')) + '</button></div>';
    }

    html += '<button class="btn accent" data-action="dive-log">' + icon('dive') + esc(t('diveLogBtn')) + '</button>';

    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('resBreakdown')) + '</div><div class="breakdown">';
    r.items.forEach(function (it) {
      var item = findItem(it.kind, it.id);
      var bdScoreCls = it.pts >= 4 ? 'good' : (it.pts > 0 ? 'partial' : 'bad');
      html += '<div class="bd-row ' + bdScoreCls + '"><div class="bd-kind ' + it.kind + '">' + kindIcon(it.kind) + '</div>' +
        '<div class="bd-label">' + esc(itemTitle(it.kind, item)) + sourceLinkHtml(item, 'bd-source') + '</div>' +
        '<div class="bd-pts">' + it.pts + '/5</div></div>';
    });
    html += '</div></section>';

    // optional layout mock (feature flag ?ads=...; never shown by default)
    if (ADS_MOCK === '1' || ADS_MOCK === 'native') {
      html += '<aside class="ad-slot ad-slot-native" role="complementary" aria-label="' + esc(t('adSlotAria')) + '">' +
        '<span class="ad-slot-tag">' + esc(t('adSlotTag')) + '</span>' +
        '<div class="ad-slot-body"><span class="ad-slot-ico">' + icon('bulb') + '</span><div><b>' + esc(t('adSlotNativeTitle')) + '</b>' +
        '<span>' + esc(t('adSlotNativeMeta')) + '</span></div></div></aside>';
    }

    // fun vote
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(r.fun == null ? t('funQ') : t('funThanks')) + '</div>';
    if (r.fun == null) {
      html += '<div class="btn-row"><button class="btn secondary" data-action="fun" data-v="1">' + icon('thumbUp') + esc(t('funYes')) + '</button>' +
        '<button class="btn secondary" data-action="fun" data-v="0">' + icon('thumbDown') + esc(t('funNo')) + '</button></div>';
    } else {
      html += '<div class="result-sub fun-voted">' + icon(r.fun ? 'thumbUp' : 'thumbDown') + '<span>' + (r.fun ? esc(t('funYes')) : esc(t('funNo'))) + '</span></div>';
    }
    html += '</section>';

    if (ADS_MOCK === '1' || ADS_MOCK === 'banner') {
      html += '<aside class="ad-slot ad-slot-banner" role="complementary" aria-label="' + esc(t('adSlotAria')) + '">' +
        '<span class="ad-slot-tag">' + esc(t('adSlotTag')) + '</span>' +
        '<div class="ad-slot-banner-box"><b>' + esc(t('adSlotBannerTitle')) + '</b><span>' + esc(t('adSlotBannerMeta')) + '</span></div></aside>';
    }

    html += '<button class="btn" data-action="share">' + icon('share') + esc(t('share')) + '</button>' +
      '<div class="btn-row"><button class="btn secondary" data-action="challenge">' + icon('users') + esc(t('challengeBtn')) + '</button>' +
      '<button class="btn secondary" data-action="start-practice">' + icon('refresh') + esc(t('playAgain')) + '</button></div>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';

    html += '<section class="card tight">' +
      '<div class="eyebrow" style="margin-bottom:8px">' + esc(t('storeTitle')) + '</div>' +
      '<div class="breakdown" style="gap:8px">' +
      '<div class="offer"><div><b>' + esc(t('offerRemove')) + '</b><span>' + esc(t('offerRemoveD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="remove">' + esc(t('priceRemove')) + '</button></div>' +
      '<div class="offer"><div><b>' + esc(t('offerClub')) + '</b><span>' + esc(t('offerClubD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="club">' + esc(t('priceClub')) + '</button></div>' +
      '<div class="offer"><div><b>' + esc(t('offerFair')) + '</b><span>' + esc(t('offerFairD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="fair">' + esc(t('priceFair')) + '</button></div>' +
      '</div>' +
      '<div class="fineprint" style="text-align:left;padding:10px 0 0">' + esc(tpl('adsToday', { n: (S.adsToday ? S.adsToday.n : 0) })) + '</div>' +
      '</section>';
    html += '<div class="fineprint">' + esc(t('fairNote')) + '</div>';
    paintApp(html);
  }

  /* ---------------- dive log ---------------- */
  function renderDiveLog() {
    var dv = diveView;
    if (!dv) { view = 'result'; renderResult(); return; }
    var mix = dv.answers.map(function (a) { return { kind: a.kind, item: findItem(a.kind, a.id) }; });
    var seed = dv.date + ':' + dv.preset + ':' + (dv.category || 'all') + ':' + (dv.blitz ? 'b' : 'n');
    /* Live aggregate snapshots can be passed in once enough real players exist;
       until then resolveCrowd() returns the deterministic simulated crowd. */
    var crowd = L.resolveCrowd(mix, seed);
    var live = crowd.source === 'live';
    var sim = { perIndex: crowd.prompts, players: crowd.players };
    var playersLabel = L.formatNumber(crowd.players, S.lang);
    var pct = L.percentileFromCounts(dv.score, crowd.scoreCounts);
    var hist = L.histogramFromCounts(crowd.scoreCounts, dv.max, 5);
    var maxCount = Math.max.apply(null, hist.map(function (b) { return b.count; })) || 1;
    var kMc = live ? 'crowdMcLive' : 'crowdMc';
    var kMag = live ? 'crowdMagLive' : 'crowdMag';
    var kRar = live ? 'crowdRarLive' : 'crowdRar';
    var kTop = live ? 'crowdTopLive' : 'crowdTop';

    var html = topbar();
    html += '<section class="card hero result-hero"><div class="eyebrow">' + esc(t('diveTitle')) + ' · ' + esc(resultEyebrow(dv)) + '</div>' +
      '<div class="score-ring dive" style="--p:' + pct + '"><div class="score-ring-in"><div class="result-score">' + pct + '<small>%</small></div></div></div>' +
      '<div class="result-sub dive-outscored">' + esc(tpl(live ? 'outscoredLive' : 'outscored', { p: pct, n: playersLabel })) + '</div>' +
      '<div class="result-sub" style="margin-top:8px">' + dv.score + '/' + dv.max + ' · ' + esc(rankFor(dv.score, dv.max)) + '</div>' +
      '</section>';
    // histogram
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('crowdHist')) + '</div><div class="hist">';
    hist.forEach(function (b) {
      var h = Math.max(4, Math.round(b.count / maxCount * 100));
      var active = dv.score >= b.lo && dv.score <= b.hi;
      html += '<div class="hist-col' + (active ? ' active' : '') + '"><div class="hist-n">' + b.count + '</div>' +
        '<div class="hist-bar" style="height:' + h + '%"></div><div class="hist-lbl">' + (b.lo === b.hi ? b.lo : b.lo + '–' + b.hi) + '</div></div>';
    });
    html += '</div><div class="fineprint" style="padding:6px 0 0">' + esc(tpl(live ? 'diveSubLive' : 'diveSub', { n: playersLabel })) + '</div></section>';

    // per-prompt
    dv.answers.forEach(function (a, i) {
      var item = findItem(a.kind, a.id);
      var kc = kindCls(a.kind);
      var kIcon = kindIcon(a.kind);
      var stat = sim.perIndex[i];
      html += '<section class="card tight dl-card"><div class="q-tags"><span class="chip ' + kc + '">' + kIcon + ' ' + esc(kindLabel(a.kind)) + '</span>' +
        '<span class="bd-pts" style="margin-left:auto">+' + a.pts + '/5</span></div>' +
        '<div class="dl-title">' + esc(itemTitle(a.kind, item)) + '</div>';
      if (a.kind === 'mc') {
        html += '<div class="dl-stat">' + esc(tpl(kMc, { p: stat.correctPct })) + '</div>' +
          '<div class="dl-you">' + esc(t('fbYourAnswer')) + ': ' + esc(a.timeout || a.chosen < 0 ? t('fbNoAnswer') : pick(item.options[a.chosen])) +
          (a.pts ? ' <span class="dl-mark good">' + icon('check') + '</span>' : ' <span class="dl-mark bad">' + icon('x') + ' ' + esc(pick(item.options[item.correct])) + '</span>') + '</div>';
      } else if (a.kind === 'multi') {
        var yourSet = (a.selected || []).slice().sort(function (x, y) { return x - y; }).map(function (x) { return pick(item.options[x]); }).join(' · ');
        html += '<div class="dl-stat">' + esc(tpl(kMc, { p: stat.correctPct })) + '</div>' +
          '<div class="dl-you">' + esc(t('fbYourAnswer')) + ': ' + esc(yourSet || t('fbNoAnswer')) +
          (a.pts ? ' <span class="dl-mark good">' + icon('check') + '</span>' : ' <span class="dl-mark bad">' + icon('x') + ' ' + esc(correctLetters(item) + ' · ' + item.correct.slice().sort(function (x, y) { return x - y; }).map(function (x) { return pick(item.options[x]); }).join(' / ')) + '</span>') + '</div>';
      } else if (a.kind === 'mag' || a.kind === 'numeric' || a.kind === 'sizing') {
        html += '<div class="dl-stat">' + esc(tpl(kMag, { p: stat.within2xPct })) + '</div>' +
          '<div class="dl-you">' + esc(t('fbActual')) + ': ' + esc(L.formatNumber(item.answer, S.lang) + ' ' + pick(item.unit)) +
          (a.guess != null ? ' · ' + esc(t(a.kind === 'mag' ? 'fbYourGuess' : a.kind === 'sizing' ? 'fbSizingValue' : 'fbYourAnswer').toLowerCase()) + ': ' +
            esc(a.kind === 'sizing' ? L.formatNumber(a.guess, S.lang) + ' ' + pick(item.unit) : magGuessDisplay(a, item, true)) : '') + '</div>';
      } else {
        var answerShares = Array.isArray(stat.answerShares) ? stat.answerShares : null;
        var shares = (item.answers || []).map(function (ans, idx) {
          var share = answerShares ? (answerShares[idx] || 0) : L.rarityShareFor(item, ans);
          return { answer: ans, share: share };
        }).filter(function (s) { return s.share > 0; });
        shares.sort(function (x, y) { return y.share - x.share || x.answer.en.localeCompare(y.answer.en); });
        var top = shares.slice(0, 6);
        var matchedIdx = -1;
        if (a.matched) {
          for (var mi = 0; mi < (item.answers || []).length; mi++) {
            if (L.sameRarityAnswer(item.answers[mi], a.matched)) { matchedIdx = mi; break; }
          }
        }
        var myShare = matchedIdx >= 0
          ? (answerShares ? (answerShares[matchedIdx] || 0) : L.rarityShareFor(item, a.matched))
          : (a.matched ? L.rarityShareFor(item, a.matched) : 0);
        if (a.matched) {
          html += '<div class="dl-stat">' + esc(tpl(kRar, { p: L.formatShare(myShare, S.lang) })) + '</div>';
        } else {
          html += '<div class="dl-stat">' + esc(t('fbYourAnswer')) + ': ' + esc(a.text || t('fbNoAnswer')) + ' (+0)</div>';
        }
        // put the player's answer in the visible top list if it isn't there yet
        if (a.matched && !top.some(function (s) { return L.sameRarityAnswer(a.matched, s.answer); })) {
          top = top.slice(0, 5).concat([{ answer: a.matched, share: myShare }]);
        }
        var maxShare = top.length ? Math.max(1, top[0].share) : 1;
        html += '<div class="eyebrow" style="margin:8px 0 4px">' + esc(t(kTop)) + '</div><div class="shares">';
        top.forEach(function (s) {
          var isYou = L.sameRarityAnswer(a.matched, s.answer);
          var w = Math.max(4, Math.round(s.share / maxShare * 100));
          html += '<div class="share-row' + (isYou ? ' you' : '') + '"><div class="share-name">' + esc(pick(s.answer)) +
            (isYou ? ' <small>(' + esc(t('crowdYou')) + ')</small>' : '') + '</div>' +
            '<div class="share-bar"><i style="width:' + w + '%"></i></div><div class="share-pct">' + L.formatShare(s.share, S.lang) + '</div></div>';
        });
        html += '</div>';
      }
      html += '</section>';
    });
    html += '<button class="btn secondary" data-action="back-result">' + esc(t('backToResult')) + '</button>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
    paintApp(html);
  }

  /* ---------------- stats / experiment data ---------------- */
  function renderStats() {
    var m = S.metrics;
    var html = topbar();
    html += '<section class="card"><div class="eyebrow" style="margin-bottom:6px">' + esc(t('statsTitle')) + '</div>' +
      '<div class="stat-grid">' +
      '<div class="stat"><span class="sic">' + icon('play') + '</span><div class="num">' + m.runs + '</div><div class="lbl">' + esc(t('statRuns')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('calendar') + '</span><div class="num">' + m.dailies + '</div><div class="lbl">' + esc(t('statDailies')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('share') + '</span><div class="num">' + m.shares + '</div><div class="lbl">' + esc(t('statShares')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('users') + '</span><div class="num">' + m.challengesCreated + '</div><div class="lbl">' + esc(t('statChallenges')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('trophy') + '</span><div class="num">' + m.challengesWon + '/' + (m.challengesWon + m.challengesLost) + '</div><div class="lbl">' + esc(t('statWins')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('bulb') + '</span><div class="num">' + m.hints + '</div><div class="lbl">' + esc(t('statHints')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('dive') + '</span><div class="num">' + m.diveLogs + '</div><div class="lbl">' + esc(t('statDive')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('edit') + '</span><div class="num">' + m.suggestions + '</div><div class="lbl">' + esc(t('statSuggestions')) + '</div></div>' +
      '</div></section>';

    // by mix (daily results) — any built-in/custom preset or category can show up
    var by = {};
    S.history.forEach(function (h) {
      if (h.mode !== 'daily') return;
      if (!by[h.mix]) by[h.mix] = [];
      by[h.mix].push(h);
    });
    var mixKeys = Object.keys(by);
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('statsByMix')) + '</div>';
    if (!mixKeys.length) html += '<div class="empty-state">' + esc(t('statsNoData')) + '</div>';
    else {
      html += '<div class="trow thead mixrow"><span>' + esc(t('colMix')) + '</span><span>' + esc(t('colRuns')) + '</span><span>' + esc(t('colAvg')) + '</span><span>' + esc(t('colFun')) + '</span></div>';
      mixKeys.forEach(function (mx) {
        var arr = by[mx];
        var avg = arr.length ? Math.round(arr.reduce(function (s, h) { return s + h.score; }, 0) / arr.length * 10) / 10 : null;
        var fv = arr.filter(function (h) { return h.fun != null; });
        var funPct = fv.length ? Math.round(100 * fv.filter(function (h) { return h.fun; }).length / fv.length) + '% (' + fv.length + ')' : '—';
        html += '<div class="trow mixrow"><span>' + esc(mixName(mx)) + '</span><span>' + arr.length + '</span><span>' + (avg == null ? '—' : avg + '/' + L.DAILY_MAX_POINTS) + '</span><span>' + esc(funPct) + '</span></div>';
      });
    }
    html += '</section>';

    // history
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('statsHistory')) + '</div>';
    var recent = S.history.slice(-12).reverse();
    if (!recent.length) html += '<div class="empty-state">' + esc(t('statsNoData')) + '</div>';
    else {
      html += '<div class="trow thead runrow"><span>' + esc(t('colDate')) + '</span><span>' + esc(t('colMode')) + '</span><span>' + esc(t('colScore')) + '</span><span>' + esc(t('colHints')) + '</span></div>';
      recent.forEach(function (h) {
        html += '<div class="trow runrow"><span>' + esc(h.date.slice(5)) + '</span><span>' + esc(t('mode_' + h.mode)) + ' · ' + esc(mixName(h.mix)) + '</span><span>' + h.score + '/' + h.max + '</span><span class="fun-mark">' +
          (h.fun == null ? '—' : icon(h.fun ? 'thumbUp' : 'thumbDown')) + '</span></div>';
      });
    }
    html += '</section>';

    html += '<button class="btn" data-action="export">' + esc(t('exportData')) + '</button>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
    paintApp(html);
  }

  /* ---------------- modals ---------------- */
  function notifyUiState() {
    try { document.dispatchEvent(new Event('saber:ui')); } catch (e) {}
  }
  function closeModal() {
    if (adTimer) { clearInterval(adTimer); adTimer = null; }
    chModal = null;
    authErrorRaw = '';
    document.getElementById('modal-root').innerHTML = '';
    notifyUiState();
  }
  function openModal(inner) {
    document.getElementById('modal-root').innerHTML = '<div class="modal-backdrop" data-action="modal-close"><div class="modal" data-stop="1"><div class="sheet-handle"></div>' + inner + '</div></div>';
    notifyUiState();
  }
  function openStore() {
    var n = S.adsToday ? S.adsToday.n : 0;
    openModal('<h2>' + esc(t('storeTitle')) + '</h2><p>' + esc(t('storeBody')) + '</p>' +
      '<div class="offer"><div><b>' + esc(t('offerRemove')) + '</b><span>' + esc(t('offerRemoveD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="remove">' + esc(t('priceRemove')) + '</button></div>' +
      '<div class="offer"><div><b>' + esc(t('offerClub')) + '</b><span>' + esc(t('offerClubD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="club">' + esc(t('priceClub')) + '</button></div>' +
      '<div class="offer"><div><b>' + esc(t('offerFair')) + '</b><span>' + esc(t('offerFairD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="fair">' + esc(t('priceFair')) + '</button></div>' +
      '<p class="fineprint" style="text-align:left">' + esc(tpl('adsToday', { n: n })) + '</p>' +
      '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function openBuy(offer) {
    var title = offer === 'club' ? t('offerClub') : (offer === 'fair' ? t('offerFair') : t('offerRemove'));
    var price = offer === 'club' ? t('priceClub') : (offer === 'fair' ? t('priceFair') : t('priceRemove'));
    openModal('<h2>' + esc(t('demoBuyTitle')) + '</h2><p><b>' + esc(title) + '</b> — ' + esc(price) + '</p><p>' + esc(t('demoBuyBody')) + '</p>' +
      '<button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function openQuit() {
    openModal('<h2>' + esc(t('quitTitle')) + '</h2><p>' + esc(t('quitBody')) + '</p>' +
      '<div class="btn-row"><button class="btn secondary" data-action="modal-close">' + esc(t('quitStay')) + '</button>' +
      '<button class="btn" data-action="quit-confirm">' + esc(t('quitLeave')) + '</button></div>');
  }

  /* ---------------- opt-in game mode setup ---------------- */
  var modeDraft = null;
  function openModeSetup(mode) {
    if (mode !== 'turn' && mode !== 'golden' && mode !== 'grid') return;
    var sample = L.presetPreview(D, presetObjFor(S.mix), S.category);
    if (L.modesForMix(sample.mix).indexOf(mode) === -1) { toast(t('gameNeedGrid')); return; }
    var gridItem = null, gridN = 0;
    if (mode === 'grid') {
      for (var i = 0; i < sample.mix.length; i++) if (sample.mix[i].kind === 'rarity') { gridItem = sample.mix[i].item; break; }
      if (!gridItem) { toast(t('gameNeedGrid')); return; }
      gridN = gridItem.answers.length;
    }
    modeDraft = { mode: mode };
    openModal('<h2>' + esc(tpl('modeSetupTitle', { mode: t('mode_' + mode + '_name') })) + '</h2>' +
      '<p>' + esc(t('mode_' + mode + '_desc')) + '</p>' +
      (mode === 'grid' ? '<p class="fineprint" style="text-align:left">' + esc(tpl('modeGridUses', { n: gridN })) + '</p>' : '') +
      '<label class="modal-label" for="game-p1">' + esc(t('modeP1')) + '</label>' +
      '<input id="game-p1" class="modal-input" type="text" maxlength="24" autocomplete="off" value="' + esc(t('modeP1')) + '">' +
      '<label class="modal-label" for="game-p2">' + esc(t('modeP2')) + '</label>' +
      '<input id="game-p2" class="modal-input" type="text" maxlength="24" autocomplete="off" value="' + esc(t('modeP2')) + '">' +
      '<button class="btn accent" data-action="game-start">' + icon('play') + esc(t('modeStart')) + '</button>' +
      '<button class="btn secondary" data-action="modal-close">' + esc(t('cancel')) + '</button>');
  }
  function startModeFromModal() {
    if (!modeDraft) return;
    var p1 = document.getElementById('game-p1');
    var p2 = document.getElementById('game-p2');
    var n1 = p1 && p1.value.trim() ? p1.value.trim() : t('modeP1');
    var n2 = p2 && p2.value.trim() ? p2.value.trim() : t('modeP2');
    var mode = modeDraft.mode;
    modeDraft = null;
    closeModal();
    startGameRun(mode, [n1, n2]);
  }

  /* ---------------- custom presets & tournaments ---------------- */
  function openCustomPresetModal() {
    var defaults = { mc: 4, multi: 0, numeric: 0, mag: 2, sizing: 0, rarity: 2 };
    var typeRows = '';
    L.MIX_KINDS.forEach(function (k) {
      typeRows += '<label class="cp-type-row"><span>' + kindIcon(k) + ' ' + esc(kindLabel(k)) + '</span>' +
        '<input type="number" class="cp-count" data-cp-count="' + k + '" min="0" max="8" step="1" value="' + defaults[k] + '" aria-label="' + esc(kindLabel(k)) + '"></label>';
    });
    openModal('<h2>' + esc(t('customModalTitle')) + '</h2>' +
      '<p>' + esc(t('customTypesNote')) + '</p>' +
      '<form id="cp-form" autocomplete="off" novalidate>' +
      '<label class="modal-label" for="cp-name">' + esc(t('customName')) + '</label>' +
      '<input id="cp-name" class="modal-input" type="text" maxlength="48" placeholder="' + esc(t('customNamePh')) + '" value="">' +
      '<div class="modal-label">' + esc(t('customTypes')) + '</div>' + typeRows +
      '<div class="cp-total" id="cp-total">' + esc(tpl('customTotal', { n: 8 })) + '</div>' +
      '<div class="form-error" id="cp-error" role="alert"></div>' +
      '<button class="btn accent" type="submit">' + esc(t('customSave')) + '</button>' +
      '<button class="btn secondary" type="button" data-action="modal-close">' + esc(t('cancel')) + '</button></form>');
  }
  function cpUpdateTotal() {
    var total = 0;
    var els = document.querySelectorAll('[data-cp-count]');
    for (var i = 0; i < els.length; i++) total += Number(els[i].value) || 0;
    var el = document.getElementById('cp-total');
    if (el) el.textContent = tpl('customTotal', { n: total });
    if (el) el.classList.toggle('bad', total !== 8);
  }
  function submitCustomPresetForm() {
    var nameEl = document.getElementById('cp-name');
    var name = nameEl ? nameEl.value.trim() : '';
    var counts = {};
    L.MIX_KINDS.forEach(function (k) {
      var el = document.querySelector('[data-cp-count="' + k + '"]');
      counts[k] = el ? Number(el.value) : 0;
    });
    /* Custom presets are pure question-type recipes; category stays separate. */
    var v = L.validateCustomPreset({ name: { en: name, es: name }, categories: ['*'], counts: counts });
    var errEl = document.getElementById('cp-error');
    if (!v.ok) { if (errEl) errEl.textContent = t('customErr'); return; }
    var baseId = v.preset.id;
    var id = baseId, n = 2;
    while (S.customPresets.some(function (p) { return p.id === id; })) { id = baseId + '-' + n; n += 1; }
    v.preset.id = id;
    S.customPresets.push(v.preset);
    S.mix = id;
    saveState();
    closeModal();
    render();
    toast(t('customSaved'));
  }
  function openTournamentModal() {
    openModal('<h2>' + esc(t('tournamentModalTitle')) + '</h2>' +
      '<p>' + esc(tpl('tournamentPresetNote', { preset: mixName(S.mix), category: effectiveCategoryLabel(S.mix, S.category) })) + '</p>' +
      '<form id="tour-form" autocomplete="off" novalidate>' +
      '<label class="modal-label" for="tour-name">' + esc(t('tournamentName')) + '</label>' +
      '<input id="tour-name" class="modal-input" type="text" maxlength="48" placeholder="' + esc(t('tournamentNamePh')) + '" value="' + esc(mixName(S.mix)) + '">' +
      '<label class="modal-label" for="tour-days">' + esc(t('tournamentDays')) + '</label>' +
      '<input id="tour-days" class="modal-input" type="number" inputmode="numeric" min="1" max="14" step="1" value="1">' +
      '<div class="form-error" id="tour-error" role="alert"></div>' +
      '<button class="btn accent" type="submit">' + esc(t('tournamentSave')) + '</button>' +
      '<button class="btn secondary" type="button" data-action="modal-close">' + esc(t('cancel')) + '</button></form>');
  }
  function submitTournamentForm() {
    var nameEl = document.getElementById('tour-name');
    var daysEl = document.getElementById('tour-days');
    var name = nameEl ? nameEl.value.trim() : '';
    var days = parseInt(daysEl ? daysEl.value : '1', 10);
    var v = L.validateTournament({ name: { en: name, es: name }, presetId: S.mix, category: S.category, days: days, startDate: todayKey() }, S.customPresets);
    var errEl = document.getElementById('tour-error');
    if (!v.ok) { if (errEl) errEl.textContent = t('tournamentErr'); return; }
    var baseId = v.tournament.id;
    var id = baseId, n = 2;
    while (S.tournaments.some(function (x) { return x.id === id; })) { id = baseId + '-' + n; n += 1; }
    S.tournaments.push({
      id: id, name: v.tournament.name, presetId: S.mix, category: S.category, days: days,
      startDate: todayKey(), doneDays: [], createdAt: new Date().toISOString()
    });
    saveState();
    closeModal();
    render();
    toast(t('tournamentCreated'));
  }
  function onPlayTournament(id) {
    var tor = null;
    for (var i = 0; i < S.tournaments.length; i++) if (S.tournaments[i].id === id) { tor = S.tournaments[i]; break; }
    if (!tor) return;
    var nextDay = tournamentNextDay(tor);
    if (nextDay >= tor.days) return;
    var presetObj = L.PRESETS[tor.presetId] || customPresetById(tor.presetId);
    if (!presetObj) { toast(t('gameNeedMix')); return; }
    var startDate = tor.startDate || todayKey();
    var date = L.tournamentDayDate(startDate, nextDay);
    startRun({ isDaily: false, preset: tor.presetId, presetObj: presetObj, category: tor.category || 'all', date: date,
      mode: 'tournament', tournament: { id: tor.id, day: nextDay + 1, days: tor.days, name: tor.name } });
  }
  function authErrorText() {
    var raw = String(authErrorRaw || '').toLowerCase();
    if (!raw) return t('authErrGeneric');
    if (raw.indexOf('start_failed') !== -1) return t('authErrStart');
    if (raw.indexOf('access_denied') !== -1 || raw.indexOf('cancel') !== -1 || raw.indexOf('denied') !== -1) return t('authErrDenied');
    if (raw.indexOf('network') !== -1 || raw.indexOf('fetch') !== -1) return t('authErrNetwork');
    return t('authErrGeneric');
  }
  function openAccountModal() {
    var configured = !!(AUTH && authReady && AUTH.isConfigured());
    if (!configured) {
      openModal('<h2>' + esc(t('signInTitle')) + '</h2>' +
        '<p>' + esc(t('authUnavailableBody')) + '</p>' +
        '<div class="auth-local-note">' + icon('check') + '<span>' + esc(t('accountLocalNote')) + '</span></div>' +
        authLegalNoteHtml(true) +
        '<button class="btn accent auth-google" type="button" disabled aria-disabled="true"><span class="google-g" aria-hidden="true">G</span><span>' +
        esc(t('continueGoogle')) + '</span></button>' +
        '<div class="auth-unavailable-note" role="status">' + esc(t('authUnavailableBadge')) + '</div>' +
        '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
      return;
    }
    var signed = isSignedInClient();
    if (signed) {
      var user = null;
      try { user = AUTH.getUser(); } catch (e) {}
      var name = authDisplayName(user) || t('accountSignedIn');
      var email = user && user.email ? String(user.email) : '';
      var initial = name.trim().charAt(0).toUpperCase() || 'S';
      openModal('<h2>' + esc(t('accountTitle')) + '</h2>' +
        '<div class="auth-profile" role="group" aria-label="' + esc(tpl('signedInAs', { name: name })) + '">' +
        '<span class="auth-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
        '<div class="auth-profile-text"><b>' + esc(name) + '</b>' +
        (email ? '<span>' + esc(email) + '</span>' : '') +
        '</div></div>' +
        '<div class="auth-local-note">' + icon('check') + '<span>' + esc(t('accountLocalNote')) + '</span></div>' +
        authLegalNoteHtml(false) +
        '<button class="btn accent" data-action="sign-out">' + esc(t('signOut')) + '</button>' +
        '<button class="btn secondary" data-action="account-delete">' + esc(t('deleteAccount')) + '</button>' +
        '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
      return;
    }
    openModal('<h2>' + esc(t('signInTitle')) + '</h2>' +
      '<p>' + esc(t('accountSignedOutBody')) + '</p>' +
      '<div class="auth-local-note">' + icon('check') + '<span>' + esc(t('accountLocalNote')) + '</span></div>' +
      (authErrorRaw ? '<div class="auth-error" role="alert">' + esc(authErrorText()) + '</div>' : '') +
      authLegalNoteHtml(true) +
      '<button class="btn accent auth-google" data-action="login-google"><span class="google-g" aria-hidden="true">G</span><span data-auth-label>' + esc(t('continueGoogle')) + '</span></button>' +
      '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function baseUrl() {
    var o = location.origin;
    if (!o || o === 'null') return location.href.split('?')[0].split('#')[0];
    return o + location.pathname;
  }
  function challengeLink(name) {
    var r = chModal;
    var linkPreset = L.PRESETS[r.preset] ? r.preset : 'classic';
    var url = baseUrl() + '?ch=' + r.score + '&chdate=' + r.date + '&chmix=' + linkPreset;
    var ids = (r.items || []).map(function (it) {
      if (!it || !it.id) return '';
      return it.variant > 0 ? (it.id + '@v' + it.variant) : it.id;
    }).filter(Boolean);
    if (ids.length === 8) url += '&chitems=' + encodeURIComponent(ids.join(','));
    if (name) url += '&chn=' + encodeURIComponent(name);
    return url;
  }
  function openChallengeModal() {
    var r = resultView;
    if (!r) return;
    chModal = { score: r.score, date: r.date, preset: r.preset, name: '', items: r.items || [] };
    openModal('<h2>' + esc(t('challengeTitle')) + '</h2><p>' + esc(t('challengeBody')) + '</p>' +
      '<input id="ch-name" class="modal-input" type="text" maxlength="24" autocomplete="off" placeholder="' + esc(t('challengeNamePh')) + '" value="">' +
      '<div class="fb-explain" id="ch-link" style="word-break:break-all;font-size:12.5px">' + esc(challengeLink('')) + '</div>' +
      '<button class="btn" data-action="copy-challenge">' + esc(t('copyLink')) + '</button>' +
      '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
    var inp = document.getElementById('ch-name');
    if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) {} }
  }

  function showAdModal(onDone, whyKey) {
    var left = 3;
    whyKey = whyKey || 'adWhyHint';
    var root = document.getElementById('modal-root');
    // Draw the sheet once; the countdown only updates the number/label in place
    // (replacing the modal each tick replayed its entrance animation = flicker).
    var doneLabel = whyKey === 'adWhyRepair' ? t('getRepair') : t('getHint');
    root.innerHTML = '<div class="modal-backdrop"><div class="modal center">' +
      '<h2>' + esc(t('adTitle')) + '</h2>' +
      '<div class="ad-box"><div class="ad-label">' + esc(t('adLabel')) + '</div>' +
      '<div class="ad-count" data-ad-count>' + left + '</div>' +
      '<div class="ad-note">' + esc(t('adNote')) + '</div></div>' +
      '<p>' + esc(t(whyKey)) + '</p>' +
      '<button class="btn" data-ad-ok disabled>' + esc(tpl('adWait', { s: left })) + '</button>' +
      '<button class="text-link" data-ad-cancel>' + esc(t('cancel')) + '</button></div></div>';
    var countEl = root.querySelector('[data-ad-count]');
    var okBtn = root.querySelector('[data-ad-ok]');
    adTimer = setInterval(function () {
      left -= 1;
      if (countEl) countEl.textContent = left > 0 ? String(left) : '✓';
      if (okBtn) {
        if (left > 0) { okBtn.disabled = true; okBtn.textContent = tpl('adWait', { s: left }); }
        else { okBtn.disabled = false; okBtn.textContent = doneLabel; }
      }
      if (left <= 0) { clearInterval(adTimer); adTimer = null; }
    }, 1000);
    function handler(ev) {
      var ok = ev.target.closest('[data-ad-ok]');
      var cancel = ev.target.closest('[data-ad-cancel]');
      if (cancel || (ok && left <= 0)) {
        ev.preventDefault(); ev.stopPropagation();
        document.removeEventListener('click', handler, true);
        if (adTimer) { clearInterval(adTimer); adTimer = null; }
        root.innerHTML = '';
        if (ok && left <= 0) onDone();
      }
    }
    document.addEventListener('click', handler, true);
  }

  function onHint() {
    if (!run || run.answers[run.idx] || run.hintShown) return;
    var cur = run.mix[run.idx], kind = cur.kind, item = cur.item;
    showAdModal(function () {
      run.hintShown = true;
      S.adsToday.n += 1; S.metrics.hints += 1; saveState();
      if (kind === 'mc') {
        var hidden = [];
        for (var k = 0; k < item.options.length && hidden.length < 2; k++) if (k !== item.correct) hidden.push(k);
        run.hintHidden = hidden;
      }
      render();
    }, 'adWhyHint');
  }

  /* ---------------- share / challenge / fun / repair ---------------- */
  function onShare() {
    var r = resultView;
    if (!r) return;
    var label = r.mode === 'daily' ? ('#' + L.dayIndex(r.date) + ' · ' + formatDateLabel(r.date)) : t('mode_' + r.mode);
    var text = L.shareText({ date: r.date, dateLabel: label, score: r.score, max: r.max, marks: r.marks, streak: r.mode === 'daily' ? S.streak : 0, lang: S.lang });
    var shareUrl = baseUrl();
    if (shareUrl && shareUrl.indexOf('http') === 0) text += '\n' + shareUrl;
    S.metrics.shares += 1; saveState();
    copyText(text, t('copied'), function () {
      openModal('<h2>' + esc(t('share')) + '</h2><div class="fb-explain" style="white-space:pre-wrap">' + esc(text) +
        '</div><button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
    });
  }
  function onFun(v) {
    var r = resultView;
    if (!r || r.fun != null) return;
    r.fun = !!v;
    if (v) S.metrics.funUp += 1; else S.metrics.funDown += 1;
    var stamp = new Date().toISOString();
    if (S.today && S.today.date === r.date) { S.today.fun = r.fun; if (S.dailyResults && S.dailyResults[r.date]) S.dailyResults[r.date].fun = r.fun, S.dailyResults[r.date].clientUpdatedAt = stamp; }
    if (S.dailyResults && S.dailyResults[r.date]) { S.dailyResults[r.date].fun = r.fun; S.dailyResults[r.date].clientUpdatedAt = stamp; }
    for (var i = S.history.length - 1; i >= 0; i--) {
      var h = S.history[i];
      if (h.date === r.date && h.mode === r.mode && h.score === r.score && h.fun == null) { h.fun = r.fun; h.clientUpdatedAt = stamp; break; }
    }
    saveState();
    toast(t('funThanks'));
    render();
  }
  function onRepair() {
    if (!(S.today && S.today.repair)) return;
    showAdModal(function () {
      S.streak = S.today.repair.oldStreak + 1;
      S.today.repair = null;
      if (S.dailyResults && S.dailyResults[S.today.date]) {
        S.dailyResults[S.today.date].repair = null;
        S.dailyResults[S.today.date].clientUpdatedAt = new Date().toISOString();
      }
      S.adsToday.n += 1; S.metrics.repairs = (S.metrics.repairs || 0) + 1;
      saveState();
      toast(t('repaired'));
      render();
    }, 'adWhyRepair');
  }
  function onAcceptChallenge() {
    if (!CH) return;
    var ch = CH; CH = null;
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    startRun({ isDaily: false, preset: ch.mix, category: 'all', date: ch.date, mode: 'challenge', challenge: ch, customMix: ch.mixItems || null });
  }
  /* Best-effort remote copy of a suggestion (POST /api/suggestions). Local
     storage stays the source of truth when offline; the same-origin session
     cookie is sent automatically by the browser. */
  function sendSuggestionRemote(promptId, text) {
    try {
      var payload = JSON.stringify({ promptId: promptId, text: text, lang: S.lang, date: todayKey() });
      var p = fetch('/api/suggestions', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: payload
      });
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }
  function onSuggest(promptId) {
    if (!run) return;
    var a = run.answers[run.idx];
    if (!a || !a.text) return;
    if (!run._suggestSent) run._suggestSent = {};
    if (!run._suggestSent[run.idx]) {
      run._suggestSent[run.idx] = true;
      var arr = loadSuggestions();
      arr.push({ promptId: promptId, text: a.text, date: todayKey() });
      saveSuggestions(arr);
      S.metrics.suggestions += 1; saveState();
      sendSuggestionRemote(promptId, a.text);
    }
    openModal('<h2>' + esc(t('suggestBtn')) + '</h2><p>' + esc(t('suggestThanks')) + '</p><p><b>' + esc(a.text) + '</b></p>' +
      '<button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function onExport() {
    exportText = JSON.stringify({ exportedAt: new Date().toISOString(), state: S, suggestions: loadSuggestions() }, null, 2);
    copyText(exportText, t('exported'), null);
    openModal('<h2>' + esc(t('exportTitle')) + '</h2><div class="fb-explain" style="white-space:pre-wrap;max-height:240px;overflow:auto;font-size:11.5px">' +
      esc(exportText) + '</div><button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
  }

  /* ---------------- custom backend sync (progress, scores, presets, tournaments) ---------------- */
  function nowStamp() { return new Date().toISOString(); }
  function makeRunId() {
    return 'run-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function settingsSnapshot() {
    try {
      return JSON.stringify({ lang: S.lang, mix: S.mix, presets: S.customPresets || [], tournaments: S.tournaments || [] });
    } catch (e) { return ''; }
  }
  function syncLegacyClientId(h) {
    var seed = String(h.date || '') + '|' + String(h.mode || '') + '|' + String(h.mix || '') + '|' + String(h.score || 0) + '|' + String(h.max || 0);
    return 'legacy-' + String(h.date || '1970-01-01') + '-' + String(h.mode || 'practice') + '-' + L.hashString(seed).toString(36);
  }
  function buildSyncPayload() {
    var stamp = nowStamp();
    var payload = { settings: { lang: S.lang, mix: S.mix, clientUpdatedAt: S.settingsUpdatedAt || stamp } };
    var daily = [];
    var map = S.dailyResults || {};
    Object.keys(map).forEach(function (date) {
      var d = map[date];
      if (!d || !d.date) return;
      var max = Number(d.max != null ? d.max : d.maxScore) || 0;
      daily.push({
        date: d.date, preset: d.preset || S.mix, score: Number(d.score) || 0, maxScore: max,
        marks: d.marks || [], items: d.items || [], answers: d.answers || [],
        fun: d.fun == null ? null : !!d.fun, repair: d.repair || null,
        clientUpdatedAt: d.clientUpdatedAt || stamp
      });
    });
    if (S.today && S.today.date && !map[S.today.date]) {
      daily.push({
        date: S.today.date, preset: S.today.preset || S.mix, score: Number(S.today.score) || 0,
        maxScore: Number(S.today.max != null ? S.today.max : S.today.maxScore) || 0,
        marks: S.today.marks || [], items: S.today.items || [], answers: S.today.answers || [],
        fun: S.today.fun == null ? null : !!S.today.fun, repair: S.today.repair || null,
        clientUpdatedAt: nowStamp()
      });
    }
    var runs = (S.history || []).map(function (h) {
      var mode = ['daily', 'practice', 'blitz', 'archive', 'challenge', 'turn', 'golden', 'grid', 'tournament'].indexOf(h.mode) !== -1 ? h.mode : 'practice';
      return {
        clientId: h.clientId || syncLegacyClientId(h),
        date: h.date,
        mode: mode,
        preset: h.preset || h.mix || 'classic',
        score: Number(h.score) || 0,
        maxScore: Number(h.max != null ? h.max : h.maxScore) || 40,
        fun: h.fun == null ? null : !!h.fun,
        clientUpdatedAt: h.clientUpdatedAt || (String(h.date || '1970-01-01') + 'T12:00:00.000Z')
      };
    });
    var presets = (S.customPresets || []).map(function (p) {
      return { id: p.id, name: p.name, categories: p.categories || ['*'], pattern: p.pattern, counts: p.counts, modes: p.modes, clientUpdatedAt: stamp };
    });
    var tournaments = (S.tournaments || []).map(function (t) {
      return {
        id: t.id, name: t.name, presetId: t.presetId, category: t.category || 'all', days: t.days || 1,
        startDate: t.startDate || null, doneDays: t.doneDays || [], createdAt: t.createdAt || null, updatedAt: stamp
      };
    });
    if (daily.length) payload.dailyResults = daily;
    if (runs.length) payload.runs = runs;
    if (presets.length) payload.presets = presets;
    if (tournaments.length) payload.tournaments = tournaments;
    if (Array.isArray(S.deletedPresets) && S.deletedPresets.length) payload.deletedPresets = S.deletedPresets.slice();
    if (Array.isArray(S.deletedTournaments) && S.deletedTournaments.length) payload.deletedTournaments = S.deletedTournaments.slice();
    return payload;
  }
  function recomputeProgress() {
    var dates = Object.keys(S.dailyResults || {}).sort();
    if (!dates.length) return;
    var best = S.best || 0;
    dates.forEach(function (d) {
      var entry = S.dailyResults[d];
      if (entry && Number(entry.score) > best) best = Number(entry.score);
    });
    S.best = best;
    var tk = todayKey();
    // Existing local state may predate per-day sync records (only today is
    // stored locally); do not shrink a longer local streak/days counter when
    // the merged daily set has fewer than two dated entries.
    if (dates.length <= 1 && Number(S.days) > dates.length) {
      if (S.dailyResults[tk]) S.today = Object.assign({ date: tk }, S.dailyResults[tk]);
      return;
    }
    var set = {};
    dates.forEach(function (d) { set[d] = true; });
    if (S.today && S.today.date) set[S.today.date] = true;
    var cursor = tk;
    if (!set[cursor]) {
      var prev = addDays(tk, -1);
      if (set[prev]) cursor = prev; else cursor = null;
    }
    var streak = 0;
    while (cursor && set[cursor]) { streak += 1; cursor = addDays(cursor, -1); }
    S.days = dates.length;
    S.streak = streak;
    S.lastDailyDate = dates[dates.length - 1];
    if (S.dailyResults[tk]) S.today = Object.assign({ date: tk }, S.dailyResults[tk]);
  }
  function applyRemoteState(data) {
    if (!data || typeof data !== 'object') return;
    var before = JSON.stringify({ lang: S.lang, mix: S.mix, presets: S.customPresets, tours: S.tournaments, history: S.history, daily: S.dailyResults, today: S.today });
    var stamp = nowStamp();
    if (data.settings) {
      if ((data.settings.lang === 'en' || data.settings.lang === 'es') && data.settings.lang !== S.lang) S.lang = data.settings.lang;
      if (typeof data.settings.mix === 'string' && data.settings.mix !== S.mix) {
        if (L.PRESETS[data.settings.mix] || (S.customPresets || []).some(function (p) { return p.id === data.settings.mix; })) {
          var syncedMix = L.migratePresetSelection ? L.migratePresetSelection(data.settings.mix, S.category) : { preset: data.settings.mix, category: S.category };
          S.mix = syncedMix.preset;
          if (S.category === 'all' && syncedMix.category && syncedMix.category !== 'all') S.category = syncedMix.category;
        }
      }
      if (data.settings.clientUpdatedAt) S.settingsUpdatedAt = data.settings.clientUpdatedAt;
    }
    var deletedPresets = {};
    (S.deletedPresets || []).forEach(function (id) { deletedPresets[id] = true; });
    var presetMap = {};
    (S.customPresets || []).forEach(function (p) { if (p && p.id && !deletedPresets[p.id]) presetMap[p.id] = p; });
    (data.presets || []).forEach(function (p) {
      var v = L.validateCustomPreset(p);
      if (!v.ok) return;
      var id = p.id && /^custom-[a-z0-9-]{1,44}$/.test(p.id) ? p.id : v.preset.id;
      if (deletedPresets[id]) return;
      v.preset.id = id;
      presetMap[id] = v.preset;
    });
    S.customPresets = Object.keys(presetMap).map(function (k) { return presetMap[k]; });
    var deletedTours = {};
    (S.deletedTournaments || []).forEach(function (id) { deletedTours[id] = true; });
    var tourMap = {};
    (S.tournaments || []).forEach(function (t) { if (t && t.id && !deletedTours[t.id]) tourMap[t.id] = t; });
    (data.tournaments || []).forEach(function (t) {
      var v = L.validateTournament(t, S.customPresets);
      if (!v.ok) return;
      if (deletedTours[v.tournament.id]) return;
      var originalId = typeof t.id === 'string' ? t.id : v.tournament.id;
      tourMap[originalId] = {
        id: originalId, name: v.tournament.name, presetId: v.tournament.presetId, category: v.tournament.category,
        days: v.tournament.days, startDate: v.tournament.startDate || null,
        doneDays: Array.isArray(t.doneDays) ? t.doneDays.filter(function (n) { return Number.isInteger(n) && n >= 0; }) : [],
        createdAt: t.createdAt || null
      };
    });
    S.tournaments = Object.keys(tourMap).map(function (k) { return tourMap[k]; });
    if (!S.dailyResults || typeof S.dailyResults !== 'object') S.dailyResults = {};
    (data.dailyResults || []).forEach(function (d) {
      if (!d || typeof d.date !== 'string') return;
      var cur = S.dailyResults[d.date];
      var normD = L.normalizeDailyScore(Number(d.score) || 0, Number(d.maxScore != null ? d.maxScore : d.max) || L.DAILY_MAX_POINTS);
      var incoming = {
        date: d.date, preset: d.preset, category: d.category || (cur && cur.category) || 'all',
        score: normD.score, max: normD.max,
        marks: d.marks || [], items: d.items || [], answers: d.answers || [],
        fun: d.fun == null ? null : !!d.fun, repair: d.repair || null,
        clientUpdatedAt: d.clientUpdatedAt || stamp
      };
      var incomingMs = Date.parse(incoming.clientUpdatedAt) || 0;
      var curMs = cur ? (Date.parse(cur.clientUpdatedAt) || 0) : -1;
      if (!cur || incoming.score > cur.score || (incoming.score === cur.score && incomingMs >= curMs)) {
        S.dailyResults[d.date] = incoming;
      }
    });
    var remoteRuns = Array.isArray(data.runs) ? data.runs : [];
    if (remoteRuns.length) {
      var byClient = {};
      (S.history || []).forEach(function (h) { byClient[h.clientId || syncLegacyClientId(h)] = h; });
      remoteRuns.forEach(function (r) {
        if (!r || !r.clientId) return;
        var current = byClient[r.clientId];
        var fun = r.fun == null ? (current && current.fun != null ? current.fun : null) : !!r.fun;
        byClient[r.clientId] = {
          date: r.date, mix: r.preset, preset: r.preset, mode: r.mode, score: r.score, max: r.maxScore,
          fun: fun, clientId: r.clientId,
          clientUpdatedAt: r.clientUpdatedAt || (current && current.clientUpdatedAt) || null
        };
      });
      var list = Object.keys(byClient).map(function (k) { return byClient[k]; });
      list.sort(function (a, b) {
        return String(a.date || '').localeCompare(String(b.date || '')) ||
          ((Date.parse(a.clientUpdatedAt) || 0) - (Date.parse(b.clientUpdatedAt) || 0));
      });
      if (list.length > 80) list = list.slice(-80);
      S.history = list;
    }
    recomputeProgress();
    var after = JSON.stringify({ lang: S.lang, mix: S.mix, presets: S.customPresets, tours: S.tournaments, history: S.history, daily: S.dailyResults, today: S.today });
    if (before !== after) {
      lastSettingsSnapshot = settingsSnapshot();
      saveState(true);
      render();
    }
  }
  function runSyncPost() {
    if (!AUTH || !authReady || !isSignedInClient()) return Promise.resolve(null);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);
    var payload;
    try { payload = JSON.stringify(buildSyncPayload()); } catch (e) { return Promise.resolve(null); }
    return fetch('/api/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: payload
    }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (data) {
      if (!data) return null;
      try { if (!localStorage.getItem(STORAGE_KEY + '.premerge')) localStorage.setItem(STORAGE_KEY + '.premerge', localStorage.getItem(STORAGE_KEY) || ''); } catch (e) {}
      S.deletedPresets = [];
      S.deletedTournaments = [];
      applyRemoteState(data);
      syncLastAt = new Date().toISOString();
      return data;
    }).catch(function () { return null; });
  }
  function syncWithServer() {
    if (syncInFlight) return Promise.resolve(null);
    syncInFlight = true;
    return runSyncPost().then(function (data) {
      syncInFlight = false;
      return data;
    }, function () {
      syncInFlight = false;
      return null;
    });
  }
  function scheduleSyncPush() {
    if (!AUTH || !authReady || !isSignedInClient()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      syncTimer = null;
      if (syncInFlight) { scheduleSyncPush(); return; }
      syncInFlight = true;
      runSyncPost().then(function () { syncInFlight = false; }, function () { syncInFlight = false; });
    }, 500);
  }

  /* ---------------- auth (custom backend Google login via auth.js) ---------------- */
  /* Loads /api/config and handles ?auth=callback without blocking the first
     render; any failure leaves the solo app fully usable and local-only. */
  function initAuth() {
    try {
      document.addEventListener('saber:consent', function () { refreshSiteFooter(); });
    } catch (e) {}
    if (!AUTH || typeof AUTH.loadConfig !== 'function') return;
    try {
      AUTH.onChange(function () { render(); });
    } catch (e) {}
    try {
      // Returning from Google via the back button (bfcache) must not leave the
      // "Signing in…" state stuck.
      window.addEventListener('pageshow', function (ev) {
        if (!ev || !ev.persisted || !authBusy) return;
        authBusy = false;
        if (document.querySelector('[data-action="login-google"]')) openAccountModal();
        render();
      });
      window.addEventListener('online', function () {
        if (AUTH.isConfigured() && isSignedInClient()) syncWithServer();
      });
    } catch (e) {}
    Promise.resolve().then(function () { return AUTH.loadConfig(); }).then(function (cfg) {
      if (!cfg || !cfg.authEnabled || !AUTH.isConfigured()) return null;
      authReady = true;
      var openModalEl = document.querySelector('#modal-root .modal');
      if (openModalEl && openModalEl.querySelector('.auth-unavailable-note')) openAccountModal();
      var href = '';
      try { href = location.href || ''; } catch (e) {}
      var hasCallback = /[?&](auth=|code=|error=)/.test(href) || /(?:^|[#&])(access_token|error)=/.test(location.hash || '');
      if (!hasCallback) {
        render();
        return AUTH.refresh().then(function () {
          render();
          if (isSignedInClient()) return syncWithServer();
          return null;
        });
      }
      return AUTH.handleCallback(href).then(function (result) {
        render();
        if (result && result.status === 'error') {
          authErrorRaw = String(result.error || 'error');
          openAccountModal();
          toast(t('authErrGeneric'));
        } else if (result && result.status === 'signed_in') {
          authErrorRaw = '';
          toast(t('authSignedInToast'));
          return syncWithServer();
        }
        return null;
      });
    }).catch(function () { /* auth is optional: keep playing local-only */ });
  }

  /* ---------------- render + events ---------------- */
  function openGroups(mode, menu) {
    groupRoute = { mode: mode || 'menu', menu: !!menu };
    view = 'groups';
    render();
  }

  var lastRenderKey = '';
  var lastPlayPhaseKey = '';
  function syncViewAttribute() {
    try {
      if (document.body) document.body.setAttribute('data-view', view || 'home');
    } catch (e) {}
  }
  function render() {
    document.documentElement.lang = S.lang;
    syncViewAttribute();
    if (view !== 'play') clearTimer();
    var renderKey;
    if (view === 'play' && run) {
      renderKey = run.gameMode
        ? ('play|game|' + run.gameMode + '|' + run.game.phase + '|' + (run.game.currentIdx != null ? run.game.currentIdx : '') + '|' + (run.game.section || 0) + '|' + (run.game.foundCount || 0))
        : ('play|' + run.idx);
    } else if (view === 'result' && resultView) {
      renderKey = 'result|' + (resultView.isGame ? ('game|' + resultView.gameMode) : (resultView.mode + '|' + resultView.date));
    } else {
      renderKey = view;
    }
    var playPhaseKey = (view === 'play' && run)
      ? (run.gameMode ? ('g|' + run.game.phase) : (run.idx + '|' + (run.answers[run.idx] ? 'a' : 'q')))
      : '';
    var transition = renderKey !== lastRenderKey;
    var answered = !transition && view === 'play' && !!run && !run.gameMode && !!playPhaseKey && playPhaseKey !== lastPlayPhaseKey && playPhaseKey.slice(-1) === 'a';
    if (transition) {
      lastRenderKey = renderKey;
      try { window.scrollTo(0, 0); } catch (e) {}
    }
    lastPlayPhaseKey = playPhaseKey;
    if (view === 'groups' && window.SaberGroups) {
      window.SaberGroups.render(groupRoute);
      groupRoute = null;
      syncViewAttribute();
      notifyUiState();
      return;
    }
    if (window.SaberGroups) window.SaberGroups.stop();
    if (view === 'play' && run) {
      if (run.gameMode) renderGamePlay(); else renderPlay();
    } else if (view === 'result' && resultView) {
      if (resultView.isGame) renderGameResult(resultView); else renderResult();
    } else if (view === 'divelog' && diveView) renderDiveLog();
    else if (view === 'stats') renderStats();
    else { view = 'home'; renderHome(); }
    syncViewAttribute();
    // Entrance animations only on real screen/question transitions; in-question
    // repaints (hint, validation, fun vote, language switch) stay rock steady.
    var app = $app();
    if (app) {
      app.classList.remove('enter', 'answered');
      if (transition) { void app.offsetWidth; app.classList.add('enter'); }
      else if (answered) { void app.offsetWidth; app.classList.add('answered'); }
    }
    notifyUiState();
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el) return;
    var a = el.getAttribute('data-action');
    if (a === 'modal-close') {
      if (el.classList.contains('modal-backdrop') && ev.target !== el) return;
      closeModal(); return;
    }
    if (a === 'lang') {
      var wanted = el.getAttribute('data-lang');
      var next = (wanted === 'en' || wanted === 'es') ? wanted : (S.lang === 'en' ? 'es' : 'en');
      if (next !== S.lang) {
        S.lang = next; saveState(); render();
        try { if (window.SaberConsent && typeof window.SaberConsent.refresh === 'function') window.SaberConsent.refresh(); } catch (e) {}
      }
      return;
    }
    if (a === 'cookie-settings') {
      try { if (window.SaberConsent && typeof window.SaberConsent.openSettings === 'function') window.SaberConsent.openSettings(); } catch (e) {}
      return;
    }
    if (a === 'account') { openAccountModal(); return; }
    if (a === 'login-google') {
      if (!AUTH || !authReady || !AUTH.isConfigured() || authBusy) return;
      authBusy = true;
      authErrorRaw = '';
      el.disabled = true;
      el.classList.add('is-busy');
      var loginLabel = el.querySelector('[data-auth-label]');
      if (loginLabel) loginLabel.textContent = t('authSigningIn');
      Promise.resolve().then(function () {
        return AUTH.signInWithGoogle(baseUrl() + '?auth=callback');
      }).then(function (url) {
        if (!url) throw new Error('no_url');
        location.href = url;
      }).catch(function () {
        authBusy = false;
        authErrorRaw = 'start_failed';
        openAccountModal();
      });
      return;
    }
    if (a === 'sign-out') {
      if (!AUTH || authBusy) return;
      authBusy = true;
      authErrorRaw = '';
      el.disabled = true;
      Promise.resolve().then(function () { return AUTH.signOut(); }).then(function () {
        authBusy = false;
        closeModal();
        render();
        toast(t('signedOutToast'));
      }, function () {
        authBusy = false;
        closeModal();
        render();
        toast(t('signedOutToast'));
      });
      return;
    }
    if (a === 'account-delete') {
      if (!AUTH || authBusy || !isSignedInClient()) return;
      try { if (typeof window.confirm === 'function' && !window.confirm(t('deleteAccountConfirm'))) return; } catch (e) {}
      authBusy = true;
      el.disabled = true;
      fetch('/api/auth/account', {
        method: 'DELETE', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ confirm: true })
      }).then(function (res) {
        authBusy = false;
        if (!res || !res.ok) { openAccountModal(); return; }
        return AUTH.refresh().then(function () { closeModal(); render(); });
      }).catch(function () { authBusy = false; });
      return;
    }
    if (a === 'mix') {
      var wantedMix = el.getAttribute('data-mix');
      if (wantedMix && (L.PRESETS[wantedMix] || customPresetById(wantedMix))) {
        S.mix = wantedMix; saveState();
        if (document.querySelector('#modal-root .modal')) closeModal();
        render();
      }
      return;
    }
    if (a === 'more-presets') { openPresetsModal(); return; }
    if (a === 'category') {
      var wantedCat = el.getAttribute('data-cat');
      if (wantedCat === 'all' || L.CATEGORIES[wantedCat]) { S.category = wantedCat; saveState(); render(); }
      return;
    }
    if (a === 'start-daily') { startRun({ isDaily: true, preset: S.mix, category: S.category, date: todayKey(), mode: 'daily' }); return; }
    if (a === 'start-practice') { startRun({ randomMix: true, preset: S.mix, category: S.category, mode: 'practice' }); return; }
    if (a === 'start-blitz') { startRun({ randomMix: true, preset: S.mix, category: S.category, mode: 'blitz', blitz: true }); return; }
    if (a === 'start-mode') { openModeSetup(el.getAttribute('data-mode')); return; }
    if (a === 'game-start') { startModeFromModal(); return; }
    if (a === 'custom-new') { openCustomPresetModal(); return; }
    if (a === 'tournament-new') { openTournamentModal(); return; }
    if (a === 'custom-delete') {
      var delId = el.getAttribute('data-id');
      S.customPresets = S.customPresets.filter(function (p) { return p.id !== delId; });
      if (S.mix === delId) S.mix = 'classic';
      if (!Array.isArray(S.deletedPresets)) S.deletedPresets = [];
      if (S.deletedPresets.indexOf(delId) === -1) S.deletedPresets.push(delId);
      saveState();
      if (document.querySelector('#modal-root .modal')) closeModal();
      render(); return;
    }
    if (a === 'tournament-delete') {
      var delTour = el.getAttribute('data-id');
      S.tournaments = S.tournaments.filter(function (x) { return x.id !== delTour; });
      if (!Array.isArray(S.deletedTournaments)) S.deletedTournaments = [];
      if (S.deletedTournaments.indexOf(delTour) === -1) S.deletedTournaments.push(delTour);
      saveState(); render(); return;
    }
    if (a === 'play-tournament') { onPlayTournament(el.getAttribute('data-id')); return; }
    if (a === 'archive') {
      var d = el.getAttribute('data-date');
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) startRun({ isDaily: false, preset: 'classic', category: 'all', date: d, mode: 'archive', archive: { date: d } });
      return;
    }
    if (a === 'accept-challenge') { onAcceptChallenge(); return; }
    if (a === 'dismiss-challenge') { dismissedChallenge = true; render(); return; }
    if (a === 'see-result') {
      if (S.today && S.today.date === todayKey()) {
        resultView = { isDaily: true, mode: 'daily', date: S.today.date, preset: S.today.preset, category: S.today.category || 'all', score: S.today.score, max: S.today.max,
          marks: S.today.marks, items: S.today.items, answers: S.today.answers || [], fun: S.today.fun == null ? null : S.today.fun, challenge: null, isGame: false };
        view = 'result'; render();
      }
      return;
    }
    if (a === 'mc') {
      var mcIdx = Number(el.getAttribute('data-idx'));
      if (run && run.gameMode) gameAnswer('mc', { chosen: mcIdx }); else submitMC(mcIdx);
      return;
    }
    if (a === 'multi-toggle') { toggleMulti(el.getAttribute('data-idx')); return; }
    if (a === 'skip') {
      if (run && run.gameMode) gameAnswer('rarity', { skip: true }); else submitRarity(null);
      return;
    }
    if (a === 'next') { onNext(); return; }
    if (a === 'game-next') { onGameNext(); return; }
    if (a === 'turn-pick') { onTurnPick(el.getAttribute('data-cat')); return; }
    if (a === 'grid-pass') { submitGrid(''); return; }
    if (a === 'game-rematch') {
      if (resultView && resultView.isGame) {
        var names = (resultView.game.players || []).map(function (p) { return p.name; });
        startGameRun(resultView.gameMode, names);
      }
      return;
    }
    if (a === 'hint') { onHint(); return; }
    if (a === 'share') { onShare(); return; }
    if (a === 'challenge') { openChallengeModal(); return; }
    if (a === 'copy-challenge') {
      if (!chModal) return;
      var nm = document.getElementById('ch-name');
      var url = challengeLink(nm ? nm.value.trim() : '');
      S.metrics.challengesCreated += 1; saveState();
      copyText(url, t('linkCopied'), function () {
        openModal('<h2>' + esc(t('challengeTitle')) + '</h2><div class="fb-explain" style="word-break:break-all;font-size:12.5px">' + esc(url) +
          '</div><button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
      });
      return;
    }
    if (a === 'fun') { onFun(el.getAttribute('data-v') === '1'); return; }
    if (a === 'dive-log') { diveView = resultView; S.metrics.diveLogs += 1; saveState(); view = 'divelog'; render(); return; }
    if (a === 'back-result') { view = 'result'; render(); return; }
    if (a === 'stats') { view = 'stats'; render(); return; }
    if (a === 'export') { onExport(); return; }
    if (a === 'suggest') { onSuggest(el.getAttribute('data-id')); return; }
    if (a === 'accept-suggest') { acceptSuggestion(el.getAttribute('data-ai')); return; }
    if (a === 'go-groups') { openGroups(el.getAttribute('data-mode'), true); return; }
    if (a === 'home') { run = null; view = 'home'; render(); return; }
    if (a === 'quit') { openQuit(); return; }
    if (a === 'quit-confirm') { closeModal(); run = null; view = 'home'; render(); return; }
    if (a === 'store') { openStore(); return; }
    if (a === 'buy') { openBuy(el.getAttribute('data-offer')); return; }
    if (a === 'repair') { onRepair(); return; }
  });

  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form || !form.id) return;
    var id = form.id;
    if (id === 'cp-form') { ev.preventDefault(); submitCustomPresetForm(); return; }
    if (id === 'tour-form') { ev.preventDefault(); submitTournamentForm(); return; }
    if (id === 'mag-form' || id === 'num-form') {
      ev.preventDefault();
      var kind = id === 'num-form' ? 'numeric' : 'mag';
      var prefix = kind === 'numeric' ? 'num' : 'mag';
      var inp = document.getElementById(prefix + '-input');
      var sel = document.getElementById(prefix + '-unit');
      if (!inp) return;
      if (run && run.gameMode) {
        run._draftMag = inp.value;
        if (sel) run._draftUnit = sel.value;
        gameAnswer(kind, { raw: inp.value, unitId: sel ? sel.value : null });
      } else if (kind === 'numeric') submitNumeric();
      else submitMag();
      return;
    }
    if (id === 'multi-form') {
      ev.preventDefault();
      if (run && run.gameMode) gameAnswer('multi', { selected: run._draftMulti || [] });
      else submitMulti();
      return;
    }
    if (id === 'siz-form') {
      ev.preventDefault();
      if (run && run.gameMode) {
        var curS = gameCurrentQuestion();
        if (!curS) return;
        gameAnswer('sizing', { value: currentSizingValue(curS.item) });
      } else submitSizing();
      return;
    }
    if (id === 'rar-form') {
      ev.preventDefault();
      var rinp = document.getElementById('rar-input');
      var rval = rinp ? rinp.value : '';
      if (run && run.gameMode) gameAnswer('rarity', { raw: rval });
      else submitRarity(rval);
      return;
    }
    if (id === 'grid-form') {
      ev.preventDefault();
      var ginp = document.getElementById('grid-input');
      submitGrid(ginp ? ginp.value : '');
      return;
    }
  });

  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el) return;
    if ((el.id === 'mag-unit' || el.id === 'num-unit') && run) {
      run._draftUnit = el.value;
      updateUnitHint(el.id === 'num-unit' ? 'num' : 'mag');
    }
    if (el.name === 'cp-cat' && el.type === 'checkbox') {
      var box = el.closest('#cp-cats');
      if (!box) return;
      var all = box.querySelector('input[value="*"]');
      var others = box.querySelectorAll('input:not([value="*"])');
      if (el.value === '*' && el.checked) {
        for (var i = 0; i < others.length; i++) others[i].checked = false;
      } else if (el.value !== '*' && el.checked && all) {
        all.checked = false;
      }
    }
  });

  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el) return;
    if (el.id === 'mag-input' && run) {
      run._draftMag = el.value;
      updateMagHint();
    }
    if (el.id === 'num-input' && run) {
      run._draftMag = el.value;
      updateNumHint();
    }
    if (el.id === 'rar-input' && run) run._draftRar = el.value;
    if (el.id === 'grid-input' && run) run._draftGrid = el.value;
    if (el.id === 'siz-range' && run) {
      run._draftSizing = Number(el.value) / 1000;
      updateSizingReadout();
    }
    if (el.getAttribute && el.getAttribute('data-cp-count')) cpUpdateTotal();
    if (el.id === 'ch-name' && chModal) {
      var link = document.getElementById('ch-link');
      if (link) link.textContent = challengeLink(el.value.trim());
    }
  });

  /* Shared bridge for the groups module (groups.js loads right after app.js). */
  window.SaberUI = {
    t: t, tpl: tpl, pick: pick, esc: esc, icon: icon, kindIcon: kindIcon, categoryLabel: categoryLabel,
    topbar: topbar, toast: toast, copyText: copyText, baseUrl: baseUrl,
    L: L, D: D,
    lang: function () { return S.lang; },
    openGroups: openGroups,
    morph: paintApp,
    goHome: function () { run = null; view = 'home'; render(); },
    refresh: render
  };

  render();

  /* PWA manifest shortcuts (?start=daily | ?start=practice): start once, then
     strip the parameter so a reload/back returns to the normal flow. */
  (function handleStartShortcut() {
    var start = PARAMS.get('start');
    if (CH || (start !== 'daily' && start !== 'practice')) return;
    try {
      var u = new URL(location.href);
      u.searchParams.delete('start');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) {}
    if (start === 'daily') startRun({ isDaily: true, preset: S.mix, date: todayKey(), mode: 'daily' });
    else startRun({ randomMix: true, preset: S.mix, mode: 'practice' });
  })();

  // Optional custom-backend auth: never blocks the first render; the account
  // pill stays visible and explains local-only mode when auth is disabled.
  initAuth();
})();
