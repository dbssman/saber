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
  function mixName(preset) { return t('mixName_' + L.presetOf(preset)); }

  var TIER = { 2: 'tier2', 3: 'tier3', 4: 'tier4', 5: 'tier5' };

  /* ---------------- state ---------------- */
  function defaultMetrics() {
    return { runs: 0, dailies: 0, shares: 0, challengesCreated: 0, challengesWon: 0, challengesLost: 0,
      hints: 0, repairs: 0, suggestions: 0, diveLogs: 0, blitzRuns: 0, archiveRuns: 0, challengeRuns: 0, funUp: 0, funDown: 0 };
  }
  function defaultState() {
    var lang = 'en';
    try { if ((navigator.language || '').toLowerCase().indexOf('es') === 0) lang = 'es'; } catch (e) {}
    return { lang: lang, mix: 'classic', lastDailyDate: null, streak: 0, best: 0, days: 0, today: null,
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
    if (!L.PRESETS[s.mix]) s.mix = 'classic';
    if (!I18N[s.lang]) s.lang = 'en';
    return s;
  }
  function saveState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) {} }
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

  var CH = parseChallengeParams();

  function challengeMixFromIds(raw) {
    if (!raw) return null;
    var ids = String(raw).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (ids.length !== 8) return null;
    var seen = {}, out = [];
    var kinds = ['mc', 'mag', 'rarity'];
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (seen[id]) return null;
      seen[id] = 1;
      var found = null;
      for (var k = 0; k < kinds.length; k++) {
        var item = findItem(kinds[k], id);
        if (item) { found = { kind: kinds[k], item: item }; break; }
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
    user: '<circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20c.9-3.6 3.7-5.5 7.2-5.5s6.3 1.9 7.2 5.5"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function kindIcon(kind) { return icon(kind === 'mc' ? 'quiz' : (kind === 'mag' ? 'estimate' : 'name')); }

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
  function paintApp(html) {
    var app = $app();
    if (!app) return;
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
    var bank = kind === 'mc' ? D.mc : (kind === 'mag' ? D.magnitude : D.rarity);
    for (var i = 0; i < bank.length; i++) if (bank[i].id === id) return bank[i];
    return null;
  }
  function itemTitle(kind, item) {
    if (!item) return '';
    var s = kind === 'mc' || kind === 'mag' ? pick(item.question) : pick(item.prompt);
    return s.length > 56 ? s.slice(0, 55) + '…' : s;
  }
  function kindLabel(kind) { return t(kind === 'mc' ? 'kind_mc' : (kind === 'mag' ? 'kind_mag' : 'kind_rarity')); }
  function categoryLabel(cat) { return t('cat_' + cat); }
  function rankFor(score) {
    if (score >= 34) return t('resRank4');
    if (score >= 26) return t('resRank3');
    if (score >= 16) return t('resRank2');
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
    var name = meta.full_name || meta.name || user.name || user.email || '';
    return String(name).trim();
  }
  /* Topbar account entry point: always visible so sign-in is reachable on
     mobile and desktop. When Supabase is configured the modal runs the Google
     PKCE flow; when it is not, the modal explains the local-only mode. */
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
  function renderHome() {
    var tk = todayKey();
    var day = L.dayIndex(tk);
    var todayRes = (S.today && S.today.date === tk) ? S.today : null;
    var samePreset = todayRes && todayRes.preset === S.mix;
    var streakTxt = S.streak > 0 ? '🔥 ' + S.streak : '—';
    var html = topbar();

    if (CH && !dismissedChallenge) {
      html += '<div class="banner"><div class="banner-main">' + icon('users') + '<span>' + esc(tpl('challengeBanner', {
        name: CH.name || t('friendFallback'), score: CH.score, mix: mixName(CH.mix), date: formatDateLabel(CH.date)
      })) + '</span></div><div class="btn-row"><button class="btn small" data-action="accept-challenge">' + esc(t('acceptChallenge')) +
        '</button><button class="btn small secondary" data-action="dismiss-challenge">' + esc(t('dismiss')) + '</button></div></div>';
    }

    html += '<section class="card hero">' +
      '<div class="hero-orbit" aria-hidden="true"><span class="orbit-dot d1"></span><span class="orbit-dot d2"></span><span class="orbit-dot d3"></span></div>' +
      '<div class="eyebrow">' + esc(tpl('heroEyebrow', { day: day, date: formatDateLabel(tk) })) + '</div>' +
      '<h1 class="hero-title"><span class="ht-line ht-1">' + esc(t('heroA')) + '</span><em class="ht-line ht-2">' + esc(t('heroB')) + '</em><span class="ht-line ht-3">' + esc(t('heroC')) + '</span></h1>' +
      '<p class="hero-sub">' + esc(t('heroSub')) + '</p>' +
      '<div class="mix-chips">' +
      '<span class="chip mc">' + icon('quiz') + L.PRESETS[S.mix].counts.mc + ' ' + esc(t('kind_mc')) + '</span>' +
      '<span class="chip mag">' + icon('estimate') + L.PRESETS[S.mix].counts.mag + ' ' + esc(t('kind_mag')) + '</span>' +
      '<span class="chip rar">' + icon('name') + L.PRESETS[S.mix].counts.rarity + ' ' + esc(t('kind_rarity')) + '</span>' +
      '</div></section>';

    // Groups / live sessions entry
    html += '<section class="group-cta">' +
      '<div class="gc-glow" aria-hidden="true"></div>' +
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
      '<div class="stat' + (S.streak > 0 ? ' hot' : '') + '"><span class="sic">' + icon('flame') + '</span><div class="num">' + esc(streakTxt) + '</div><div class="lbl">' + esc(t('statStreak')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('star') + '</span><div class="num">' + (S.best || 0) + '<small>/40</small></div><div class="lbl">' + esc(t('statBest')) + '</div></div>' +
      '<div class="stat"><span class="sic">' + icon('calendar') + '</span><div class="num">' + (S.days || 0) + '</div><div class="lbl">' + esc(t('statDays')) + '</div></div>' +
      '</div>';

    // Mix Lab (A/B)
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('mixLabTitle')) + '</div>' +
      '<div class="seg" role="group">' +
      '<button class="seg-btn' + (S.mix === 'classic' ? ' active' : '') + '" data-action="mix" data-mix="classic"><span class="seg-t">' + esc(t('mixName_classic')) + '</span><span class="seg-s">4 · 2 · 2</span></button>' +
      '<button class="seg-btn' + (S.mix === 'naming' ? ' active' : '') + '" data-action="mix" data-mix="naming"><span class="seg-t">' + esc(t('mixName_naming')) + '</span><span class="seg-s">2 · 2 · 4</span></button>' +
      '</div><div class="fineprint" style="text-align:left;padding:8px 0 0">' + esc(t('mixLabNote')) + '</div></section>';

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

    // Archive (past 7 days, classic mix)
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('archiveTitle')) + '</div><div class="arch">';
    for (var i = 1; i <= 7; i++) {
      var d = addDays(tk, -i);
      html += '<div class="arch-row"><div class="arch-day">#' + L.dayIndex(d) + '</div><div class="arch-info"><b>' + esc(formatDateLabel(d)) + '</b><span>' + esc(mixName('classic')) + ' · 4 · 2 · 2</span></div>' +
        '<button class="btn small secondary" data-action="archive" data-date="' + d + '">' + esc(t('playArrow')) + '</button></div>';
    }
    html += '</div></section>';

    html += '<section class="card"><div class="eyebrow" style="margin-bottom:10px">' + esc(t('howTitle')) + '</div><div class="how">' +
      '<div class="how-row"><div class="how-icon mc">' + icon('quiz') + '</div><div><b>' + esc(t('how1t')) + '</b><span>' + esc(t('how1d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon mag">' + icon('estimate') + '</div><div><b>' + esc(t('how2t')) + '</b><span>' + esc(t('how2d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon rar">' + icon('name') + '</div><div><b>' + esc(t('how3t')) + '</b><span>' + esc(t('how3d')) + '</span></div></div>' +
      '</div></section>';

    html += '<div class="footer-nav"><button class="text-link" data-action="stats">' + icon('chart') + esc(t('statsLink')) + '</button>' +
      '<button class="text-link" data-action="store">' + icon('bag') + esc(t('storeBtn')) + '</button></div>' +
      '<div class="fineprint">' + esc(t('fairNote')) + '</div>';
    paintApp(html);
  }

  /* ---------------- play ---------------- */
  function clearTimer() {
    if (run && run._timer) { clearInterval(run._timer); run._timer = null; }
  }

  function startRun(opts) {
    clearTimer();
    var preset = L.presetOf(opts.preset || S.mix);
    var date = opts.date || todayKey();
    var mix = opts.customMix ? opts.customMix : (opts.randomMix ? L.practiceMix(D, null, preset) : L.dailyMix(D, date, preset));
    run = {
      isDaily: !!opts.isDaily, date: date, preset: preset, mode: opts.mode || 'practice',
      blitz: !!opts.blitz, archive: opts.archive || null, challenge: opts.challenge || null,
      mix: mix, idx: 0, answers: [], hintShown: false, hintHidden: [], _suggestSent: {},
      _draftMag: '', _draftUnit: '', _draftRar: '', _deadline: null, _deadlineIdx: -1, _timer: null
    };
    formError = '';
    view = 'play';
    render();
  }

  function submitMC(k) {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    clearTimer();
    var pts = k === item.correct ? 5 : 0;
    run.answers[run.idx] = { kind: 'mc', id: item.id, pts: pts, max: 5, chosen: k, correct: item.correct };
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

  function updateMagHint() {
    var el = document.getElementById('mag-equiv');
    if (!el || !run) return;
    var cur = run.mix[run.idx];
    if (!cur || cur.kind !== 'mag') return;
    var inp = document.getElementById('mag-input');
    var sel = document.getElementById('mag-unit');
    if (!inp || !sel) return;
    var text = magEquivText(inp.value, sel.value, cur.item);
    if (el.textContent !== text) el.textContent = text;
  }

  function submitMag() {
    var inp = document.getElementById('mag-input');
    if (!inp) return;
    var cur = run.mix[run.idx], item = cur.item;
    var sel = document.getElementById('mag-unit');
    var unitId = sel ? sel.value : null;
    var res = L.resolveMagnitudeGuess(inp.value, unitId, item, S.lang);
    run._draftMag = inp.value;
    if (sel) run._draftUnit = sel.value;
    if (!res.ok) { formError = res.error || 'formErrMag'; render(); return; }
    formError = '';
    clearTimer();
    run.answers[run.idx] = { kind: 'mag', id: item.id, pts: L.magPoints(res.value, item.answer), max: 5,
      guess: res.value, entered: res.entered, unitId: res.unitId, raw: res.raw };
    render();
  }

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
      typoish: !!(m && /typo|fuzzy/.test(matchKind)) };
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
    else if (cur.kind === 'mag') run.answers[run.idx] = { kind: 'mag', id: item.id, pts: 0, max: 5, guess: null, timeout: true };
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
    run.idx += 1; run.hintShown = false; run.hintHidden = []; formError = '';
    run._draftMag = ''; run._draftUnit = ''; run._draftRar = '';
    render();
  }

  function finishRun() {
    clearTimer();
    var total = 0, max = run.mix.length * 5, marks = [], items = [];
    run.answers.forEach(function (a) {
      total += a.pts; marks.push(L.emojiFor(a.pts, a.max));
      items.push({ kind: a.kind, id: a.id, pts: a.pts, max: a.max });
    });
    var tk = todayKey();
    var m = S.metrics;
    m.runs += 1;
    if (run.mode === 'blitz') m.blitzRuns += 1;
    if (run.mode === 'archive') m.archiveRuns += 1;
    if (run.mode === 'challenge') m.challengeRuns += 1;

    var answersCopy = JSON.parse(JSON.stringify(run.answers));
    var rv = { isDaily: run.isDaily, mode: run.mode, date: run.date, preset: run.preset, blitz: run.blitz,
      archive: run.archive, challenge: null, score: total, max: max, marks: marks, items: items, answers: answersCopy, fun: null };

    if (run.isDaily) {
      var prev = S.lastDailyDate;
      var newStreak = S.streak, repair = null;
      if (prev === tk) { /* already counted today */ }
      else if (prev && daysBetween(prev, tk) === 1) { newStreak = S.streak + 1; }
      else if (prev && daysBetween(prev, tk) === 2 && S.streak >= 2) { repair = { oldStreak: S.streak }; newStreak = 1; }
      else { newStreak = 1; }
      if (prev !== tk) { S.days = (S.days || 0) + 1; m.dailies += 1; }
      S.streak = newStreak; S.lastDailyDate = tk;
      S.best = Math.max(S.best || 0, total);
      S.today = { date: tk, preset: run.preset, score: total, max: max, marks: marks, items: items, answers: answersCopy, fun: null, repair: repair };
    }
    if (run.challenge) {
      var ch = run.challenge;
      var d = total - ch.score;
      rv.challenge = { name: ch.name, score: ch.score, you: total, result: d > 0 ? 'win' : (d < 0 ? 'lose' : 'tie'), diff: Math.abs(d) };
      if (d > 0) m.challengesWon += 1; else if (d < 0) m.challengesLost += 1;
    }
    S.history.push({ date: run.date, mix: run.preset, mode: run.mode, score: total, max: max, fun: null });
    if (S.history.length > 80) S.history = S.history.slice(-80);
    saveState();
    resultView = rv;
    view = 'result';
    render();
  }

  function optionRows(item, state, ans) {
    var keys = ['A', 'B', 'C', 'D'];
    var html = '<div class="options" role="group">';
    for (var k = 0; k < item.options.length; k++) {
      var cls = 'opt';
      if (state === 'live') {
        if (run.hintHidden.indexOf(k) !== -1) cls += ' dim';
        html += '<button class="' + cls + '" data-action="mc" data-idx="' + k + '">' +
          '<span class="key">' + keys[k] + '</span><span>' + esc(pick(item.options[k])) + '</span></button>';
      } else {
        if (k === ans.correct) cls += ' correct';
        else if (k === ans.chosen) cls += ' wrong';
        html += '<div class="' + cls + '" aria-disabled="true"><span class="key">' + keys[k] + '</span><span>' +
          esc(pick(item.options[k])) + '</span></div>';
      }
    }
    return html + '</div>';
  }

  function feedbackHtml(kind, item, ans) {
    var html = '<div class="fb">';
    var badgeCls = ans.pts >= 4 ? 'good' : (ans.pts > 0 ? 'partial' : 'bad');
    var badgeTxt = ans.timeout ? t('fbTimeUp') : (ans.pts >= 4 ? t('fbNailed') : (ans.pts > 0 ? t('fbClose') : t('fbMissed')));
    var badgeIcon = ans.timeout ? 'clock' : (ans.pts >= 4 ? 'check' : (ans.pts > 0 ? 'estimate' : 'x'));
    html += '<div class="fb-head"><span class="fb-badge ' + badgeCls + '">' + icon(badgeIcon) + esc(badgeTxt) + '</span>' +
      '<span class="fb-pts">+' + ans.pts + '<small>/5</small></span></div>';

    if (kind === 'mc') {
      html += optionRows(item, 'review', ans);
      html += '<div class="fb-answer"><small>' + esc(t('fbCorrect')) + '</small>' + esc(pick(item.options[item.correct])) + '</div>';
    } else if (kind === 'mag') {
      if (ans.timeout || ans.guess == null) {
        html += '<div class="fb-answer"><small>' + esc(t('fbNoAnswer')) + '</small></div>';
      } else {
        var f = L.magFactor(ans.guess, item.answer);
        html += '<div class="fb-answer"><small>' + esc(t('fbYourGuess')) + '</small>' +
          esc(magGuessDisplay(ans, item, true)) + '</div>';
        html += '<div class="fb-answer"><small>' + esc(t('fbActual')) + '</small>' +
          esc(L.formatNumber(item.answer, S.lang) + ' ' + pick(item.unit)) + ' · ' + esc(tpl('fbOffBy', { f: L.formatNumber(f, S.lang) })) + '</div>';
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
        var noteKey = ans.matchKind ? (/typo|fuzzy/.test(ans.matchKind) ? 'fbMatchTypo' : 'fbMatchVariant') : 'fbFuzzyNote';
        html += '<div class="hint-box">' + icon('bulb') + '<span>' + esc(t(noteKey)) + '</span></div>';
      }
      var sorted = item.answers.slice().sort(function (a, b) { return b.tier - a.tier || pick(a).localeCompare(pick(b)); });
      var shown = sorted.slice(0, 12);
      html += '<div class="fb-answer"><small>' + esc(tpl('fbValidCount', { n: item.answers.length })) + '</small></div><div class="answers-cloud">';
      shown.forEach(function (a) {
        var isYou = L.sameRarityAnswer(ans.matched, a);
        html += '<span class="ans-chip' + (a.tier === 5 ? ' s5' : '') + (isYou ? ' you' : '') + '">' + esc(pick(a)) + ' +' + a.tier + '</span>';
      });
      if (sorted.length > shown.length) html += '<span class="ans-chip">' + esc(tpl('fbMore', { n: sorted.length - shown.length })) + '</span>';
      html += '</div>';
      if (!ans.matched && ans.text) {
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
    if (kind !== 'rarity' && item.explain) html += '<div class="fb-explain">' + esc(pick(item.explain)) + '</div>';
    var last = run.idx + 1 >= run.mix.length;
    html += '<button class="btn" data-action="next">' + esc(t(last ? 'finish' : 'next')) + icon('arrow') + '</button></div>';
    return html;
  }

  function renderPlay() {
    var cur = run.mix[run.idx], kind = cur.kind, item = cur.item;
    var ans = run.answers[run.idx];
    var score = 0; run.answers.forEach(function (a) { if (a) score += a.pts; });
    var modeTag = '';
    if (run.blitz) modeTag = '<span class="chip gold">' + icon('bolt') + esc(t('mode_blitz')) + '</span>';
    else if (run.mode === 'archive') modeTag = '<span class="chip plain">' + icon('calendar') + esc(t('mode_archive')) + ' · #' + L.dayIndex(run.date) + '</span>';
    else if (run.mode === 'challenge' && run.challenge) modeTag = '<span class="chip rar">' + icon('users') + esc(tpl('challengeVs', { name: run.challenge.name || t('friendFallback') })) + '</span>';
    var steps = '';
    for (var di = 0; di < run.mix.length; di++) {
      var dcls = 'pdot' + (run.answers[di] ? ' done' : '') + (di === run.idx ? (ans ? ' current done' : ' current') : '');
      steps += '<i class="' + dcls + '"></i>';
    }
    var html = topbar('<button class="pill-btn round" data-action="quit" aria-label="' + esc(t('quitAria')) + '">' + icon('x') + '</button>');
    html += '<div class="play-top"><span class="progress-meta">' + (run.idx + 1) + ' / ' + run.mix.length + '</span>' +
      '<span class="score-pill">' + esc(tpl('scoreLabel', { s: score })) + '</span></div>' +
      '<div class="steps steps-' + (kind === 'rarity' ? 'rar' : kind) + '">' + steps + '</div>';
    var kindCls = kind === 'mc' ? 'mc' : (kind === 'mag' ? 'mag' : 'rar');
    html += '<section class="card q-card q-' + kindCls + '">' +
      '<div class="q-tags"><span class="chip ' + kindCls + '">' + kindIcon(kind) + ' ' + esc(kindLabel(kind)) + '</span>' +
      '<span class="chip plain">' + esc(categoryLabel(item.category)) + '</span>' + modeTag + '</div>' +
      '<h2 class="q-text">' + esc(kind === 'rarity' ? pick(item.prompt) : pick(item.question)) + '</h2>';
    if (!ans) {
      if (run.blitz) {
        html += '<div class="blitz" id="blitz"><span class="blitz-time">' + icon('clock') + '<b id="blitz-sec">25 s</b></span>' +
          '<div class="blitz-bar"><i id="blitz-fill" style="width:100%"></i></div></div>';
      }
      if (run.hintShown) {
        var hintTxt = kind === 'mc' ? t('hintMc') : pick(item.hint);
        html += '<div class="hint-box' + (kind === 'rarity' ? ' green' : '') + '">' + icon('bulb') + '<span>' + esc(hintTxt) + '</span></div>';
      }
      if (kind === 'mc') {
        html += optionRows(item, 'live', null);
      } else if (kind === 'mag') {
        var magUnits = L.unitsForItem(item);
        var magUnit = currentMagUnit(item);
        var magInputHtml = '<input id="mag-input" inputmode="decimal" autocomplete="off" placeholder="' + esc(t('phMag')) + '" value="' +
          esc(run._draftMag || '') + '" aria-label="' + esc(t('fbYourGuess')) + '"' +
          (magUnits.length ? ' aria-describedby="mag-equiv"' : '') + '>';
        var magRowHtml;
        if (magUnits.length) {
          var magOpts = '';
          for (var mu = 0; mu < magUnits.length; mu++) {
            var magUid = magUnits[mu];
            magOpts += '<option value="' + esc(magUid) + '"' + (magUid === magUnit ? ' selected' : '') + '>' +
              esc(magUnitText(magUid, item)) + '</option>';
          }
          magRowHtml = '<div class="input-row"><div class="input-wrap no-unit-pill">' + magInputHtml + '</div>' +
            '<span class="unit-select-wrap"><select id="mag-unit" class="unit-select" aria-label="' + esc(t('unitAria')) + '">' +
            magOpts + '</select></span></div>' +
            '<div class="mag-equiv" id="mag-equiv" aria-live="polite">' + esc(magEquivText(run._draftMag || '', magUnit, item)) + '</div>';
        } else {
          magRowHtml = '<div class="input-row"><div class="input-wrap">' + magInputHtml +
            '<span class="input-unit">' + esc(pick(item.unit)) + '</span></div></div>';
        }
        html += '<p class="q-sub">' + esc(t('qSubMag')) + '</p>' +
          '<form id="mag-form" autocomplete="off" novalidate>' + magRowHtml +
          '<div class="form-error">' + esc(formError ? t(formError) : '') + '</div>' +
          '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button></form>';
      } else {
        html += '<p class="q-sub">' + esc(t('qSubRar')) + '</p>' +
          '<form id="rar-form" autocomplete="off" novalidate><div class="input-wrap text">' +
          '<input id="rar-input" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="' +
          esc(t('phRar')) + '" value="' + esc(run._draftRar || '') + '"></div>' +
          '<div class="form-error">' + esc(formError ? t(formError) : '') + '</div>' +
          '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button>' +
          '<button class="text-link" type="button" data-action="skip" style="width:100%">' + esc(t('skip')) + '</button></form>';
      }
      if (!run.hintShown) {
        html += '<div class="hint-row"><span></span><button class="hint-btn" data-action="hint">' + icon('bulb') + esc(t('hintBtn')) + '</button></div>';
      }
    } else {
      html += feedbackHtml(kind, item, ans);
    }
    html += '</section>';
    paintApp(html);
    if (!ans && kind === 'mag') {
      var magSel = document.getElementById('mag-unit');
      var wantMagUnit = currentMagUnit(item);
      if (magSel && wantMagUnit && magSel.value !== wantMagUnit) magSel.value = wantMagUnit;
      updateMagHint();
    }
    if (!ans && run.blitz) {
      if (run._deadlineIdx !== run.idx || !run._deadline) { run._deadlineIdx = run.idx; run._deadline = Date.now() + BLITZ_MS; }
      clearTimer();
      run._timer = setInterval(blitzTick, 200);
      blitzTick();
    }
    if (!ans && (kind === 'mag' || kind === 'rarity')) {
      var inp = document.getElementById(kind === 'mag' ? 'mag-input' : 'rar-input');
      if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); } }
    }
  }

  /* ---------------- result ---------------- */
  function resultSubtitle(r) {
    if (r.mode === 'daily') return S.streak > 0 ? tpl(S.streak === 1 ? 'resStreakOne' : 'resStreak', { n: S.streak }) : t('resStreakNone');
    if (r.mode === 'blitz') return t('resBlitzSub');
    if (r.mode === 'archive') return t('resArchiveSub');
    if (r.mode === 'challenge') return t('resChallengeSub');
    return t('resPracticeSub');
  }
  function resultTitle(r) {
    if (r.mode === 'daily') return t('resDaily');
    if (r.mode === 'blitz') return t('resBlitz');
    if (r.mode === 'archive') return tpl('resArchive', { day: L.dayIndex(r.date) });
    if (r.mode === 'challenge') return t('resChallenge');
    return t('resPractice');
  }
  function resultEyebrow(r) {
    if (r.mode === 'daily') return tpl('heroEyebrow', { day: L.dayIndex(r.date), date: formatDateLabel(r.date) });
    if (r.mode === 'archive') return esc(formatDateLabel(r.date));
    if (r.mode === 'blitz') return t('dateLabelBlitz');
    if (r.mode === 'challenge' && r.challenge) return esc(tpl('challengeVs', { name: r.challenge.name || t('friendFallback') }));
    return t('dateLabelPractice');
  }

  function renderResult() {
    var r = resultView;
    if (!r) { view = 'home'; renderHome(); return; }
    var tk = todayKey();
    var html = topbar();
    html += '<section class="card result-hero">' +
      '<div class="eyebrow">' + resultEyebrow(r) + '</div>' +
      '<h1 class="res-title">' + esc(resultTitle(r)) + '</h1>' +
      '<div class="score-ring" style="--p:' + Math.round(100 * r.score / Math.max(1, r.max)) + '"><div class="score-ring-in">' +
      '<div class="result-score">' + r.score + '<small>/' + r.max + '</small></div></div></div>' +
      '<div class="result-rank">' + esc(rankFor(r.score)) + '</div>' +
      '<div class="result-marks">' + r.marks.join('') + '</div>' +
      '<div class="result-sub">' + esc(resultSubtitle(r)) + '</div>' +
      '</section>';

    if (r.challenge) {
      var c = r.challenge;
      var cname = c.name || t('friendFallback');
      var verdict = c.result === 'win' ? tpl('winBy', { d: c.diff }) : (c.result === 'lose' ? tpl('loseBy', { d: c.diff }) : t('tie'));
      html += '<div class="banner"><div class="banner-main">' + icon('users') + '<div><b>' + esc(tpl('challengeVs', { name: cname })) + '</b><br>' +
        esc(tpl('challengeLine', { name: cname, score: c.score, you: c.you })) + ' — ' + esc(verdict) + '</div></div></div>';
    }

    if (r.mode === 'daily' && S.today && S.today.date === tk && S.today.repair) {
      html += '<div class="streak-row"><span>❄️ ' + esc(tpl('repairText', { n: S.today.repair.oldStreak })) + '</span>' +
        '<button class="btn small" data-action="repair">' + esc(t('repairBtn')) + '</button></div>';
    }

    html += '<button class="btn accent" data-action="dive-log">' + icon('dive') + esc(t('diveLogBtn')) + '</button>';

    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('resBreakdown')) + '</div><div class="breakdown">';
    r.items.forEach(function (it) {
      var item = findItem(it.kind, it.id);
      var bdScoreCls = it.pts >= 4 ? 'good' : (it.pts > 0 ? 'partial' : 'bad');
      html += '<div class="bd-row ' + bdScoreCls + '"><div class="bd-kind ' + it.kind + '">' + kindIcon(it.kind) + '</div>' +
        '<div class="bd-label">' + esc(itemTitle(it.kind, item)) + '</div>' +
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
      html += '<div class="btn-row"><button class="btn secondary" data-action="fun" data-v="1">' + esc(t('funYes')) + '</button>' +
        '<button class="btn secondary" data-action="fun" data-v="0">' + esc(t('funNo')) + '</button></div>';
    } else {
      html += '<div class="result-sub">' + (r.fun ? esc(t('funYes')) : esc(t('funNo'))) + '</div>';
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
    var seed = dv.date + ':' + dv.preset + ':' + (dv.blitz ? 'b' : 'n');
    var sim = L.simulateDive(mix, seed, 1500);
    var pct = L.percentileOf(dv.score, sim.scores);
    var hist = L.scoreHistogram(sim.scores, dv.max, 5);
    var maxCount = Math.max.apply(null, hist.map(function (b) { return b.count; })) || 1;

    var html = topbar();
    html += '<section class="card hero result-hero"><div class="eyebrow">' + esc(t('diveTitle')) + ' · ' + esc(resultEyebrow(dv)) + '</div>' +
      '<div class="score-ring dive" style="--p:' + pct + '"><div class="score-ring-in"><div class="result-score">' + pct + '<small>%</small></div></div></div>' +
      '<div class="result-sub dive-outscored">' + esc(tpl('outscored', { p: pct })) + '</div>' +
      '<div class="result-sub" style="margin-top:8px">' + dv.score + '/' + dv.max + ' · ' + esc(rankFor(dv.score)) + '</div>' +
      '</section>';
    // histogram
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('crowdHist')) + '</div><div class="hist">';
    hist.forEach(function (b) {
      var h = Math.max(4, Math.round(b.count / maxCount * 100));
      var active = dv.score >= b.lo && dv.score <= b.hi;
      html += '<div class="hist-col' + (active ? ' active' : '') + '"><div class="hist-n">' + b.count + '</div>' +
        '<div class="hist-bar" style="height:' + h + '%"></div><div class="hist-lbl">' + (b.lo === b.hi ? b.lo : b.lo + '–' + b.hi) + '</div></div>';
    });
    html += '</div><div class="fineprint" style="padding:6px 0 0">' + esc(t('diveSub')) + '</div></section>';

    // per-prompt
    dv.answers.forEach(function (a, i) {
      var item = findItem(a.kind, a.id);
      var kindCls = a.kind === 'mc' ? 'mc' : (a.kind === 'mag' ? 'mag' : 'rar');
      var kIcon = kindIcon(a.kind);
      var stat = sim.perIndex[i];
      html += '<section class="card tight dl-card"><div class="q-tags"><span class="chip ' + kindCls + '">' + kIcon + ' ' + esc(kindLabel(a.kind)) + '</span>' +
        '<span class="bd-pts" style="margin-left:auto">+' + a.pts + '/5</span></div>' +
        '<div class="dl-title">' + esc(itemTitle(a.kind, item)) + '</div>';
      if (a.kind === 'mc') {
        html += '<div class="dl-stat">' + esc(tpl('crowdMc', { p: stat.correctPct })) + '</div>' +
          '<div class="dl-you">' + esc(t('fbYourAnswer')) + ': ' + esc(a.timeout || a.chosen < 0 ? t('fbNoAnswer') : pick(item.options[a.chosen])) +
          (a.pts ? ' ✅' : ' ❌ ' + esc(pick(item.options[item.correct]))) + '</div>';
      } else if (a.kind === 'mag') {
        html += '<div class="dl-stat">' + esc(tpl('crowdMag', { p: stat.within2xPct })) + '</div>' +
          '<div class="dl-you">' + esc(t('fbActual')) + ': ' + esc(L.formatNumber(item.answer, S.lang) + ' ' + pick(item.unit)) +
          (a.guess != null ? ' · ' + esc(t('fbYourGuess').toLowerCase()) + ': ' + esc(magGuessDisplay(a, item, true)) : '') + '</div>';
      } else {
        var shares = L.rarityShares(item);
        var top = shares.slice(0, 6);
        if (a.matched) {
          html += '<div class="dl-stat">' + esc(tpl('crowdRar', { p: L.formatShare(L.rarityShareFor(item, a.matched), S.lang) })) + '</div>';
        } else {
          html += '<div class="dl-stat">' + esc(t('fbYourAnswer')) + ': ' + esc(a.text || t('fbNoAnswer')) + ' (+0)</div>';
        }
        // put the player's answer in the visible top list if it isn't there yet
        if (a.matched && !top.some(function (s) { return L.sameRarityAnswer(a.matched, s.answer); })) {
          var sh = L.rarityShareFor(item, a.matched);
          top = top.slice(0, 5).concat([{ answer: a.matched, share: sh }]);
        }
        html += '<div class="eyebrow" style="margin:8px 0 4px">' + esc(t('crowdTop')) + '</div><div class="shares">';
        top.forEach(function (s) {
          var isYou = L.sameRarityAnswer(a.matched, s.answer);
          var w = Math.max(4, Math.round(s.share / Math.max(1, top[0].share) * 100));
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

    // by mix (daily results)
    var by = { classic: [], naming: [] };
    S.history.forEach(function (h) {
      if (h.mode === 'daily' && by[h.mix]) by[h.mix].push(h);
      else if (h.mode === 'daily' && h.mix !== 'classic' && h.mix !== 'naming') { /* ignore */ }
    });
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('statsByMix')) + '</div>';
    var anyDaily = by.classic.length + by.naming.length > 0;
    if (!anyDaily) html += '<div class="result-sub">' + esc(t('statsNoData')) + '</div>';
    else {
      html += '<div class="trow thead mixrow"><span>' + esc(t('colMix')) + '</span><span>' + esc(t('colRuns')) + '</span><span>' + esc(t('colAvg')) + '</span><span>' + esc(t('colFun')) + '</span></div>';
      ['classic', 'naming'].forEach(function (mx) {
        var arr = by[mx];
        var avg = arr.length ? Math.round(arr.reduce(function (s, h) { return s + h.score; }, 0) / arr.length * 10) / 10 : null;
        var fv = arr.filter(function (h) { return h.fun != null; });
        var funPct = fv.length ? Math.round(100 * fv.filter(function (h) { return h.fun; }).length / fv.length) + '% (' + fv.length + ')' : '—';
        html += '<div class="trow mixrow"><span>' + esc(mixName(mx)) + '</span><span>' + arr.length + '</span><span>' + (avg == null ? '—' : avg + '/40') + '</span><span>' + esc(funPct) + '</span></div>';
      });
    }
    html += '</section>';

    // history
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('statsHistory')) + '</div>';
    var recent = S.history.slice(-12).reverse();
    if (!recent.length) html += '<div class="result-sub">' + esc(t('statsNoData')) + '</div>';
    else {
      html += '<div class="trow thead runrow"><span>' + esc(t('colDate')) + '</span><span>' + esc(t('colMode')) + '</span><span>' + esc(t('colScore')) + '</span><span>' + esc(t('colHints')) + '</span></div>';
      recent.forEach(function (h) {
        html += '<div class="trow runrow"><span>' + esc(h.date.slice(5)) + '</span><span>' + esc(t('mode_' + h.mode)) + ' · ' + esc(mixName(h.mix)) + '</span><span>' + h.score + '/' + h.max + '</span><span>' +
          (h.fun == null ? '—' : (h.fun ? '👍' : '👎')) + '</span></div>';
      });
    }
    html += '</section>';

    html += '<button class="btn" data-action="export">' + esc(t('exportData')) + '</button>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
    paintApp(html);
  }

  /* ---------------- modals ---------------- */
  function closeModal() {
    if (adTimer) { clearInterval(adTimer); adTimer = null; }
    chModal = null;
    authErrorRaw = '';
    document.getElementById('modal-root').innerHTML = '';
  }
  function openModal(inner) {
    document.getElementById('modal-root').innerHTML = '<div class="modal-backdrop" data-action="modal-close"><div class="modal" data-stop="1"><div class="sheet-handle"></div>' + inner + '</div></div>';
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
        '<button class="btn accent" data-action="sign-out">' + esc(t('signOut')) + '</button>' +
        '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
      return;
    }
    openModal('<h2>' + esc(t('signInTitle')) + '</h2>' +
      '<p>' + esc(t('accountSignedOutBody')) + '</p>' +
      '<div class="auth-local-note">' + icon('check') + '<span>' + esc(t('accountLocalNote')) + '</span></div>' +
      (authErrorRaw ? '<div class="auth-error" role="alert">' + esc(authErrorText()) + '</div>' : '') +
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
    var url = baseUrl() + '?ch=' + r.score + '&chdate=' + r.date + '&chmix=' + r.preset;
    var ids = (r.items || []).map(function (it) { return it.id; }).filter(Boolean);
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
        else { okBtn.disabled = false; okBtn.textContent = t('getHint'); }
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
    if (r.mode === 'daily' && S.today && S.today.date === r.date) S.today.fun = r.fun;
    for (var i = S.history.length - 1; i >= 0; i--) {
      var h = S.history[i];
      if (h.date === r.date && h.mode === r.mode && h.score === r.score && h.fun == null) { h.fun = r.fun; break; }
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
    startRun({ isDaily: false, preset: ch.mix, date: ch.date, mode: 'challenge', challenge: ch, customMix: ch.mixItems || null });
  }
  /* Best-effort remote copy of a suggestion (POST /api/suggestions). Local
     storage stays the source of truth when offline or unconfigured. */
  function sendSuggestionRemote(promptId, text) {
    try {
      var payload = JSON.stringify({ promptId: promptId, text: text, lang: S.lang, date: todayKey() });
      function post(token) {
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        try {
          var p = fetch('/api/suggestions', { method: 'POST', headers: headers, body: payload });
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (e) {}
      }
      if (AUTH && authReady && AUTH.isConfigured() && isSignedInClient() && typeof AUTH.getAccessToken === 'function') {
        Promise.resolve().then(function () { return AUTH.getAccessToken(); }).then(function (token) {
          post(token || null);
        }, function () { post(null); });
      } else {
        post(null);
      }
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

  /* ---------------- auth (Supabase Google login via auth.js) ---------------- */
  /* Loads /api/config and handles ?auth=callback without blocking the first
     render; any failure leaves the solo app fully usable and local-only. */
  function initAuth() {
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
    } catch (e) {}
    Promise.resolve().then(function () { return AUTH.loadConfig(); }).then(function (cfg) {
      if (!cfg || !cfg.authEnabled || !AUTH.isConfigured()) return null;
      authReady = true;
      var openModalEl = document.querySelector('#modal-root .modal');
      if (openModalEl && openModalEl.querySelector('.auth-unavailable-note')) openAccountModal();
      var href = '';
      try { href = location.href || ''; } catch (e) {}
      var hasCallback = /[?&](auth=callback|code=|error=)/.test(href) || /(?:^|[#&])(access_token|error)=/.test(location.hash || '');
      if (!hasCallback) { render(); return null; }
      return AUTH.handleCallback(href).then(function (result) {
        render();
        if (result && result.status === 'error') {
          authErrorRaw = String(result.error || 'error');
          openAccountModal();
          toast(t('authErrGeneric'));
        } else if (result && result.status === 'signed_in') {
          authErrorRaw = '';
          toast(t('authSignedInToast'));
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
  function render() {
    document.documentElement.lang = S.lang;
    if (view !== 'play') clearTimer();
    var renderKey = view + '|' + ((view === 'play' && run) ? run.idx : '') + '|' + (view === 'result' && resultView ? (resultView.mode + '|' + resultView.date) : '');
    var playPhaseKey = (view === 'play' && run) ? (run.idx + '|' + (run.answers[run.idx] ? 'a' : 'q')) : '';
    var transition = renderKey !== lastRenderKey;
    var answered = !transition && view === 'play' && !!playPhaseKey && playPhaseKey !== lastPlayPhaseKey && playPhaseKey.slice(-1) === 'a';
    if (transition) {
      lastRenderKey = renderKey;
      try { window.scrollTo(0, 0); } catch (e) {}
    }
    lastPlayPhaseKey = playPhaseKey;
    if (view === 'groups' && window.SaberGroups) {
      window.SaberGroups.render(groupRoute);
      groupRoute = null;
      return;
    }
    if (window.SaberGroups) window.SaberGroups.stop();
    if (view === 'play' && run) renderPlay();
    else if (view === 'result' && resultView) renderResult();
    else if (view === 'divelog' && diveView) renderDiveLog();
    else if (view === 'stats') renderStats();
    else { view = 'home'; renderHome(); }
    // Entrance animations only on real screen/question transitions; in-question
    // repaints (hint, validation, fun vote, language switch) stay rock steady.
    var app = $app();
    if (app) {
      app.classList.remove('enter', 'answered');
      if (transition) { void app.offsetWidth; app.classList.add('enter'); }
      else if (answered) { void app.offsetWidth; app.classList.add('answered'); }
    }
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
      if (next !== S.lang) { S.lang = next; saveState(); render(); }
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
    if (a === 'mix') { S.mix = L.presetOf(el.getAttribute('data-mix')); saveState(); render(); return; }
    if (a === 'start-daily') { startRun({ isDaily: true, preset: S.mix, date: todayKey(), mode: 'daily' }); return; }
    if (a === 'start-practice') { startRun({ randomMix: true, preset: S.mix, mode: 'practice' }); return; }
    if (a === 'start-blitz') { startRun({ randomMix: true, preset: S.mix, mode: 'blitz', blitz: true }); return; }
    if (a === 'archive') {
      var d = el.getAttribute('data-date');
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) startRun({ isDaily: false, preset: 'classic', date: d, mode: 'archive', archive: { date: d } });
      return;
    }
    if (a === 'accept-challenge') { onAcceptChallenge(); return; }
    if (a === 'dismiss-challenge') { dismissedChallenge = true; render(); return; }
    if (a === 'see-result') {
      if (S.today && S.today.date === todayKey()) {
        resultView = { isDaily: true, mode: 'daily', date: S.today.date, preset: S.today.preset, score: S.today.score, max: S.today.max,
          marks: S.today.marks, items: S.today.items, answers: S.today.answers || [], fun: S.today.fun == null ? null : S.today.fun, challenge: null };
        view = 'result'; render();
      }
      return;
    }
    if (a === 'mc') { submitMC(Number(el.getAttribute('data-idx'))); return; }
    if (a === 'skip') { submitRarity(null); return; }
    if (a === 'next') { onNext(); return; }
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
    if (ev.target && ev.target.id === 'mag-form') { ev.preventDefault(); submitMag(); }
    else if (ev.target && ev.target.id === 'rar-form') {
      ev.preventDefault();
      var inp = document.getElementById('rar-input');
      submitRarity(inp ? inp.value : '');
    }
  });

  document.addEventListener('change', function (ev) {
    if (ev.target && ev.target.id === 'mag-unit' && run) {
      run._draftUnit = ev.target.value;
      updateMagHint();
    }
  });

  document.addEventListener('input', function (ev) {
    if (ev.target && ev.target.id === 'mag-input' && run) {
      run._draftMag = ev.target.value;
      updateMagHint();
    }
    if (ev.target && ev.target.id === 'rar-input' && run) run._draftRar = ev.target.value;
    if (ev.target && ev.target.id === 'ch-name' && chModal) {
      var link = document.getElementById('ch-link');
      if (link) link.textContent = challengeLink(ev.target.value.trim());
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

  // Optional Supabase auth: never blocks the first render; hides the account
  // pill entirely when /api/config reports auth disabled.
  initAuth();
})();
