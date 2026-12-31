/* Saber — Groups & live sessions (client module, loaded after app.js).
   Talks to /api/groups on the Saber server (src/server.js + src/groups.js).
   Polling keeps every player in sync; scoring is authoritative on the server. */
(function () {
  'use strict';

  var UI = window.SaberUI;
  var L = window.SaberLogic;
  var D = window.SABER_DATA;
  if (!UI || !L || !D) return;

  var MEM_KEY = 'saber.groups.v1';
  var POLL_MS = 1500;
  var TIER = { 2: 'tier2', 3: 'tier3', 4: 'tier4', 5: 'tier5' };

  function t(k) { return UI.t(k); }
  function tpl(k, v) { return UI.tpl(k, v); }
  function pick(o) { return UI.pick(o); }
  function esc(s) { return UI.esc(s); }
  function icon(n, c) { return UI.icon(n, c); }
  function lang() { return UI.lang(); }

  var G = {
    code: null, pid: null, name: '',
    data: null, _sig: '', forceMenu: false, _paintKey: '',
    busy: false, error: '', reconnecting: false,
    pollTimer: null, pollInFlight: false,
    tab: 'create', pendingCode: '',
    draft: { groupName: '', yourName: '', code: '', joinName: '', preset: 'classic', mag: '', unit: '', rar: '', submittedName: '' },
    formError: '', submitted: null
  };

  /* ---------------- storage ---------------- */
  function loadMem() {
    try { var a = JSON.parse(localStorage.getItem(MEM_KEY) || '{}'); return a && typeof a === 'object' ? a : {}; } catch (e) { return {}; }
  }
  function saveMem(m) { try { localStorage.setItem(MEM_KEY, JSON.stringify(m)); } catch (e) {} }

  function normalizeCode(s) {
    return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }
  function inviteUrl() {
    var base = UI.baseUrl() || (location.origin + location.pathname);
    return base + '?group=' + encodeURIComponent(G.code || '');
  }
  function pushGroupParam(code) {
    try {
      var url = new URL(location.href);
      url.searchParams.set('group', code);
      url.searchParams.delete('reset');
      history.replaceState(null, '', url.pathname + '?' + url.searchParams.toString() + url.hash);
    } catch (e) {}
  }
  function clearGroupParam() {
    try {
      var url = new URL(location.href);
      url.searchParams.delete('group');
      var qs = url.searchParams.toString();
      history.replaceState(null, '', url.pathname + (qs ? '?' + qs : '') + url.hash);
    } catch (e) {}
  }

  /* ---------------- api ---------------- */
  function api(method, path, body) {
    var opts = { method: method, headers: {} };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    var timer = null;
    if (typeof AbortController !== 'undefined') {
      var ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { ctrl.abort(); }, 10000);
    }
    function done(err) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (err) throw err;
    }
    return fetch(path, opts).then(function (res) {
      done();
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok) {
          var err = new Error(json.error || ('http_' + res.status));
          err.code = json.error || ('http_' + res.status);
          throw err;
        }
        return json;
      });
    }, function (err) { done(err); });
  }
  function errorMsg(err, joining) {
    var c = err && err.code;
    if (!c) return 'gUnavailable'; // fetch/network failure — no server response at all
    if (c === 'not_found') return joining ? 'gCodeNotFound' : 'gGroupGone';
    if (c === 'name_required') return 'gErrName';
    if (c === 'group_name_required') return 'gErrGroupName';
    if (c === 'group_full') return 'gErrFull';
    if (c === 'session_active') return 'gErrActive';
    if (c === 'invalid_code') return 'gErrCode';
    if (err instanceof TypeError) return 'gUnavailable';
    return 'gErrGeneric';
  }

  /* ---------------- content helpers ---------------- */
  function findItem(kind, id) {
    var bank = kind === 'mc' ? D.mc : (kind === 'mag' ? D.magnitude : D.rarity);
    for (var i = 0; i < bank.length; i++) if (bank[i].id === id) return bank[i];
    return null;
  }
  function kindLabel(kind) { return t(kind === 'mc' ? 'kind_mc' : (kind === 'mag' ? 'kind_mag' : 'kind_rarity')); }
  function questionTitle(ref) {
    var item = findItem(ref.kind, ref.id);
    if (!item) return '';
    var s = ref.kind === 'rarity' ? pick(item.prompt) : pick(item.question);
    return s.length > 70 ? s.slice(0, 69) + '…' : s;
  }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] ? parts[0].charAt(0) : '?') + (parts[1] ? parts[1].charAt(0) : '')).toUpperCase();
  }
  function avatar(name, cls) {
    return '<span class="g-avatar' + (cls ? ' ' + cls : '') + '">' + esc(initials(name)) + '</span>';
  }
  function localizedAnswerText(item, matchedEn) {
    for (var i = 0; i < item.answers.length; i++) if (item.answers[i].en === matchedEn) return pick(item.answers[i]);
    return matchedEn;
  }
  function answerTier(item, matchedEn) {
    for (var i = 0; i < item.answers.length; i++) if (item.answers[i].en === matchedEn) return item.answers[i].tier;
    return 2;
  }
  function magUnitText(unitId, item) {
    if (unitId && L.unitInfo(unitId)) return L.unitLabel(unitId, lang());
    return item ? pick(item.unit) : '';
  }
  function currentMagUnit(item) {
    var units = L.unitsForItem(item);
    if (!units.length) return null;
    if (G.draft.unit && units.indexOf(G.draft.unit) !== -1) return G.draft.unit;
    var base = L.itemBaseUnit(item);
    return (base && units.indexOf(base) !== -1) ? base : units[0];
  }
  function magEquivText(raw, unitId, item) {
    if (!item || !unitId) return '';
    var base = L.itemBaseUnit(item);
    if (!base || unitId === base) return '';
    var n = L.parseNumber(raw, lang());
    if (!isFinite(n) || n <= 0) return '';
    var val = L.convertToItemUnit(n, unitId, item);
    if (!isFinite(val) || val <= 0) return '';
    return tpl('magEquiv', { value: L.formatNumber(val, lang()), unit: magUnitText(base, item) });
  }
  function magGuessDisplay(r, item, withEquiv) {
    if (!r || r.guess == null) return t('gNoAnswer');
    var base = L.itemBaseUnit(item);
    var entered = r.entered != null ? r.entered : r.guess;
    var unitId = r.unitId || null;
    var displayUnit = (unitId && unitId !== base) ? magUnitText(unitId, item) : (item ? pick(item.unit) : magUnitText(unitId, item));
    var txt = L.formatNumber(entered, lang()) + (displayUnit ? ' ' + displayUnit : '');
    if (withEquiv && base && unitId && unitId !== base) {
      txt += ' (' + tpl('magEquiv', { value: L.formatNumber(r.guess, lang()), unit: magUnitText(base, item) }) + ')';
    }
    return txt;
  }
  function updateMagHint() {
    if (!G.data || !G.data.session) return;
    var s = G.data.session;
    if (s.phase !== 'answer') return;
    var ref = s.items[s.qIndex];
    if (!ref || ref.kind !== 'mag') return;
    var item = findItem(ref.kind, ref.id);
    if (!item) return;
    var el = document.getElementById('g-mag-equiv');
    var inp = document.getElementById('g-mag-input');
    var sel = document.getElementById('g-mag-unit');
    if (!el || !inp || !sel) return;
    var text = magEquivText(inp.value, sel.value, item);
    if (el.textContent !== text) el.textContent = text;
  }
  function syncMagControls() {
    if (!G.data || !G.data.session) return;
    var s = G.data.session;
    if (s.phase !== 'answer') return;
    var ref = s.items[s.qIndex];
    if (!ref || ref.kind !== 'mag') return;
    var item = findItem(ref.kind, ref.id);
    if (!item) return;
    var sel = document.getElementById('g-mag-unit');
    var want = currentMagUnit(item);
    if (sel && want && sel.value !== want) sel.value = want;
    updateMagHint();
  }
  function playerAnswerText(kind, item, r) {
    if (!r) return t('gNoAnswer');
    if (kind === 'mc') return (r.chosen == null || r.chosen < 0) ? t('gNoAnswer') : pick(item.options[r.chosen]);
    if (kind === 'mag') return magGuessDisplay(r, item, true);
    if (r.skipped) return t('gNoAnswer');
    if (r.matched) return localizedAnswerText(item, r.matched);
    return r.text ? r.text + ' — ' + t('fbNotListed') : t('gNoAnswer');
  }

  /* ---------------- polling ---------------- */
  function stopPolling() {
    if (G.pollTimer) { clearInterval(G.pollTimer); G.pollTimer = null; }
    G.pollInFlight = false;
  }
  function adoptGroup(group) {
    var prev = G.data, ps = prev && prev.session, ns = group && group.session;
    if (ns && (!ps || ps.id !== ns.id || ps.qIndex !== ns.qIndex)) {
      G.draft.mag = ''; G.draft.unit = ''; G.draft.rar = ''; G.formError = ''; G.submitted = null;
    }
    G.data = group;
    if (G.code && group) {
      var mem = loadMem();
      if (mem[G.code]) {
        mem[G.code].groupName = group.name;
        var me = group.players.filter(function (p) { return p.id === group.selfId; })[0];
        if (me) mem[G.code].name = me.name;
        saveMem(mem);
      }
    }
  }
  function adoptFull(group) {
    adoptGroup(group);
    G._sig = JSON.stringify(group);
    G.busy = false; G.formError = ''; G.error = '';
    paint();
  }
  function pollNow() {
    if (!G.code || !G.pid || G.pollInFlight || G.forceMenu) return;
    var codeAtStart = G.code;
    G.pollInFlight = true;
    api('GET', '/api/groups/' + codeAtStart + '?pid=' + encodeURIComponent(G.pid))
      .then(function (res) {
        G.pollInFlight = false;
        if (G.code !== codeAtStart || G.forceMenu) return;
        if (G.data && res.group.updatedAt < G.data.updatedAt) return;
        var wasReconnecting = G.reconnecting;
        G.reconnecting = false;
        if (G.formError === 'gUnavailable') G.formError = '';
        if (G.error === 'gUnavailable') G.error = '';
        var sig = JSON.stringify(res.group);
        if (sig !== G._sig || !G.data || wasReconnecting) { adoptGroup(res.group); G._sig = sig; paint(); }
      })
      .catch(function (err) {
        G.pollInFlight = false;
        if (G.code !== codeAtStart || G.forceMenu) return;
        if (err && err.code === 'not_found') {
          var mem = loadMem();
          delete mem[G.code]; saveMem(mem);
          stopPolling();
          G.code = null; G.pid = null; G.data = null; G._sig = '';
          G.error = 'gGroupGone';
          clearGroupParam();
          paint();
          return;
        }
        if (!G.reconnecting) { G.reconnecting = true; paint(); }
      });
  }
  function syncPolling() {
    var should = !!(G.code && G.pid && !G.forceMenu);
    if (should && !G.pollTimer) {
      G.pollTimer = setInterval(pollNow, POLL_MS);
      pollNow();
    } else if (!should) {
      stopPolling();
    }
  }

  /* ---------------- paint ---------------- */
  function paint() {
    var app = document.getElementById('app');
    if (!app) return;
    var active = document.activeElement;
    var focusId = active && active.id && app.contains(active) ? active.id : null;
    var selStart = null, selEnd = null;
    if (focusId) { try { selStart = active.selectionStart; selEnd = active.selectionEnd; } catch (e) {} }

    var html, paintKey;
    if (G.code && G.pid && !G.forceMenu) {
      if (!G.data) { html = roomLoadingHtml(); paintKey = 'loading:' + G.code; }
      else {
        html = roomHtml();
        var ss = G.data.session;
        paintKey = 'room:' + G.data.code + ':' + (ss ? (ss.id + ':' + ss.phase + ':' + ss.qIndex) : 'lobby');
      }
    } else {
      html = menuHtml();
      paintKey = 'menu';
    }
    // Reset scroll only on real screen/question/phase transitions; poll updates
    // morph the existing DOM in place so inputs, scroll and animations stay put.
    var transition = paintKey !== G._paintKey;
    if (transition) {
      G._paintKey = paintKey;
      try { window.scrollTo(0, 0); } catch (e) {}
    }
    if (UI.morph) UI.morph(html); else app.innerHTML = html;
    app.classList.remove('enter', 'answered');
    if (transition) { void app.offsetWidth; app.classList.add('enter'); }

    if (focusId && document.activeElement !== document.getElementById(focusId)) {
      var el = document.getElementById(focusId);
      if (el) {
        try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
        try { if (selStart != null && el.setSelectionRange) el.setSelectionRange(selStart, selEnd); } catch (e3) {}
      }
    }
    syncMagControls();
  }

  /* ---------------- menu ---------------- */
  function errorBox(msg) {
    return '<div class="g-error" role="alert">' + icon('x') + '<span>' + esc(msg) + '</span></div>';
  }

  function menuHtml() {
    var tab = G.tab === 'join' ? 'join' : 'create';
    var html = UI.topbar();
    html += '<section class="card g-menu-hero">' +
      '<div class="eyebrow">' + esc(t('gEyebrow')) + '</div>' +
      '<h1 class="g-title">' + esc(t('gTitle')) + '</h1>' +
      '<p class="g-sub">' + esc(t('gSub')) + '</p>' +
      '<div class="mix-chips"><span class="chip rar">' + icon('users') + esc(t('gPlayers')) + '</span>' +
      '<span class="chip mc">' + icon('quiz') + esc(tpl('gRounds', { n: 8 })) + '</span>' +
      '<span class="chip gold">' + icon('trophy') + esc(t('gLeaderboard')) + '</span></div>' +
      '</section>';
    if (G.error) html += errorBox(t(G.error));

    html += '<section class="card tight g-panel">' +
      '<div class="seg g-tabs" role="tablist">' +
      '<button class="seg-btn' + (tab === 'create' ? ' active' : '') + '" data-g="tab" data-tab="create"><span class="seg-t">' + esc(t('gCreateTab')) + '</span></button>' +
      '<button class="seg-btn' + (tab === 'join' ? ' active' : '') + '" data-g="tab" data-tab="join"><span class="seg-t">' + esc(t('gJoinTab')) + '</span></button>' +
      '</div>';

    if (tab === 'create') {
      html += '<form id="g-create-form" class="g-form" autocomplete="off" novalidate>' +
        '<label class="g-label" for="g-group-name">' + esc(t('gGroupName')) + '</label>' +
        '<input id="g-group-name" class="modal-input" type="text" maxlength="48" placeholder="' + esc(t('gGroupNamePh')) + '" value="' + esc(G.draft.groupName) + '">' +
        '<label class="g-label" for="g-your-name">' + esc(t('gYourName')) + '</label>' +
        '<input id="g-your-name" class="modal-input" type="text" maxlength="24" autocomplete="given-name" placeholder="' + esc(t('gYourNamePh')) + '" value="' + esc(G.draft.yourName) + '">' +
        '<button class="btn accent g-submit" type="submit"' + (G.busy ? ' disabled' : '') + '>' + icon('users') + esc(t(G.busy ? 'gStarting' : 'gCreateBtn')) + '</button>' +
        '</form>';
    } else {
      if (G.pendingCode) html += '<div class="g-invite-note">' + icon('users') + '<span>' + esc(t('gInviteNote')) + '</span></div>';
      html += '<form id="g-join-form" class="g-form" autocomplete="off" novalidate>' +
        '<label class="g-label" for="g-join-code">' + esc(t('gCode')) + '</label>' +
        '<input id="g-join-code" class="modal-input g-code-input" type="text" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="' + esc(t('gCodePh')) + '" value="' + esc(G.draft.code) + '">' +
        '<label class="g-label" for="g-join-name">' + esc(t('gYourName')) + '</label>' +
        '<input id="g-join-name" class="modal-input" type="text" maxlength="24" autocomplete="given-name" placeholder="' + esc(t('gYourNamePh')) + '" value="' + esc(G.draft.joinName) + '">' +
        '<button class="btn accent g-submit" type="submit"' + (G.busy ? ' disabled' : '') + '>' + icon('play') + esc(t('gJoinBtn')) + '</button>' +
        '</form>';
    }
    html += '</section>';

    // Recent groups on this device
    var mem = loadMem();
    var recents = Object.keys(mem).map(function (code) {
      return { code: code, name: mem[code].groupName || code, at: mem[code].at || 0 };
    }).sort(function (a, b) { return b.at - a.at; }).slice(0, 5);
    if (recents.length) {
      html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('gRecent')) + '</div><div class="arch">';
      recents.forEach(function (r) {
        html += '<div class="arch-row"><div class="arch-day g-arch-code">' + esc(r.code.slice(0, 3)) + '</div>' +
          '<div class="arch-info"><b>' + esc(r.name) + '</b><span>' + esc(t('gCode')) + ' · ' + esc(r.code) + '</span></div>' +
          '<button class="btn small secondary" data-g="open-recent" data-code="' + esc(r.code) + '">' + esc(t('gOpen')) + '</button></div>';
      });
      html += '</div></section>';
    }

    html += '<section class="card"><div class="eyebrow" style="margin-bottom:10px">' + esc(t('gHowTitle')) + '</div><div class="how">' +
      '<div class="how-row"><div class="how-icon mc">' + icon('users') + '</div><div><b>' + esc(t('gHow1t')) + '</b><span>' + esc(t('gHow1d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon mag">' + icon('bolt') + '</div><div><b>' + esc(t('gHow2t')) + '</b><span>' + esc(t('gHow2d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon rar">' + icon('trophy') + '</div><div><b>' + esc(t('gHow3t')) + '</b><span>' + esc(t('gHow3d')) + '</span></div></div>' +
      '</div></section>';

    html += '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
    return html;
  }

  function roomLoadingHtml() {
    var html = UI.topbar('<button class="pill-btn round" data-action="home" aria-label="' + esc(t('home')) + '">' + icon('x') + '</button>');
    html += '<section class="card g-loading-card">' +
      (G.reconnecting
        ? '<div class="g-load-ico err">' + icon('x') + '</div><p>' + esc(t('gUnavailable')) + '</p>' +
          '<button class="btn secondary" data-g="retry">' + icon('refresh') + esc(t('gRetry')) + '</button>'
        : '<div class="g-spinner" aria-hidden="true"></div><p>' + esc(t('gLoading')) + '</p>') +
      '</section>';
    return html;
  }

  /* ---------------- room ---------------- */
  function roomHtml() {
    var g = G.data;
    var s = g.session;
    var html = UI.topbar('<button class="pill-btn round" data-action="home" aria-label="' + esc(t('home')) + '">' + icon('x') + '</button>');
    if (G.reconnecting) html += '<div class="g-reconnect">' + icon('refresh') + '<span>' + esc(t('gReconnect')) + '</span></div>';
    if (G.formError || G.error) html += errorBox(t(G.formError || G.error));
    if (s && (s.phase === 'answer' || s.phase === 'reveal')) {
      return html + sessionHtml(g, s);
    }
    html += groupHeaderCard(g, s);
    if (s && s.phase === 'done') {
      html += doneHtml(g, s);
    } else {
      html += playersCard(g);
      html += lobbyControlsHtml(g);
    }
    return html;
  }

  function groupHeaderCard(g, s) {
    var live = s && (s.phase === 'answer' || s.phase === 'reveal');
    return '<section class="card g-head-card">' +
      '<div class="g-head-top"><div class="eyebrow">' + esc(t('gEyebrow')) + '</div>' +
      (live ? '<span class="g-live"><i></i>' + esc(t('gLive')) + '</span>' : '') + '</div>' +
      '<h1 class="g-title">' + esc(g.name) + '</h1>' +
      '<div class="g-code-row"><div class="g-code-box"><small>' + esc(t('gCode')) + '</small><b>' + esc(g.code) + '</b></div>' +
      '<div class="g-code-actions">' +
      '<button class="btn small secondary" data-g="copy-code">' + icon('edit') + esc(t('gCopyCode')) + '</button>' +
      '<button class="btn small secondary" data-g="copy-link">' + icon('share') + esc(t('gCopyLink')) + '</button>' +
      '</div></div>' +
      '<div class="g-head-meta">' +
      (g.isHost ? '<span class="chip gold">' + icon('star') + esc(t('gHostTag')) + '</span>' : '') +
      '<span class="chip plain">' + icon('users') + esc(tpl(g.players.length === 1 ? 'gPlayersOne' : 'gPlayersN', { n: g.players.length })) + '</span>' +
      '<span class="chip plain">' + icon('quiz') + esc(tpl('gRounds', { n: 8 })) + '</span>' +
      '</div></section>';
  }

  function playersCard(g) {
    var html = '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('gPlayers')) + ' · ' + g.players.length + '</div><div class="g-players">';
    g.players.forEach(function (p) {
      var you = p.id === g.selfId;
      html += '<div class="g-player' + (you ? ' you' : '') + '">' + avatar(p.name) +
        '<span class="g-pname">' + esc(p.name) + (you ? ' <small>(' + esc(t('gYou')) + ')</small>' : '') + '</span>' +
        (p.isHost ? '<span class="g-crown" title="' + esc(t('gHost')) + '">' + icon('star') + '</span>' : '') +
        '</div>';
    });
    html += '</div></section>';
    return html;
  }

  function presetBtn(preset, active) {
    var counts = L.PRESETS[preset].counts;
    return '<button class="seg-btn' + (active === preset ? ' active' : '') + '" data-g="preset" data-preset="' + preset + '">' +
      '<span class="seg-t">' + esc(t('mixName_' + preset)) + '</span>' +
      '<span class="seg-s">' + counts.mc + ' · ' + counts.mag + ' · ' + counts.rarity + '</span></button>';
  }

  function lobbyControlsHtml(g) {
    var html = '';
    if (g.isHost) {
      var preset = G.draft.preset || g.preset || 'classic';
      html += '<section class="card tight g-host-panel">' +
        '<div class="eyebrow" style="margin-bottom:8px">' + esc(t('gHostControls')) + '</div>' +
        '<div class="g-label">' + esc(t('gMixLabel')) + '</div>' +
        '<div class="seg g-mix-seg" role="group">' + presetBtn('classic', preset) + presetBtn('naming', preset) + '</div>' +
        '<button class="btn accent g-start-btn" data-g="start"' + (G.busy ? ' disabled' : '') + '>' + icon('bolt') + esc(t(G.busy ? 'gStarting' : 'gStart')) + '</button>' +
        '<div class="fineprint" style="text-align:left;padding-top:8px">' + esc(t('gHostHint')) + '</div>' +
        '</section>';
    } else {
      html += '<section class="card tight g-waiting"><span class="g-wait-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>' + esc(t('gWaitingHost')) + '</span></section>';
    }
    html += '<div class="g-room-footer"><button class="text-link" data-g="leave">' + esc(t('gLeave')) + '</button></div>';
    return html;
  }

  /* ---------------- live session ---------------- */
  function sessionHtml(g, s) {
    var qi = s.qIndex, total = s.total;
    var ref = s.items[qi];
    var item = findItem(ref.kind, ref.id);
    if (!item) return '<section class="card"><p>' + esc(t('gErrGeneric')) + '</p></section>';
    var kind = ref.kind;
    var reveal = s.phase === 'reveal';
    var myId = g.selfId;
    var scope = (reveal && s.results && s.results[qi]) ? s.results[qi] : {};
    var answeredIds = s.answeredIds || [];
    var myDone = (myId && answeredIds.indexOf(myId) !== -1) ||
      !!(G.submitted && G.submitted.sessionId === s.id && G.submitted.qi === qi);
    var myRes = reveal ? (scope[myId] || null) : null;
    var answeredCount = reveal ? Object.keys(scope).length : answeredIds.length;

    var steps = '';
    for (var i = 0; i < total; i++) {
      var cls = 'pdot' + (i < qi || (reveal && i === qi) ? ' done' : '') +
        (i === qi ? (reveal ? ' current done' : ' current') : '');
      steps += '<i class="' + cls + '"></i>';
    }
    var kindCls = kind === 'mc' ? 'mc' : (kind === 'mag' ? 'mag' : 'rar');
    var html = '<div class="play-top"><span class="progress-meta">' + esc(tpl('gQuestion', { i: qi + 1, n: total })) + '</span>' +
      '<span class="g-live"><i></i>' + esc(t('gLive')) + '</span></div>' +
      '<div class="steps">' + steps + '</div>';

    html += '<section class="card q-card q-' + kindCls + '">' +
      '<div class="q-tags"><span class="chip ' + kindCls + '">' + UI.kindIcon(kind) + ' ' + esc(kindLabel(kind)) + '</span>' +
      '<span class="chip plain">' + esc(UI.categoryLabel(item.category)) + '</span>' +
      '<span class="chip plain g-group-chip">' + esc(g.name) + '</span></div>' +
      '<h2 class="q-text">' + esc(kind === 'rarity' ? pick(item.prompt) : pick(item.question)) + '</h2>';

    if (!reveal) {
      /* ----- answer phase ----- */
      if (myDone) {
        html += '<div class="g-locked">' + icon('check') + '<div><b>' + esc(t('gLocked')) + '</b>' +
          '<small>' + esc(tpl('gAnswered', { n: answeredCount, total: g.players.length })) + '</small></div></div>';
      } else if (kind === 'mc') {
        html += '<div class="options q-stagger">';
        for (var k = 0; k < item.options.length; k++) {
          html += '<button class="opt" data-g="mc" data-idx="' + k + '"><span class="key">' + 'ABCD'[k] + '</span><span>' + esc(pick(item.options[k])) + '</span></button>';
        }
        html += '</div>';
      } else if (kind === 'mag') {
        var magUnits = L.unitsForItem(item);
        var magUnit = currentMagUnit(item);
        var magInputHtml = '<input id="g-mag-input" inputmode="decimal" autocomplete="off" placeholder="' + esc(t('phMag')) + '" value="' +
          esc(G.draft.mag) + '" aria-label="' + esc(t('fbYourGuess')) + '"' +
          (magUnits.length ? ' aria-describedby="g-mag-equiv"' : '') + '>';
        var magRowHtml;
        if (magUnits.length) {
          var magOpts = '';
          for (var mu = 0; mu < magUnits.length; mu++) {
            var magUid = magUnits[mu];
            magOpts += '<option value="' + esc(magUid) + '"' + (magUid === magUnit ? ' selected' : '') + '>' +
              esc(magUnitText(magUid, item)) + '</option>';
          }
          magRowHtml = '<div class="input-row"><div class="input-wrap no-unit-pill">' + magInputHtml + '</div>' +
            '<span class="unit-select-wrap"><select id="g-mag-unit" class="unit-select" aria-label="' + esc(t('unitAria')) + '">' +
            magOpts + '</select></span></div>' +
            '<div class="mag-equiv" id="g-mag-equiv" aria-live="polite">' + esc(magEquivText(G.draft.mag || '', magUnit, item)) + '</div>';
        } else {
          magRowHtml = '<div class="input-row"><div class="input-wrap">' + magInputHtml +
            '<span class="input-unit">' + esc(pick(item.unit)) + '</span></div></div>';
        }
        html += '<p class="q-sub">' + esc(t('qSubMag')) + '</p>' +
          '<form id="g-mag-form" autocomplete="off" novalidate>' + magRowHtml +
          '<div class="form-error">' + esc(G.formError ? t(G.formError) : '') + '</div>' +
          '<button class="btn" type="submit"' + (G.busy ? ' disabled' : '') + '>' + esc(t('gSubmit')) + '</button></form>';
      } else {
        html += '<p class="q-sub">' + esc(t('qSubRar')) + '</p>' +
          '<form id="g-rar-form" autocomplete="off" novalidate><div class="input-wrap text">' +
          '<input id="g-rar-input" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="' + esc(t('phRar')) + '" value="' + esc(G.draft.rar) + '"></div>' +
          '<div class="form-error">' + esc(G.formError ? t(G.formError) : '') + '</div>' +
          '<button class="btn" type="submit"' + (G.busy ? ' disabled' : '') + '>' + esc(t('gSubmit')) + '</button>' +
          '<button class="text-link" type="button" data-g="skip-rar" style="width:100%">' + esc(t('gSkip')) + '</button></form>';
      }
      html += '<div class="g-answered-strip">';
      g.players.forEach(function (p) {
        var done = (myDone && p.id === myId) || answeredIds.indexOf(p.id) !== -1;
        html += '<span class="g-pchip' + (done ? ' done' : '') + (p.id === myId ? ' you' : '') + '">' +
          (done ? icon('check') : '<i></i>') + esc(p.name) + '</span>';
      });
      html += '</div><div class="g-count-note">' + esc(tpl('gAnswered', { n: answeredCount, total: g.players.length })) + '</div>';
      if (g.isHost) {
        html += '<button class="btn ' + (myDone ? 'accent' : 'secondary') + ' g-reveal-btn" data-g="reveal"' + (G.busy ? ' disabled' : '') + '>' +
          icon('play') + esc(t('gReveal')) + '</button>' +
          '<div class="fineprint" style="text-align:left;padding-top:0">' + esc(t('gHostHint')) + '</div>';
      }
    } else {
      /* ----- reveal phase ----- */
      var pts = myRes ? myRes.pts : 0;
      var badgeCls = pts >= 4 ? 'good' : (pts > 0 ? 'partial' : 'bad');
      var badgeTxt = myRes ? (pts >= 4 ? t('fbNailed') : (pts > 0 ? (kind === 'rarity' ? t('fbValidRarity') : t('fbClose')) : t('fbMissed'))) : t('fbNoAnswer');
      var badgeIcon = pts >= 4 ? 'check' : (pts > 0 ? 'estimate' : 'x');
      html += '<div class="fb">' +
        '<div class="fb-head"><span class="fb-badge ' + badgeCls + '">' + icon(badgeIcon) + esc(badgeTxt) + '</span>' +
        '<span class="fb-pts">+' + pts + '<small>/5</small></span></div>';

      if (kind === 'mc') {
        html += '<div class="options" role="group">';
        for (var k2 = 0; k2 < item.options.length; k2++) {
          var c2 = 'opt';
          if (k2 === item.correct) c2 += ' correct';
          else if (myRes && myRes.chosen === k2) c2 += ' wrong';
          html += '<div class="' + c2 + '" aria-disabled="true"><span class="key">' + 'ABCD'[k2] + '</span><span>' + esc(pick(item.options[k2])) + '</span></div>';
        }
        html += '</div>';
        html += '<div class="fb-answer"><small>' + esc(t('gCorrect')) + '</small>' + esc(pick(item.options[item.correct])) + '</div>';
      } else if (kind === 'mag') {
        html += '<div class="fb-answer"><small>' + esc(t('gCorrect')) + '</small>' + esc(L.formatNumber(item.answer, lang()) + ' ' + pick(item.unit)) + '</div>';
        if (myRes && myRes.guess != null) {
          var ff = L.magFactor(myRes.guess, item.answer);
          html += '<div class="fb-answer"><small>' + esc(t('fbYourGuess')) + '</small>' +
            esc(magGuessDisplay(myRes, item, true)) + ' · ' + esc(tpl('fbOffBy', { f: L.formatNumber(ff, lang()) })) + '</div>';
        } else {
          html += '<div class="fb-answer"><small>' + esc(t('fbYourGuess')) + '</small>' + esc(t('gNoAnswer')) + '</div>';
        }
      } else {
        var mineTxt = myRes && myRes.matched ? localizedAnswerText(item, myRes.matched)
          : (myRes && myRes.text ? myRes.text + ' — ' + t('fbNotListed') : t('gNoAnswer'));
        html += '<div class="fb-answer"><small>' + esc(t('gYourAnswer')) + '</small>' + esc(mineTxt) +
          (myRes && myRes.matched ? ' — ' + esc(t(TIER[answerTier(item, myRes.matched)])) : '') + '</div>';
        html += '<div class="answers-cloud">' + item.answers.slice().sort(function (a, b) { return b.tier - a.tier; }).slice(0, 6).map(function (a) {
          return '<span class="ans-chip' + (a.tier === 5 ? ' s5' : '') + (myRes && myRes.matched === a.en ? ' you' : '') + '">' + esc(pick(a)) + ' +' + a.tier + '</span>';
        }).join('') + '</div>';
      }

      html += '<div class="g-results"><div class="eyebrow" style="margin-bottom:6px">' + esc(t('gPlayers')) + ' · ' +
        esc(tpl('gAnswered', { n: Object.keys(scope).length, total: g.players.length })) + '</div>';
      var ordered = g.players.slice().sort(function (a, b) {
        var pa = scope[a.id] ? scope[a.id].pts : -1, pb = scope[b.id] ? scope[b.id].pts : -1;
        return pb - pa || a.name.localeCompare(b.name);
      });
      ordered.forEach(function (p) {
        var r = scope[p.id];
        var rowPts = r ? r.pts : 0;
        html += '<div class="g-result-row' + (p.id === myId ? ' you' : '') + '">' + avatar(p.name) +
          '<div class="g-result-main"><b>' + esc(p.name) + (p.id === myId ? ' <small>(' + esc(t('gYou')) + ')</small>' : '') + '</b>' +
          '<span>' + esc(playerAnswerText(kind, item, r)) + '</span></div>' +
          '<div class="g-result-pts">+' + rowPts + '</div></div>';
      });
      html += '</div>';
      if (g.isHost) {
        var last = qi + 1 >= total;
        html += '<button class="btn accent" data-g="next"' + (G.busy ? ' disabled' : '') + '>' + esc(t(last ? 'gSeeResults' : 'gNext')) + icon('arrow') + '</button>';
      } else {
        html += '<div class="g-waiting-inline"><span class="g-wait-dots" aria-hidden="true"><i></i><i></i><i></i></span>' + esc(t('gWaitingNext')) + '</div>';
      }
      html += '</div>';
    }
    html += '</section>';
    return html;
  }

  /* ---------------- final leaderboard ---------------- */
  function doneHtml(g, s) {
    var totals = s.totals || {};
    var myId = g.selfId;
    var maxTotal = s.total * 5;
    var winners = s.winnerIds || [];
    var winnerNames = g.players.filter(function (p) { return winners.indexOf(p.id) !== -1; }).map(function (p) { return p.name; });
    var headline = winners.length === 1 ? tpl('gWinner', { name: winnerNames[0] }) : t('gWinnerTie');
    var html = '<section class="card result-hero g-done-hero">' +
      '<div class="eyebrow">' + esc(t('gFinalScores')) + '</div>' +
      '<div class="g-trophy">' + icon('trophy') + '</div>' +
      '<h1 class="g-winner-title">' + esc(headline) + '</h1>' +
      '<div class="result-sub">' + esc(tpl('gWinnerSub', { n: s.total })) + '</div>' +
      '</section>';

    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('gLeaderboard')) + '</div><div class="g-board">';
    var ordered = g.players.slice().sort(function (a, b) {
      return (totals[b.id] || 0) - (totals[a.id] || 0) || a.name.localeCompare(b.name);
    });
    ordered.forEach(function (p, idx) {
      var pts = totals[p.id] || 0;
      var isWin = winners.indexOf(p.id) !== -1;
      var pct = maxTotal ? Math.round(100 * pts / maxTotal) : 0;
      html += '<div class="g-board-row' + (isWin ? ' win' : '') + (p.id === myId ? ' you' : '') + '">' +
        '<div class="g-rank">' + (isWin ? icon('trophy') : '#' + (idx + 1)) + '</div>' + avatar(p.name) +
        '<div class="g-board-main"><b>' + esc(p.name) + (p.id === myId ? ' <small>(' + esc(t('gYou')) + ')</small>' : '') +
        (p.isHost ? ' <span class="g-mini-host">' + esc(t('gHostTag')) + '</span>' : '') + '</b>' +
        '<div class="g-board-bar"><i style="width:' + Math.max(3, pct) + '%"></i></div></div>' +
        '<div class="g-board-pts">' + pts + '<small>/' + maxTotal + '</small></div></div>';
    });
    html += '</div></section>';

    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('gMatrix')) + '</div>' +
      '<div class="g-matrix-wrap"><div class="g-matrix" style="--qs:' + s.total + '">' +
      '<div class="gm-row gm-head"><span class="gm-name"></span>';
    for (var q = 0; q < s.total; q++) html += '<span class="gm-cell">' + (q + 1) + '</span>';
    html += '</div>';
    ordered.forEach(function (p) {
      html += '<div class="gm-row' + (p.id === myId ? ' you' : '') + '"><span class="gm-name">' + esc(p.name) + '</span>';
      for (var q2 = 0; q2 < s.total; q2++) {
        var rr = s.results && s.results[q2] ? s.results[q2][p.id] : null;
        var pp = rr ? rr.pts : 0;
        html += '<span class="gm-cell p' + pp + '" title="' + esc(questionTitle(s.items[q2])) + '">' + (rr ? pp : '·') + '</span>';
      }
      html += '</div>';
    });
    html += '</div></div></section>';

    html += '<div class="g-done-actions">';
    if (g.isHost) {
      html += '<button class="btn accent" data-g="play-again"' + (G.busy ? ' disabled' : '') + '>' + icon('refresh') + esc(t('gPlayAgain')) + '</button>' +
        '<button class="btn secondary" data-g="new-mix"' + (G.busy ? ' disabled' : '') + '>' + icon('bolt') + esc(t('gNewSession')) + '</button>';
    } else {
      html += '<div class="g-waiting-inline" style="justify-content:center"><span class="g-wait-dots" aria-hidden="true"><i></i><i></i><i></i></span>' + esc(t('gWaitingHost')) + '</div>';
    }
    html += '<button class="btn secondary" data-g="share-result">' + icon('share') + esc(t('gShareResult')) + '</button>';
    html += '<button class="text-link" data-g="leave" style="width:100%">' + esc(t('gLeave')) + '</button></div>';
    return html;
  }

  /* ---------------- actions ---------------- */
  function createGroup() {
    if (G.busy) return;
    var name = (G.draft.groupName || '').trim();
    var hostName = (G.draft.yourName || '').trim();
    if (!name) { G.error = 'gErrGroupName'; paint(); return; }
    if (!hostName) { G.error = 'gErrName'; paint(); return; }
    G.busy = true; G.error = ''; paint();
    api('POST', '/api/groups', { name: name, hostName: hostName, preset: 'classic' })
      .then(function (res) {
        G.busy = false;
        var mem = loadMem();
        mem[res.code] = { pid: res.playerId, name: hostName, groupName: res.group.name, at: Date.now() };
        saveMem(mem);
        G.code = res.code; G.pid = res.playerId; G.name = hostName; G.forceMenu = false;
        G.pendingCode = ''; G.data = res.group; G._sig = JSON.stringify(res.group);
        G.error = ''; G.formError = ''; G.reconnecting = false;
        pushGroupParam(res.code);
        syncPolling(); paint();
      })
      .catch(function (err) { G.busy = false; G.error = errorMsg(err); paint(); });
  }

  function joinGroup() {
    if (G.busy) return;
    var code = normalizeCode(G.draft.code);
    var name = (G.draft.joinName || '').trim();
    if (code.length !== 6) { G.error = 'gErrCode'; paint(); return; }
    if (!name) { G.error = 'gErrName'; paint(); return; }
    G.busy = true; G.error = ''; paint();
    api('POST', '/api/groups/' + code + '/join', { name: name })
      .then(function (res) {
        G.busy = false;
        var mem = loadMem();
        mem[res.code] = { pid: res.playerId, name: name, groupName: res.group.name, at: Date.now() };
        saveMem(mem);
        G.code = res.code; G.pid = res.playerId; G.name = name; G.forceMenu = false;
        G.pendingCode = ''; G.draft.code = ''; G.draft.joinName = '';
        G.data = res.group; G._sig = JSON.stringify(res.group);
        G.error = ''; G.formError = ''; G.reconnecting = false;
        pushGroupParam(res.code);
        syncPolling(); paint();
      })
      .catch(function (err) { G.busy = false; G.error = errorMsg(err, true); paint(); });
  }

  function openCode(rawCode) {
    var code = normalizeCode(rawCode);
    if (code.length !== 6) { G.error = 'gErrCode'; G.code = null; G.pid = null; paint(); return; }
    var mem = loadMem();
    var m = mem[code];
    if (!m) {
      G.code = null; G.pid = null; G.pendingCode = code; G.tab = 'join'; G.draft.code = code; G.error = '';
      paint();
      return;
    }
    stopPolling();
    G.forceMenu = false;
    G.code = code; G.pid = m.pid; G.name = m.name || ''; G.pendingCode = null;
    G.data = null; G._sig = ''; G.error = ''; G.reconnecting = false;
    G.submitted = null; G.draft.mag = ''; G.draft.unit = ''; G.draft.rar = ''; G.formError = '';
    pushGroupParam(code);
    syncPolling(); paint();
  }

  function hostStart(rematch) {
    if (G.busy || !G.code || !G.pid) return;
    var preset = G.draft.preset || (G.data && G.data.preset) || 'classic';
    G.busy = true; G.formError = ''; G.error = '';
    paint();
    api('POST', '/api/groups/' + G.code + '/start', { playerId: G.pid, preset: preset, rematch: !!rematch })
      .then(function (res) { adoptFull(res.group); })
      .catch(function (err) { G.busy = false; G.formError = errorMsg(err); paint(); });
  }
  function hostReveal() {
    if (G.busy || !G.code) return;
    G.busy = true; G.formError = ''; paint();
    api('POST', '/api/groups/' + G.code + '/reveal', { playerId: G.pid })
      .then(function (res) { adoptFull(res.group); })
      .catch(function (err) { G.busy = false; G.formError = errorMsg(err); paint(); pollNow(); });
  }
  function hostNext() {
    if (G.busy || !G.code) return;
    G.busy = true; G.formError = ''; paint();
    api('POST', '/api/groups/' + G.code + '/next', { playerId: G.pid })
      .then(function (res) { adoptFull(res.group); })
      .catch(function (err) { G.busy = false; G.formError = errorMsg(err); paint(); pollNow(); });
  }

  function submitGroupAnswer(raw) {
    if (G.busy || !G.data || !G.data.session) return;
    var s = G.data.session;
    if (s.phase !== 'answer') return;
    var ref = s.items[s.qIndex];
    var item = findItem(ref.kind, ref.id);
    if (!item) return;
    var payload = raw;
    var answerUnitId = null;
    if (ref.kind === 'mag' && raw !== null) {
      var sel = document.getElementById('g-mag-unit');
      var chosenUnit = sel ? sel.value : currentMagUnit(item);
      var resolved = L.resolveMagnitudeGuess(raw, chosenUnit, item, lang());
      if (!resolved.ok) { G.formError = resolved.error || 'formErrMag'; paint(); return; }
      payload = resolved.entered;
      answerUnitId = resolved.unitId;
      if (chosenUnit) G.draft.unit = chosenUnit;
    }
    if (ref.kind === 'rarity') {
      if (raw === null) payload = '';
      else if (String(raw).trim() === '') { G.formError = 'formErrRar'; paint(); return; }
    }
    G.busy = true; G.formError = ''; G.error = ''; paint();
    var answerBody = { playerId: G.pid, sessionId: s.id, qIndex: s.qIndex, raw: payload };
    if (ref.kind === 'mag' && answerUnitId) answerBody.unitId = answerUnitId;
    api('POST', '/api/groups/' + G.code + '/answer', answerBody).then(function () {
      G.busy = false;
      G.submitted = { sessionId: s.id, qi: s.qIndex };
      G.draft.mag = ''; G.draft.unit = ''; G.draft.rar = ''; G.formError = '';
      paint();
      pollNow();
    }).catch(function (err) {
      G.busy = false;
      var c = err && err.code;
      if (c === 'already_answered' || c === 'stale_question' || c === 'stale_session' || c === 'not_answering') {
        pollNow();
      } else {
        G.formError = errorMsg(err); paint();
      }
    });
  }

  function shareResult() {
    var g = G.data;
    if (!g || !g.session) return;
    var totals = g.session.totals || {};
    var mine = totals[g.selfId] || 0;
    var text = tpl('gShareLine', { score: mine, max: g.session.total * 5, group: g.name, code: g.code }) + '\n' + inviteUrl();
    UI.copyText(text, t('copied'), function () { try { window.prompt(t('gShareResult'), text); } catch (e) {} });
  }

  function leaveGroup() {
    if (G.code) {
      var mem = loadMem();
      delete mem[G.code]; saveMem(mem);
    }
    stopPolling();
    G.forceMenu = false;
    G.code = null; G.pid = null; G.name = ''; G.data = null; G._sig = '';
    G.submitted = null; G.error = ''; G.reconnecting = false; G.pendingCode = '';
    G.formError = ''; G.draft.mag = ''; G.draft.unit = ''; G.draft.rar = '';
    clearGroupParam();
    paint();
  }

  function copyWithFallback(text, okKey) {
    UI.copyText(text, t(okKey), function () { try { window.prompt(t(okKey), text); } catch (e) {} });
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-g]');
    if (!el) return;
    var action = el.getAttribute('data-g');
    if (action === 'tab') { G.tab = el.getAttribute('data-tab') === 'join' ? 'join' : 'create'; G.error = ''; paint(); return; }
    if (action === 'preset') { G.draft.preset = el.getAttribute('data-preset') === 'naming' ? 'naming' : 'classic'; paint(); return; }
    if (action === 'copy-code') { if (G.code) copyWithFallback(G.code, 'gCopiedCode'); return; }
    if (action === 'copy-link') { if (G.code) copyWithFallback(inviteUrl(), 'gCopiedLink'); return; }
    if (action === 'open-recent') { openCode(el.getAttribute('data-code')); return; }
    if (action === 'start') { hostStart(false); return; }
    if (action === 'play-again') { hostStart(true); return; }
    if (action === 'new-mix') { hostStart(false); return; }
    if (action === 'reveal') { hostReveal(); return; }
    if (action === 'next') { hostNext(); return; }
    if (action === 'mc') { submitGroupAnswer(Number(el.getAttribute('data-idx'))); return; }
    if (action === 'skip-rar') { submitGroupAnswer(null); return; }
    if (action === 'share-result') { shareResult(); return; }
    if (action === 'leave') { leaveGroup(); return; }
    if (action === 'retry') {
      G.reconnecting = false; G.error = '';
      paint();
      if (!G.pollTimer) syncPolling(); else pollNow();
      return;
    }
  });

  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (!f || !f.id) return;
    if (f.id === 'g-create-form') { ev.preventDefault(); createGroup(); }
    else if (f.id === 'g-join-form') { ev.preventDefault(); joinGroup(); }
    else if (f.id === 'g-mag-form') {
      ev.preventDefault();
      var mi = document.getElementById('g-mag-input');
      submitGroupAnswer(mi ? mi.value : '');
    } else if (f.id === 'g-rar-form') {
      ev.preventDefault();
      var ri = document.getElementById('g-rar-input');
      submitGroupAnswer(ri ? ri.value : '');
    }
  });

  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || el.id !== 'g-mag-unit') return;
    G.draft.unit = el.value;
    updateMagHint();
  });

  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (!el || !el.id) return;
    if (el.id === 'g-group-name') G.draft.groupName = el.value;
    else if (el.id === 'g-your-name') G.draft.yourName = el.value;
    else if (el.id === 'g-join-name') G.draft.joinName = el.value;
    else if (el.id === 'g-join-code') {
      var up = normalizeCode(el.value);
      if (el.value !== up) el.value = up;
      G.draft.code = up;
    } else if (el.id === 'g-mag-input') { G.draft.mag = el.value; updateMagHint(); }
    else if (el.id === 'g-rar-input') G.draft.rar = el.value;
  });

  /* ---------------- public module ---------------- */
  function render(route) {
    if (route) G._paintKey = '';
    if (route && route.menu) {
      // Explicit "Create group"/"Join with code" CTA from home: always show the menu,
      // even if this device already has a remembered room (it stays in Recents).
      G.forceMenu = true;
      stopPolling();
      clearGroupParam();
      if (route.mode === 'create') G.tab = 'create';
      else if (route.mode === 'join') G.tab = 'join';
      G.error = ''; G.formError = ''; G.reconnecting = false;
      paint();
      return;
    }
    if (route) G.forceMenu = false;
    if (route && route.mode === 'create') G.tab = 'create';
    else if (route && route.mode === 'join') G.tab = 'join';
    paint();
    syncPolling();
  }
  function stop() { stopPolling(); }

  window.SaberGroups = { render: render, stop: stop, openCode: openCode };

  /* deep link: ?group=CODE */
  (function init() {
    var qp = new URLSearchParams(location.search);
    var gcode = normalizeCode(qp.get('group') || '');
    if (!gcode) return;
    var mem = loadMem();
    var m = mem[gcode];
    if (m) {
      G.code = gcode; G.pid = m.pid; G.name = m.name || '';
    } else {
      G.pendingCode = gcode; G.draft.code = gcode; G.tab = 'join';
    }
    UI.openGroups('join');
  })();
})();
