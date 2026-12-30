/* Saber PoC — app / UI (vanilla JS, no dependencies). */
(function () {
  'use strict';

  var L = window.SaberLogic;
  var D = window.SABER_DATA;
  var STORAGE_KEY = 'saber.v1';
  var PARAMS = new URLSearchParams(location.search);
  var DATE_OVERRIDE = PARAMS.get('date');
  var RESET = PARAMS.get('reset');

  /* ---------------- i18n ---------------- */
  var I18N = {
    en: {
      brandTag: 'daily knowledge, no noise',
      heroEyebrow: 'Daily mix · #{day} · {date}',
      heroTitle: 'Know it. Estimate it. Name it.',
      heroSub: '8 prompts: 4 trivia, 2 Fermi estimates, 2 name-one challenges. Three minutes. No lives, no forced ads.',
      playToday: 'Play today’s mix',
      seeResult: 'See today’s result',
      practice: 'Practice · random mix',
      statStreak: 'Streak', statBest: 'Best', statDays: 'Days',
      howTitle: 'Three flavours, one daily habit',
      how1t: 'Trivia', how1d: '4 multiple-choice questions across six categories.',
      how2t: 'Estimate', how2d: '2 Fermi-style numbers. A rough number counts — within 1.5× is a good estimate.',
      how3t: 'Name one', how3d: '2 open prompts. Only valid answers count, and the rarer your answer, the more it scores.',
      fairNote: 'PoC demo · monetisation shows are simulated and optional. No real payments, no real ads.',
      storeBtn: 'Fair-monetisation demo',
      kind_mc: 'Trivia', kind_mag: 'Estimate', kind_rarity: 'Name one',
      scoreLabel: 'Score {s}',
      hintBtn: 'Hint · short (demo) ad',
      hintMc: 'Hint applied: two wrong options removed.',
      formErrMag: 'Type a number to lock in.', formErrRar: 'Type an answer, or skip.',
      qSubMag: 'A rough number is fine — closer is better.',
      qSubRar: 'Valid answers only; rarer answers score higher.',
      lockIn: 'Lock in', skip: "I don't know — skip",
      phMag: '?', phRar: 'Type your answer',
      fbNailed: 'Nailed it', fbClose: 'Close', fbMissed: 'Missed',
      fbYourGuess: 'Your guess', fbActual: 'Actual', fbCorrect: 'Correct answer', fbYourAnswer: 'Your answer',
      fbOffBy: '{f}× off', fbSkipped: 'Skipped', fbNotListed: 'Not in our list',
      fbValidCount: '{n} valid answers', fbMore: '+{n} more', fbTier: 'Tier: {tier}',
      tier2: 'Common', tier3: 'Uncommon', tier4: 'Rare', tier5: 'Deep cut',
      next: 'Next', finish: 'See result',
      resDaily: 'Daily mix complete', resPractice: 'Practice complete',
      resPracticeSub: 'Practice runs don’t change your streak.',
      resRank4: 'Savant', resRank3: 'Sharp', resRank2: 'Curious', resRank1: 'Rookie',
      resStreak: '{n}-day streak', resStreakNone: 'Start a streak today',
      resBreakdown: 'Breakdown',
      repairText: 'You missed yesterday — keep your {n}-day streak with a short (demo) ad?',
      repairBtn: 'Repair streak · demo ad', repaired: 'Streak repaired 🔥',
      share: 'Share result', copied: 'Result copied', playAgain: 'Practice again', home: 'Back to home',
      breakdownTitle: 'Daily mix breakdown',
      storeTitle: 'Fair-monetisation demo',
      storeBody: 'No forced ads, ever. In this PoC these offers are simulated; in the real game they would be an opt-in rewarded ad, a one-time remove-ads unlock and an optional Club subscription.',
      adsToday: 'Rewarded ads watched today (simulated): {n}',
      offerRemove: 'Remove ads · one-time', offerRemoveD: 'Permanent and honest — no subscription needed', priceRemove: '€4.99',
      offerClub: 'Saber Club · monthly', offerClubD: 'Daily bonus hints, streak freezes, exclusive packs', priceClub: '€5.99/mo',
      simulate: 'Simulate',
      demoBuyTitle: 'PoC demo only', demoBuyBody: 'No payment was taken. In the real game this would open Google Play Billing (15% platform fee in the new structure).',
      close: 'Close',
      adTitle: 'Simulated rewarded ad', adLabel: 'Rewarded video · demo', adWait: 'Get hint in {s}s', getHint: 'Get hint',
      adNote: 'In the real game: a 15–30 s opt-in video.',
      adWhyHint: 'You chose to watch this to unlock a hint. Nothing plays unless you tap.',
      adWhyRepair: 'You chose to watch this to keep your streak alive. Nothing plays unless you tap.',
      cancel: 'Cancel',
      quitTitle: 'Leave this run?', quitBody: 'Your progress in this run will be lost.', quitStay: 'Keep playing', quitLeave: 'Leave',
      dateLabelPractice: 'Practice'
    },
    es: {
      brandTag: 'saber diario, sin ruido',
      heroEyebrow: 'Mezcla diaria · #{day} · {date}',
      heroTitle: 'Sábelo. Estímalo. Nómbralo.',
      heroSub: '8 retos: 4 de trivia, 2 estimaciones tipo Fermi y 2 de nombrar. Tres minutos. Sin vidas ni anuncios forzados.',
      playToday: 'Jugar la mezcla de hoy',
      seeResult: 'Ver el resultado de hoy',
      practice: 'Practicar · mezcla aleatoria',
      statStreak: 'Racha', statBest: 'Récord', statDays: 'Días',
      howTitle: 'Tres sabores, un hábito diario',
      how1t: 'Trivia', how1d: '4 preguntas tipo test de seis categorías.',
      how2t: 'Estima', how2d: '2 cifras tipo Fermi. Un número aproximado vale: acertar dentro de 1,5× es un buen resultado.',
      how3t: 'Nombra uno', how3d: '2 retos abiertos. Solo valen respuestas válidas, y cuanto más rara sea tu respuesta, más puntos.',
      fairNote: 'Demo PoC · la monetización mostrada es simulada y opcional. Sin pagos ni anuncios reales.',
      storeBtn: 'Demo de monetización justa',
      kind_mc: 'Trivia', kind_mag: 'Estimación', kind_rarity: 'Nombra uno',
      scoreLabel: 'Puntos {s}',
      hintBtn: 'Pista · anuncio corto (demo)',
      hintMc: 'Pista aplicada: eliminadas dos opciones incorrectas.',
      formErrMag: 'Escribe un número para confirmar.', formErrRar: 'Escribe una respuesta o pasa.',
      qSubMag: 'Un número aproximado vale; cuanto más cerca, mejor.',
      qSubRar: 'Solo respuestas válidas; las más raras puntúan más.',
      lockIn: 'Confirmar', skip: 'No lo sé — pasar',
      phMag: '?', phRar: 'Escribe tu respuesta',
      fbNailed: '¡Clavado!', fbClose: 'Cerca', fbMissed: 'Fallo',
      fbYourGuess: 'Tu apuesta', fbActual: 'Valor real', fbCorrect: 'Respuesta correcta', fbYourAnswer: 'Tu respuesta',
      fbOffBy: '{f}× de diferencia', fbSkipped: 'Pasado', fbNotListed: 'No está en la lista',
      fbValidCount: '{n} respuestas válidas', fbMore: '+{n} más', fbTier: 'Nivel: {tier}',
      tier2: 'Común', tier3: 'Poco común', tier4: 'Rara', tier5: 'Muy rara',
      next: 'Siguiente', finish: 'Ver resultado',
      resDaily: 'Mezcla diaria completada', resPractice: 'Práctica completada',
      resPracticeSub: 'Las prácticas no cambian tu racha.',
      resRank4: 'Sabio', resRank3: 'Despierto', resRank2: 'Curioso', resRank1: 'Novato',
      resStreak: 'Racha de {n} días', resStreakNone: 'Empieza tu racha hoy',
      resBreakdown: 'Desglose',
      repairText: 'Ayer no jugaste: ¿mantienes tu racha de {n} días con un anuncio corto (demo)?',
      repairBtn: 'Reparar racha · anuncio demo', repaired: 'Racha recuperada 🔥',
      share: 'Compartir resultado', copied: 'Resultado copiado', playAgain: 'Practicar otra vez', home: 'Volver al inicio',
      breakdownTitle: 'Desglose de la mezcla diaria',
      storeTitle: 'Demo de monetización justa',
      storeBody: 'Sin anuncios forzados, nunca. En este PoC las ofertas son simuladas; en el juego real serían un anuncio recompensado opcional, un pago único para quitar anuncios y una suscripción Club opcional.',
      adsToday: 'Anuncios recompensados vistos hoy (simulados): {n}',
      offerRemove: 'Quitar anuncios · pago único', offerRemoveD: 'Para siempre y sin suscripción', priceRemove: '4,99 €',
      offerClub: 'Club Saber · mensual', offerClubD: 'Pistas diarias extra, congeladores de racha y packs exclusivos', priceClub: '5,99 €/mes',
      simulate: 'Simular',
      demoBuyTitle: 'Solo demo del PoC', demoBuyBody: 'No se ha realizado ningún pago. En el juego real se abriría Google Play Billing (15 % de comisión de plataforma en la nueva estructura).',
      close: 'Cerrar',
      adTitle: 'Anuncio recompensado simulado', adLabel: 'Vídeo recompensado · demo', adWait: 'Pista en {s} s', getHint: 'Obtener pista',
      adNote: 'En el juego real: un vídeo opcional de 15–30 s.',
      adWhyHint: 'Has elegido verlo para desbloquear una pista. No se reproduce nada si no tocas.',
      adWhyRepair: 'Has elegido verlo para mantener viva tu racha. No se reproduce nada si no tocas.',
      cancel: 'Cancelar',
      quitTitle: '¿Salir de esta partida?', quitBody: 'Perderás el progreso de esta partida.', quitStay: 'Seguir jugando', quitLeave: 'Salir',
      dateLabelPractice: 'Práctica'
    }
  };

  function t(key) {
    var s = (I18N[S.lang] && I18N[S.lang][key]) || I18N.en[key] || key;
    for (var i = 1; i < arguments.length; i++) {
      s = s.replace('{' + (i === 1 ? 's' : String.fromCharCode(97 + i - 2)) + '}', arguments[i]);
    }
    return s;
  }
  function tpl(key, vars) {
    var s = (I18N[S.lang] && I18N[S.lang][key]) || I18N.en[key] || key;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? String(vars[k]) : m; });
  }

  var CAT = {
    geography: { en: 'Geography', es: 'Geografía' }, science: { en: 'Science', es: 'Ciencia' },
    space: { en: 'Space', es: 'Espacio' }, biology: { en: 'Biology', es: 'Biología' },
    film: { en: 'Film & TV', es: 'Cine y TV' }, music: { en: 'Music', es: 'Música' },
    sport: { en: 'Sport', es: 'Deporte' }, spain: { en: 'Spain', es: 'España' },
    history: { en: 'History', es: 'Historia' }, time: { en: 'Time', es: 'Tiempo' },
    landmark: { en: 'Landmarks', es: 'Monumentos' }, everyday: { en: 'Everyday', es: 'Cotidiano' },
    world: { en: 'World', es: 'Mundo' }
  };
  var TIER = { 2: 'tier2', 3: 'tier3', 4: 'tier4', 5: 'tier5' };

  /* ---------------- state ---------------- */
  function defaultState() {
    var lang = 'en';
    try { if ((navigator.language || '').toLowerCase().indexOf('es') === 0) lang = 'es'; } catch (e) {}
    return { lang: lang, lastDailyDate: null, streak: 0, best: 0, days: 0, today: null, adsToday: { date: null, n: 0 } };
  }
  function loadState() {
    var s = defaultState();
    if (RESET) { try { localStorage.removeItem(STORAGE_KEY); } catch (e) {} }
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        for (var k in parsed) if (Object.prototype.hasOwnProperty.call(parsed, k)) s[k] = parsed[k];
      }
    } catch (e) {}
    var lp = PARAMS.get('lang');
    if (lp === 'en' || lp === 'es') s.lang = lp;
    return s;
  }
  function saveState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) {} }

  var S = loadState();
  if (!I18N[S.lang]) S.lang = 'en';
  var view = 'home';
  var run = null;
  var resultView = null;
  var formError = '';
  var adTimer = null;

  function todayKey() { return DATE_OVERRIDE || L.dateKey(new Date()); }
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
  function pick(obj) { return obj ? (obj[S.lang] != null ? obj[S.lang] : obj.en) : ''; }
  function $app() { return document.getElementById('app'); }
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
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }
  function topbar(extra) {
    return '<div class="topbar">' +
      '<div class="brand"><div class="brand-mark">S</div><div><div class="brand-name">Saber</div>' +
      '<div class="brand-tag">' + esc(t('brandTag')) + '</div></div></div>' +
      '<div class="top-actions">' + (extra || '') +
      '<button class="pill-btn" data-action="lang" aria-label="Language">' + (S.lang === 'en' ? 'ES' : 'EN') + '</button>' +
      '</div></div>';
  }

  /* ---------------- home ---------------- */
  function renderHome() {
    var tk = todayKey();
    var day = L.dayIndex(tk);
    var doneToday = !!(S.today && S.today.date === tk);
    var streakTxt = S.streak > 0 ? '🔥 ' + S.streak : '—';
    var html = topbar();
    html += '<section class="card hero">' +
      '<div class="eyebrow">' + esc(tpl('heroEyebrow', { day: day, date: formatDateLabel(tk) })) + '</div>' +
      '<h1>' + esc(t('heroTitle')) + '</h1>' +
      '<p>' + esc(t('heroSub')) + '</p>' +
      '<div class="mix-chips">' +
      '<span class="chip mc">✎ 4 ' + esc(t('kind_mc')) + '</span>' +
      '<span class="chip mag">≈ 2 ' + esc(t('kind_mag')) + '</span>' +
      '<span class="chip rar">◆ 2 ' + esc(t('kind_rarity')) + '</span>' +
      '</div></section>';
    html += '<div class="stats">' +
      '<div class="stat"><div class="num">' + esc(streakTxt) + '</div><div class="lbl">' + esc(t('statStreak')) + '</div></div>' +
      '<div class="stat"><div class="num">' + (S.best || 0) + '<span style="font-size:14px;color:var(--muted)">/40</span></div><div class="lbl">' + esc(t('statBest')) + '</div></div>' +
      '<div class="stat"><div class="num">' + (S.days || 0) + '</div><div class="lbl">' + esc(t('statDays')) + '</div></div>' +
      '</div>';
    if (doneToday) {
      html += '<button class="btn accent" data-action="see-result">' + esc(t('seeResult')) + ' · ' + S.today.score + '/' + S.today.max + '</button>';
    } else {
      html += '<button class="btn" data-action="start-daily">' + esc(t('playToday')) + '</button>';
    }
    html += '<button class="btn secondary" data-action="start-practice">' + esc(t('practice')) + '</button>';
    html += '<section class="card">' +
      '<div class="eyebrow" style="margin-bottom:10px">' + esc(t('howTitle')) + '</div>' +
      '<div class="how">' +
      '<div class="how-row"><div class="how-icon mc">✎</div><div><b>' + esc(t('how1t')) + '</b><span>' + esc(t('how1d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon mag">≈</div><div><b>' + esc(t('how2t')) + '</b><span>' + esc(t('how2d')) + '</span></div></div>' +
      '<div class="how-row"><div class="how-icon rar">◆</div><div><b>' + esc(t('how3t')) + '</b><span>' + esc(t('how3d')) + '</span></div></div>' +
      '</div></section>';
    html += '<div class="footer-nav"><button class="text-link" data-action="store">' + esc(t('storeBtn')) + '</button></div>' +
      '<div class="fineprint">' + esc(t('fairNote')) + '</div>';
    $app().innerHTML = html;
  }

  /* ---------------- play ---------------- */
  function startRun(isDaily) {
    run = {
      isDaily: isDaily, date: todayKey(),
      mix: isDaily ? L.dailyMix(D, todayKey()) : L.practiceMix(D),
      idx: 0, answers: [], hintShown: false, hintHidden: [], _draftMag: '', _draftRar: ''
    };
    formError = '';
    view = 'play';
    render();
  }

  function submitMC(k) {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    var pts = k === item.correct ? 5 : 0;
    run.answers[run.idx] = { kind: 'mc', id: item.id, pts: pts, max: 5, chosen: k, correct: item.correct };
    render();
  }

  function submitMag() {
    var inp = document.getElementById('mag-input');
    if (!inp) return;
    var n = L.parseNumber(inp.value);
    if (!isFinite(n) || n <= 0) { formError = t('formErrMag'); render(); return; }
    formError = '';
    var cur = run.mix[run.idx], item = cur.item;
    run.answers[run.idx] = { kind: 'mag', id: item.id, pts: L.magPoints(n, item.answer), max: 5, guess: n };
    render();
  }

  function submitRarity(raw) {
    var cur = run.mix[run.idx], item = cur.item;
    if (run.answers[run.idx]) return;
    if (raw === null) { // skip
      formError = '';
      run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: 0, max: 5, matched: null, text: '' };
      render(); return;
    }
    var txt = String(raw || '').trim();
    if (!txt) { formError = t('formErrRar'); render(); return; }
    formError = '';
    var matched = L.findRarityAnswer(item, txt);
    var pts = matched ? L.rarityPoints(matched.tier) : 0;
    run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: pts, max: 5, matched: matched, text: txt };
    render();
  }

  function onNext() {
    if (run.idx + 1 >= run.mix.length) { finishRun(); return; }
    run.idx += 1; run.hintShown = false; run.hintHidden = []; formError = '';
    run._draftMag = ''; run._draftRar = '';
    render();
  }

  function finishRun() {
    var total = 0, max = run.mix.length * 5, marks = [], items = [];
    run.answers.forEach(function (a) {
      total += a.pts; marks.push(L.emojiFor(a.pts, a.max));
      items.push({ kind: a.kind, id: a.id, pts: a.pts, max: a.max });
    });
    var tk = todayKey();
    if (run.isDaily) {
      var prev = S.lastDailyDate;
      var newStreak = S.streak, repair = null;
      if (prev === tk) { /* already counted */ }
      else if (prev && daysBetween(prev, tk) === 1) { newStreak = S.streak + 1; }
      else if (prev && daysBetween(prev, tk) === 2 && S.streak >= 2) { repair = { oldStreak: S.streak }; newStreak = 1; }
      else { newStreak = 1; }
      if (prev !== tk) S.days = (S.days || 0) + 1;
      S.streak = newStreak; S.lastDailyDate = tk;
      S.best = Math.max(S.best || 0, total);
      S.today = { date: tk, score: total, max: max, marks: marks, items: items, repair: repair };
      saveState();
      resultView = { isDaily: true, date: tk, score: total, max: max, marks: marks, items: items };
    } else {
      saveState();
      resultView = { isDaily: false, date: tk, score: total, max: max, marks: marks, items: items };
    }
    view = 'result';
    render();
  }

  function optionRows(item, state, ans) {
    // state: 'live' | 'review'
    var keys = ['A', 'B', 'C', 'D'];
    var html = '<div class="options" role="group">';
    for (var k = 0; k < item.options.length; k++) {
      var cls = 'opt', disabledAttr = '';
      if (state === 'live') {
        if (run.hintHidden.indexOf(k) !== -1) cls += ' dim';
        html += '<button class="' + cls + '" data-action="mc" data-idx="' + k + '">' +
          '<span class="key">' + keys[k] + '</span><span>' + esc(pick(item.options[k])) + '</span></button>';
      } else {
        if (k === ans.correct) cls += ' correct';
        else if (k === ans.chosen) cls += ' wrong';
        html += '<div class="' + cls + '" aria-disabled="true">' +
          '<span class="key">' + keys[k] + '</span><span>' + esc(pick(item.options[k])) + '</span></div>';
      }
    }
    html += '</div>';
    return html;
  }

  function feedbackHtml(kind, item, ans) {
    var html = '<div class="fb">';
    var badgeCls = ans.pts >= 4 ? 'good' : (ans.pts > 0 ? 'partial' : 'bad');
    var badgeTxt = ans.pts >= 4 ? t('fbNailed') : (ans.pts > 0 ? t('fbClose') : t('fbMissed'));
    html += '<div class="fb-head"><span class="fb-badge ' + badgeCls + '">' + esc(badgeTxt) + '</span>' +
      '<span class="fb-pts">+' + ans.pts + '<span style="font-size:14px;color:var(--muted)">/5</span></span></div>';

    if (kind === 'mc') {
      html += optionRows(item, 'review', ans);
      html += '<div class="fb-answer"><small>' + esc(t('fbCorrect')) + '</small>' + esc(pick(item.options[item.correct])) + '</div>';
    } else if (kind === 'mag') {
      var f = L.magFactor(ans.guess, item.answer);
      html += '<div class="fb-answer"><small>' + esc(t('fbYourGuess')) + '</small>' +
        esc(L.formatNumber(ans.guess, S.lang) + ' ' + pick(item.unit)) + '</div>';
      html += '<div class="fb-answer"><small>' + esc(t('fbActual')) + '</small>' +
        esc(L.formatNumber(item.answer, S.lang) + ' ' + pick(item.unit)) + ' · ' + esc(tpl('fbOffBy', { f: L.formatNumber(f, S.lang) })) + '</div>';
    } else {
      var nameTxt = ans.matched ? pick(ans.matched) : (ans.text ? ans.text : t('fbSkipped'));
      var line = esc(nameTxt);
      if (ans.matched) line += ' — ' + esc(t(TIER[ans.matched.tier])) + ' (+' + L.rarityPoints(ans.matched.tier) + ')';
      else if (ans.text) line += ' — ' + esc(t('fbNotListed'));
      html += '<div class="fb-answer"><small>' + esc(t('fbYourAnswer')) + '</small>' + line + '</div>';
      // answers cloud: rarest first, mark the player's answer
      var sorted = item.answers.slice().sort(function (a, b) { return b.tier - a.tier || pick(a).localeCompare(pick(b)); });
      var shown = sorted.slice(0, 12);
      html += '<div class="fb-answer"><small>' + esc(tpl('fbValidCount', { n: item.answers.length })) + '</small></div>';
      html += '<div class="answers-cloud">';
      shown.forEach(function (a) {
        var isYou = ans.matched && a === ans.matched;
        html += '<span class="ans-chip' + (a.tier === 5 ? ' s5' : '') + (isYou ? ' you' : '') + '">' + esc(pick(a)) + ' +' + a.tier + '</span>';
      });
      if (sorted.length > shown.length) html += '<span class="ans-chip">' + esc(tpl('fbMore', { n: sorted.length - shown.length })) + '</span>';
      html += '</div>';
    }
    if (kind !== 'rarity' && item.explain) html += '<div class="fb-explain">' + esc(pick(item.explain)) + '</div>';
    var last = run.idx + 1 >= run.mix.length;
    html += '<button class="btn" data-action="next">' + esc(t(last ? 'finish' : 'next')) + '</button>';
    html += '</div>';
    return html;
  }

  function renderPlay() {
    var cur = run.mix[run.idx], kind = cur.kind, item = cur.item;
    var ans = run.answers[run.idx];
    var score = 0; run.answers.forEach(function (a) { score += a.pts; });
    var pos = run.idx + (ans ? 1 : 0);
    var pct = Math.round(100 * pos / run.mix.length);
    var html = topbar('<button class="pill-btn" data-action="quit" aria-label="Quit run">✕</button>');
    html += '<div class="play-top"><span class="progress-meta">' + (run.idx + 1) + ' / ' + run.mix.length + '</span>' +
      '<span class="score-so-far">' + esc(tpl('scoreLabel', { s: score })) + '</span></div>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>';
    var kindCls = kind === 'mc' ? 'mc' : (kind === 'mag' ? 'mag' : 'rar');
    html += '<section class="card q-card">' +
      '<div class="q-tags"><span class="chip ' + kindCls + '">' + esc(kindLabel(kind)) + '</span>' +
      '<span class="chip">' + esc(pick(CAT[item.category] || { en: item.category, es: item.category })) + '</span></div>' +
      '<h2 class="q-text">' + esc(kind === 'rarity' ? pick(item.prompt) : pick(item.question)) + '</h2>';
    if (!ans) {
      if (run.hintShown) {
        var hintTxt = kind === 'mc' ? t('hintMc') : (kind === 'mag' ? pick(item.hint) : pick(item.hint));
        html += '<div class="hint-box' + (kind === 'rarity' ? ' green' : '') + '">💡 ' + esc(hintTxt) + '</div>';
      }
      if (kind === 'mc') {
        html += optionRows(item, 'live', null);
      } else if (kind === 'mag') {
        html += '<p class="q-sub">' + esc(t('qSubMag')) + '</p>' +
          '<form id="mag-form" autocomplete="off" novalidate>' +
          '<div class="input-row"><div class="input-wrap"><input id="mag-input" inputmode="decimal" autocomplete="off" ' +
          'placeholder="' + esc(t('phMag')) + '" value="' + esc(run._draftMag || '') + '" aria-label="' + esc(t('fbYourGuess')) + '">' +
          '<span class="input-unit">' + esc(pick(item.unit)) + '</span></div></div>' +
          '<div class="form-error">' + esc(formError) + '</div>' +
          '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button></form>';
      } else {
        html += '<p class="q-sub">' + esc(t('qSubRar')) + '</p>' +
          '<form id="rar-form" autocomplete="off" novalidate>' +
          '<div class="input-wrap text"><input id="rar-input" type="text" autocomplete="off" autocapitalize="words" ' +
          'spellcheck="false" enterkeyhint="done" placeholder="' + esc(t('phRar')) + '" value="' + esc(run._draftRar || '') + '"></div>' +
          '<div class="form-error">' + esc(formError) + '</div>' +
          '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button>' +
          '<button class="text-link" type="button" data-action="skip" style="width:100%">' + esc(t('skip')) + '</button></form>';
      }
      if (!run.hintShown) {
        html += '<div class="hint-row"><span></span><button class="hint-btn" data-action="hint">💡 ' + esc(t('hintBtn')) + '</button></div>';
      }
    } else {
      html += feedbackHtml(kind, item, ans);
    }
    html += '</section>';
    $app().innerHTML = html;
    if (!ans && (kind === 'mag' || kind === 'rarity')) {
      var inp = document.getElementById(kind === 'mag' ? 'mag-input' : 'rar-input');
      if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); } }
    }
  }

  /* ---------------- result ---------------- */
  function renderResult() {
    var r = resultView;
    if (!r) { view = 'home'; renderHome(); return; }
    var tk = todayKey();
    var day = L.dayIndex(r.date);
    var html = topbar();
    var eyebrow = r.isDaily ? esc(tpl('heroEyebrow', { day: day, date: formatDateLabel(r.date) })) : esc(t('dateLabelPractice'));
    html += '<section class="card result-hero">' +
      '<div class="eyebrow">' + eyebrow + '</div>' +
      '<h1 style="font-family:var(--serif);font-size:24px;margin:8px 0 2px">' + esc(t(r.isDaily ? 'resDaily' : 'resPractice')) + '</h1>' +
      '<div class="result-score">' + r.score + '<small>/' + r.max + '</small></div>' +
      '<div class="result-rank">' + esc(rankFor(r.score)) + '</div>' +
      '<div class="result-marks">' + r.marks.join('') + '</div>' +
      '<div class="result-sub">' + esc(r.isDaily ? (S.streak > 0 ? tpl('resStreak', { n: S.streak }) : t('resStreakNone')) : t('resPracticeSub')) + '</div>' +
      '</section>';

    // repair offer (missed yesterday, streak preserved as candidate)
    if (r.isDaily && S.today && S.today.date === tk && S.today.repair) {
      html += '<div class="streak-row"><span>❄️ ' + esc(tpl('repairText', { n: S.today.repair.oldStreak })) + '</span>' +
        '<button class="btn small" data-action="repair">' + esc(t('repairBtn')) + '</button></div>';
    }

    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('resBreakdown')) + '</div><div class="breakdown">';
    r.items.forEach(function (it) {
      var item = findItem(it.kind, it.id);
      var icon = it.kind === 'mc' ? '✎' : (it.kind === 'mag' ? '≈' : '◆');
      html += '<div class="bd-row"><div class="bd-kind ' + it.kind + '">' + icon + '</div>' +
        '<div class="bd-label">' + esc(itemTitle(it.kind, item)) + '</div>' +
        '<div class="bd-pts">' + it.pts + '/5</div></div>';
    });
    html += '</div></section>';

    html += '<button class="btn" data-action="share">' + esc(t('share')) + '</button>' +
      '<div class="btn-row"><button class="btn secondary" data-action="start-practice">' + esc(t('playAgain')) + '</button>' +
      '<button class="btn secondary" data-action="home">' + esc(t('home')) + '</button></div>';

    // fair-monetisation demo card
    html += '<section class="card tight">' +
      '<div class="eyebrow" style="margin-bottom:8px">' + esc(t('storeTitle')) + '</div>' +
      '<div class="breakdown" style="gap:8px">' +
      '<div class="offer"><div><b>' + esc(t('offerRemove')) + '</b><span>' + esc(t('offerRemoveD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="remove">' + esc(t('priceRemove')) + '</button></div>' +
      '<div class="offer"><div><b>' + esc(t('offerClub')) + '</b><span>' + esc(t('offerClubD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="club">' + esc(t('priceClub')) + '</button></div>' +
      '</div>' +
      '<div class="fineprint" style="text-align:left;padding:10px 0 0">' + esc(tpl('adsToday', { n: (S.adsToday ? S.adsToday.n : 0) })) + '</div>' +
      '</section>';
    html += '<div class="fineprint">' + esc(t('fairNote')) + '</div>';
    $app().innerHTML = html;
  }

  /* ---------------- modals ---------------- */
  function closeModal() {
    if (adTimer) { clearInterval(adTimer); adTimer = null; }
    document.getElementById('modal-root').innerHTML = '';
  }
  function openModal(inner) {
    document.getElementById('modal-root').innerHTML = '<div class="modal-backdrop" data-action="modal-close"><div class="modal" data-stop="1">' + inner + '</div></div>';
  }
  function openStore() {
    var n = S.adsToday ? S.adsToday.n : 0;
    openModal('<h2>' + esc(t('storeTitle')) + '</h2>' +
      '<p>' + esc(t('storeBody')) + '</p>' +
      '<div class="offer"><div><b>' + esc(t('offerRemove')) + '</b><span>' + esc(t('offerRemoveD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="remove">' + esc(t('priceRemove')) + '</button></div>' +
      '<div class="offer"><div><b>' + esc(t('offerClub')) + '</b><span>' + esc(t('offerClubD')) + '</span></div>' +
      '<button class="btn small secondary" data-action="buy" data-offer="club">' + esc(t('priceClub')) + '</button></div>' +
      '<p class="fineprint" style="text-align:left">' + esc(tpl('adsToday', { n: n })) + '</p>' +
      '<button class="btn secondary" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function openBuy(offer) {
    var title = offer === 'club' ? t('offerClub') : t('offerRemove');
    openModal('<h2>' + esc(t('demoBuyTitle')) + '</h2>' +
      '<p><b>' + esc(title) + '</b> — ' + esc(offer === 'club' ? t('priceClub') : t('priceRemove')) + '</p>' +
      '<p>' + esc(t('demoBuyBody')) + '</p>' +
      '<button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function openQuit() {
    openModal('<h2>' + esc(t('quitTitle')) + '</h2><p>' + esc(t('quitBody')) + '</p>' +
      '<div class="btn-row"><button class="btn secondary" data-action="modal-close">' + esc(t('quitStay')) + '</button>' +
      '<button class="btn" data-action="quit-confirm">' + esc(t('quitLeave')) + '</button></div>');
  }

  function showAdModal(onDone, whyKey) {
    var left = 3;
    whyKey = whyKey || 'adWhyHint';
    var root = document.getElementById('modal-root');
    function draw() {
      root.innerHTML = '<div class="modal-backdrop"><div class="modal center">' +
        '<h2>' + esc(t('adTitle')) + '</h2>' +
        '<div class="ad-box"><div class="ad-label">' + esc(t('adLabel')) + '</div>' +
        '<div class="ad-count">' + (left > 0 ? left : '✓') + '</div>' +
        '<div class="ad-note">' + esc(t('adNote')) + '</div></div>' +
        '<p>' + esc(t(whyKey)) + '</p>' +
        '<button class="btn" data-ad-ok ' + (left > 0 ? 'disabled' : '') + '>' +
        (left > 0 ? esc(tpl('adWait', { s: left })) : esc(t('getHint'))) + '</button>' +
        '<button class="text-link" data-ad-cancel>' + esc(t('cancel')) + '</button>' +
        '</div></div>';
    }
    draw();
    adTimer = setInterval(function () {
      left -= 1; draw();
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
      S.adsToday.n += 1; saveState();
      if (kind === 'mc') {
        var hidden = [];
        for (var k = 0; k < item.options.length && hidden.length < 2; k++) if (k !== item.correct) hidden.push(k);
        run.hintHidden = hidden;
      }
      render();
    });
  }

  /* ---------------- share ---------------- */
  function onShare() {
    var r = resultView;
    if (!r) return;
    var day = L.dayIndex(r.date);
    var label = r.isDaily ? ('#' + day + ' · ' + formatDateLabel(r.date)) : t('dateLabelPractice');
    var text = L.shareText({ date: r.date, dateLabel: label, score: r.score, max: r.max, marks: r.marks, streak: r.isDaily ? S.streak : 0, lang: S.lang });
    function fallback() { openModal('<h2>' + esc(t('share')) + '</h2><div class="fb-explain" style="white-space:pre-wrap">' + esc(text) + '</div><button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>'); }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(t('copied')); }, fallback);
      } else fallback();
    } catch (e) { fallback(); }
  }

  function onRepair() {
    if (!(S.today && S.today.repair)) return;
    showAdModal(function () {
      S.streak = S.today.repair.oldStreak + 1;
      S.today.repair = null;
      S.adsToday.n += 1;
      saveState();
      toast(t('repaired'));
      render();
    }, 'adWhyRepair');
  }

  /* ---------------- render + events ---------------- */
  function render() {
    document.documentElement.lang = S.lang;
    if (view === 'play' && run) renderPlay();
    else if (view === 'result' && resultView) renderResult();
    else { view = 'home'; renderHome(); }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el) return;
    var a = el.getAttribute('data-action');
    if (a === 'modal-close') {
      if (el.classList.contains('modal-backdrop') && ev.target !== el) return; // click inside sheet
      closeModal(); return;
    }
    if (a === 'lang') { S.lang = S.lang === 'en' ? 'es' : 'en'; saveState(); render(); return; }
    if (a === 'start-daily') { startRun(true); return; }
    if (a === 'start-practice') { startRun(false); return; }
    if (a === 'see-result') {
      if (S.today && S.today.date === todayKey()) {
        resultView = { isDaily: true, date: S.today.date, score: S.today.score, max: S.today.max, marks: S.today.marks, items: S.today.items };
        view = 'result'; render();
      }
      return;
    }
    if (a === 'mc') { submitMC(Number(el.getAttribute('data-idx'))); return; }
    if (a === 'skip') { submitRarity(null); return; }
    if (a === 'next') { onNext(); return; }
    if (a === 'hint') { onHint(); return; }
    if (a === 'share') { onShare(); return; }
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

  // keep drafts across re-renders (e.g. when a hint is shown or a validation error fires)
  document.addEventListener('input', function (ev) {
    if (!run) return;
    if (ev.target && ev.target.id === 'mag-input') run._draftMag = ev.target.value;
    if (ev.target && ev.target.id === 'rar-input') run._draftRar = ev.target.value;
  });

  render();
})();
