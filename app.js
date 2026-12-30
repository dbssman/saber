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

  /* ---------------- i18n ---------------- */
  var I18N = {
    en: {
      brandTag: 'daily knowledge, no noise',
      heroEyebrow: 'Daily mix · #{day} · {date}',
      heroTitle: 'Know it. Estimate it. Name it.',
      heroSub: '8 prompts: trivia, Fermi estimates and name-one challenges. Three minutes. No lives, no forced ads.',
      playToday: 'Play today’s mix',
      seeResult: 'See today’s result',
      seeResultOther: 'See today’s result ({mix})',
      practice: 'Practice',
      blitz: 'Blitz · 25s',
      blitzNote: 'Each prompt has 25 s',
      statStreak: 'Streak', statBest: 'Best', statDays: 'Days',
      mixLabTitle: 'Mix Lab · A/B experiment',
      mixClassic: 'Classic · 4✎ 2≈ 2◆',
      mixNaming: 'Naming · 2✎ 2≈ 4◆',
      mixName_classic: 'Classic', mixName_naming: 'Naming',
      mixLabNote: 'Same ritual, different recipe. The streak counts once per day whichever you play.',
      archiveTitle: 'Archive · past dailies',
      archiveEmpty: 'Earlier mixes will appear here.',
      playArrow: 'Play →',
      howTitle: 'Three flavours, one daily habit',
      how1t: 'Trivia', how1d: 'Multiple-choice questions across six categories.',
      how2t: 'Estimate', how2d: 'Fermi-style numbers. A rough number counts — within 1.5× is a good estimate.',
      how3t: 'Name one', how3d: 'Open prompts. Only valid answers count, and rarer answers score higher.',
      fairNote: 'PoC demo · monetisation shows are simulated and optional. No real payments, no real ads.',
      storeBtn: 'Fair-monetisation demo', statsLink: 'Stats & data',
      kind_mc: 'Trivia', kind_mag: 'Estimate', kind_rarity: 'Name one',
      scoreLabel: 'Score {s}',
      hintBtn: 'Hint · short (demo) ad',
      hintMc: 'Hint applied: two wrong options removed.',
      formErrMag: 'Type a number to lock in.', formErrRar: 'Type an answer, or skip.',
      qSubMag: 'A rough number is fine — closer is better.',
      qSubRar: 'Valid answers only; rarer answers score higher.',
      lockIn: 'Lock in', skip: "I don't know — skip",
      phMag: '?', phRar: 'Type your answer',
      fbNailed: 'Nailed it', fbClose: 'Close', fbMissed: 'Missed', fbTimeUp: 'Time’s up',
      fbYourGuess: 'Your guess', fbActual: 'Actual', fbCorrect: 'Correct answer', fbYourAnswer: 'Your answer',
      fbOffBy: '{f}× off', fbSkipped: 'Skipped', fbNotListed: 'Not in our list', fbNoAnswer: 'No answer',
      fbValidCount: '{n} valid answers', fbMore: '+{n} more', fbTier: 'Tier: {tier}',
      tier2: 'Common', tier3: 'Uncommon', tier4: 'Rare', tier5: 'Deep cut',
      fbCrowdShare: '≈{p} of players gave this answer (simulated)',
      fbFuzzyNote: 'Accepted despite a small typo.',
      suggestBtn: 'Suggest this answer', suggestThanks: 'Thanks! Saved for review.',
      didYouMean: 'Did you mean {name}? Check the spelling — unmatched answers score 0.',
      next: 'Next', finish: 'See result',
      resDaily: 'Daily mix complete', resPractice: 'Practice complete', resBlitz: 'Blitz complete',
      resArchive: 'Archive · #{day}', resChallenge: 'Challenge complete',
      resPracticeSub: 'Practice runs don’t change your streak.',
      resBlitzSub: '25 s per prompt · practice run, streak unchanged.',
      resArchiveSub: 'Past daily mix · streak unchanged.',
      resChallengeSub: 'Challenge run · your streak is unchanged.',
      resRank4: 'Savant', resRank3: 'Sharp', resRank2: 'Curious', resRank1: 'Rookie',
      resStreak: '{n}-day streak', resStreakNone: 'Start a streak today',
      resBreakdown: 'Breakdown',
      repairText: 'You missed yesterday — keep your {n}-day streak with a short (demo) ad?',
      repairBtn: 'Repair streak · demo ad', repaired: 'Streak repaired 🔥',
      share: 'Share result', copied: 'Result copied', playAgain: 'Practice again', home: 'Back to home',
      diveLogBtn: 'Open dive log',
      diveTitle: 'Dive log', backToResult: '← Back to result',
      diveSub: 'Simulated crowd (no server yet): how your score compares and how others answered.',
      outscored: 'You outscored {p}% of simulated players',
      you: 'You', crowdHist: 'Where your score lands',
      crowdMc: '{p}% of simulated players got it right',
      crowdMag: '{p}% came within 2× (simulated)',
      crowdRar: '{p} of players gave your answer (simulated)',
      crowdTop: 'Top answers (simulated)', crowdYou: 'yours',
      diveYourPts: 'You: +{pts}/5',
      storeTitle: 'Fair-monetisation demo',
      storeBody: 'No forced ads, ever. In this PoC these offers are simulated; in the real game they would be an opt-in rewarded ad, a one-time remove-ads unlock and an optional Club subscription.',
      adsToday: 'Rewarded ads watched today (simulated): {n}',
      offerRemove: 'Remove ads · one-time', offerRemoveD: 'Permanent and honest — no subscription needed', priceRemove: '€4.99',
      offerClub: 'Saber Club · monthly', offerClubD: 'Daily bonus hints, streak freezes, exclusive packs', priceClub: '€5.99/mo',
      offerFair: 'Fair Play bundle · one-time', offerFairD: 'Remove ads + 10 hints + full archive', priceFair: '€12.99',
      demoBuyTitle: 'PoC demo only', demoBuyBody: 'No payment was taken. In the real game this would open Google Play Billing (15% platform fee in the new structure).',
      close: 'Close',
      adTitle: 'Simulated rewarded ad', adLabel: 'Rewarded video · demo', adWait: 'Get hint in {s}s', getHint: 'Get hint',
      adNote: 'In the real game: a 15–30 s opt-in video.',
      adWhyHint: 'You chose to watch this to unlock a hint. Nothing plays unless you tap.',
      adWhyRepair: 'You chose to watch this to keep your streak alive. Nothing plays unless you tap.',
      cancel: 'Cancel',
      quitTitle: 'Leave this run?', quitBody: 'Your progress in this run will be lost.', quitStay: 'Keep playing', quitLeave: 'Leave',
      dateLabelPractice: 'Practice', dateLabelBlitz: 'Blitz',
      timerLabel: '⏱ {s}s',
      challengeBanner: '{name} challenges you: beat {score}/40 · {mix} · {date}',
      acceptChallenge: 'Accept challenge', dismiss: 'Dismiss',
      challengeBtn: 'Challenge a friend',
      challengeTitle: 'Challenge a friend',
      challengeBody: 'Send a link. They play the same mix and see if they beat your score.',
      challengeNamePh: 'Your name (optional)', copyLink: 'Copy challenge link', linkCopied: 'Challenge link copied',
      challengeVs: 'Challenge vs {name}',
      challengeLine: '{name}: {score} · You: {you}',
      winBy: 'You win by {d}!', loseBy: 'You lose by {d}', tie: 'It’s a tie!',
      funQ: 'Was this mix fun?', funYes: '👍 Fun', funNo: '👎 Not for me', funThanks: 'Thanks — recorded.',
      statsTitle: 'Your stats & experiment data',
      statRuns: 'Runs', statDailies: 'Daily mixes', statShares: 'Shares', statChallenges: 'Challenges sent',
      statWins: 'Challenge wins', statHints: 'Rewarded hints', statDive: 'Dive logs opened', statSuggestions: 'Suggestions',
      statsByMix: 'Daily results by mix', statsNoData: 'No runs yet — play a mix to start collecting data.',
      colMix: 'Mix', colRuns: 'Runs', colAvg: 'Avg score', colFun: 'Fun votes',
      statsHistory: 'Recent runs', colDate: 'Date', colMode: 'Mode', colScore: 'Score', colHints: 'Fun',
      mode_daily: 'Daily', mode_practice: 'Practice', mode_blitz: 'Blitz', mode_archive: 'Archive', mode_challenge: 'Challenge',
      exportData: 'Export experiment data (JSON)', exportTitle: 'Experiment data (JSON)', exported: 'Data copied',
      yes: 'Yes', no: 'No', dash: '—'
    },
    es: {
      brandTag: 'saber diario, sin ruido',
      heroEyebrow: 'Mezcla diaria · #{day} · {date}',
      heroTitle: 'Sábelo. Estímalo. Nómbralo.',
      heroSub: '8 retos: trivia, estimaciones tipo Fermi y de nombrar. Tres minutos. Sin vidas ni anuncios forzados.',
      playToday: 'Jugar la mezcla de hoy',
      seeResult: 'Ver el resultado de hoy',
      seeResultOther: 'Ver el resultado de hoy ({mix})',
      practice: 'Practicar',
      blitz: 'Blitz · 25 s',
      blitzNote: '25 s por reto',
      statStreak: 'Racha', statBest: 'Récord', statDays: 'Días',
      mixLabTitle: 'Laboratorio de mezclas · experimento A/B',
      mixClassic: 'Clásica · 4✎ 2≈ 2◆',
      mixNaming: 'Nombrar · 2✎ 2≈ 4◆',
      mixName_classic: 'Clásica', mixName_naming: 'Nombrar',
      mixLabNote: 'Mismo ritual, otra receta. La racha cuenta una vez al día juegues la que juegues.',
      archiveTitle: 'Archivo · días anteriores',
      archiveEmpty: 'Aquí aparecerán las mezclas anteriores.',
      playArrow: 'Jugar →',
      howTitle: 'Tres sabores, un hábito diario',
      how1t: 'Trivia', how1d: 'Preguntas tipo test de seis categorías.',
      how2t: 'Estima', how2d: 'Cifras tipo Fermi. Un número aproximado vale: acertar dentro de 1,5× es un buen resultado.',
      how3t: 'Nombra uno', how3d: 'Retos abiertos. Solo valen respuestas válidas, y cuanto más rara sea tu respuesta, más puntos.',
      fairNote: 'Demo PoC · la monetización mostrada es simulada y opcional. Sin pagos ni anuncios reales.',
      storeBtn: 'Demo de monetización justa', statsLink: 'Datos y estadísticas',
      kind_mc: 'Trivia', kind_mag: 'Estimación', kind_rarity: 'Nombra uno',
      scoreLabel: 'Puntos {s}',
      hintBtn: 'Pista · anuncio corto (demo)',
      hintMc: 'Pista aplicada: eliminadas dos opciones incorrectas.',
      formErrMag: 'Escribe un número para confirmar.', formErrRar: 'Escribe una respuesta o pasa.',
      qSubMag: 'Un número aproximado vale; cuanto más cerca, mejor.',
      qSubRar: 'Solo respuestas válidas; las más raras puntúan más.',
      lockIn: 'Confirmar', skip: 'No lo sé — pasar',
      phMag: '?', phRar: 'Escribe tu respuesta',
      fbNailed: '¡Clavado!', fbClose: 'Cerca', fbMissed: 'Fallo', fbTimeUp: 'Tiempo agotado',
      fbYourGuess: 'Tu apuesta', fbActual: 'Valor real', fbCorrect: 'Respuesta correcta', fbYourAnswer: 'Tu respuesta',
      fbOffBy: '{f}× de diferencia', fbSkipped: 'Pasado', fbNotListed: 'No está en la lista', fbNoAnswer: 'Sin respuesta',
      fbValidCount: '{n} respuestas válidas', fbMore: '+{n} más', fbTier: 'Nivel: {tier}',
      tier2: 'Común', tier3: 'Poco común', tier4: 'Rara', tier5: 'Muy rara',
      fbCrowdShare: '≈{p} de los jugadores dio esta respuesta (simulado)',
      fbFuzzyNote: 'Aceptada con una pequeña errata.',
      suggestBtn: 'Sugerir esta respuesta', suggestThanks: '¡Gracias! Guardada para revisar.',
      didYouMean: '¿Querías decir {name}? Revisa la ortografía: las respuestas no válidas puntúan 0.',
      next: 'Siguiente', finish: 'Ver resultado',
      resDaily: 'Mezcla diaria completada', resPractice: 'Práctica completada', resBlitz: 'Blitz completado',
      resArchive: 'Archivo · #{day}', resChallenge: 'Reto completado',
      resPracticeSub: 'Las prácticas no cambian tu racha.',
      resBlitzSub: '25 s por reto · práctica, la racha no cambia.',
      resArchiveSub: 'Mezcla de un día anterior · la racha no cambia.',
      resChallengeSub: 'Reto · tu racha no cambia.',
      resRank4: 'Sabio', resRank3: 'Despierto', resRank2: 'Curioso', resRank1: 'Novato',
      resStreak: 'Racha de {n} días', resStreakNone: 'Empieza tu racha hoy',
      resBreakdown: 'Desglose',
      repairText: 'Ayer no jugaste: ¿mantienes tu racha de {n} días con un anuncio corto (demo)?',
      repairBtn: 'Reparar racha · anuncio demo', repaired: 'Racha recuperada 🔥',
      share: 'Compartir resultado', copied: 'Resultado copiado', playAgain: 'Practicar otra vez', home: 'Volver al inicio',
      diveLogBtn: 'Abrir el dive log',
      diveTitle: 'Dive log', backToResult: '← Volver al resultado',
      diveSub: 'Multitud simulada (aún sin servidor): cómo va tu puntuación y qué respondió la gente.',
      outscored: 'Has superado al {p} % de los jugadores simulados',
      you: 'Tú', crowdHist: 'Dónde cae tu puntuación',
      crowdMc: '{p} % de los jugadores simulados acertó',
      crowdMag: '{p} % se acercó a menos de 2× (simulado)',
      crowdRar: '{p} de los jugadores dio tu respuesta (simulado)',
      crowdTop: 'Respuestas más dadas (simulado)', crowdYou: 'tuya',
      diveYourPts: 'Tú: +{pts}/5',
      storeTitle: 'Demo de monetización justa',
      storeBody: 'Sin anuncios forzados, nunca. En este PoC las ofertas son simuladas; en el juego real serían un anuncio recompensado opcional, un pago único para quitar anuncios y una suscripción Club opcional.',
      adsToday: 'Anuncios recompensados vistos hoy (simulados): {n}',
      offerRemove: 'Quitar anuncios · pago único', offerRemoveD: 'Para siempre y sin suscripción', priceRemove: '4,99 €',
      offerClub: 'Club Saber · mensual', offerClubD: 'Pistas diarias extra, congeladores de racha y packs exclusivos', priceClub: '5,99 €/mes',
      offerFair: 'Pack Fair Play · pago único', offerFairD: 'Quitar anuncios + 10 pistas + archivo completo', priceFair: '12,99 €',
      demoBuyTitle: 'Solo demo del PoC', demoBuyBody: 'No se ha realizado ningún pago. En el juego real se abriría Google Play Billing (15 % de comisión de plataforma en la nueva estructura).',
      close: 'Cerrar',
      adTitle: 'Anuncio recompensado simulado', adLabel: 'Vídeo recompensado · demo', adWait: 'Pista en {s} s', getHint: 'Obtener pista',
      adNote: 'En el juego real: un vídeo opcional de 15–30 s.',
      adWhyHint: 'Has elegido verlo para desbloquear una pista. No se reproduce nada si no tocas.',
      adWhyRepair: 'Has elegido verlo para mantener viva tu racha. No se reproduce nada si no tocas.',
      cancel: 'Cancelar',
      quitTitle: '¿Salir de esta partida?', quitBody: 'Perderás el progreso de esta partida.', quitStay: 'Seguir jugando', quitLeave: 'Salir',
      dateLabelPractice: 'Práctica', dateLabelBlitz: 'Blitz',
      timerLabel: '⏱ {s} s',
      challengeBanner: '{name} te reta: supera {score}/40 · {mix} · {date}',
      acceptChallenge: 'Aceptar reto', dismiss: 'Descartar',
      challengeBtn: 'Retar a un amigo',
      challengeTitle: 'Retar a un amigo',
      challengeBody: 'Envía un enlace. Jugará la misma mezcla y verá si te supera.',
      challengeNamePh: 'Tu nombre (opcional)', copyLink: 'Copiar enlace del reto', linkCopied: 'Enlace del reto copiado',
      challengeVs: 'Reto contra {name}',
      challengeLine: '{name}: {score} · Tú: {you}',
      winBy: '¡Ganas por {d}!', loseBy: 'Pierdes por {d}', tie: '¡Empate!',
      funQ: '¿Te ha gustado esta mezcla?', funYes: '👍 Sí', funNo: '👎 No', funThanks: 'Gracias, registrado.',
      statsTitle: 'Tus datos y los del experimento',
      statRuns: 'Partidas', statDailies: 'Mezclas diarias', statShares: 'Compartidos', statChallenges: 'Retos enviados',
      statWins: 'Retos ganados', statHints: 'Pistas por anuncio', statDive: 'Dive logs abiertos', statSuggestions: 'Sugerencias',
      statsByMix: 'Resultados diarios por mezcla', statsNoData: 'Aún no hay partidas: juega una mezcla para empezar a recoger datos.',
      colMix: 'Mezcla', colRuns: 'Veces', colAvg: 'Media', colFun: 'Votos de diversión',
      statsHistory: 'Partidas recientes', colDate: 'Fecha', colMode: 'Modo', colScore: 'Puntos', colHints: 'Diversión',
      mode_daily: 'Diaria', mode_practice: 'Práctica', mode_blitz: 'Blitz', mode_archive: 'Archivo', mode_challenge: 'Reto',
      exportData: 'Exportar datos del experimento (JSON)', exportTitle: 'Datos del experimento (JSON)', exported: 'Datos copiados',
      yes: 'Sí', no: 'No', dash: '—'
    }
  };

  function t(key) {
    return (I18N[S.lang] && I18N[S.lang][key]) || I18N.en[key] || key;
  }
  function tpl(key, vars) {
    var s = (I18N[S.lang] && I18N[S.lang][key]) || I18N.en[key] || key;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? String(vars[k]) : m; });
  }
  function pick(obj) { return obj ? (obj[S.lang] != null ? obj[S.lang] : obj.en) : ''; }
  function mixName(preset) { return t('mixName_' + L.presetOf(preset)); }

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
  function defaultMetrics() {
    return { runs: 0, dailies: 0, shares: 0, challengesCreated: 0, challengesWon: 0, challengesLost: 0,
      hints: 0, suggestions: 0, diveLogs: 0, blitzRuns: 0, archiveRuns: 0, challengeRuns: 0, funUp: 0, funDown: 0 };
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

  var CH = parseChallengeParams();

  function parseChallengeParams() {
    var sc = parseInt(PARAMS.get('ch'), 10);
    var d = PARAMS.get('chdate') || '';
    var mx = PARAMS.get('chmix') || '';
    if (!isFinite(sc) || sc < 0 || sc > 40 || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !L.PRESETS[mx]) return null;
    var name = (PARAMS.get('chn') || '').replace(/[<>]/g, '').trim().slice(0, 24) || 'A friend';
    return { score: sc, date: d, mix: mx, name: name };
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
    edit: '<path d="M4 20h4l10.5-10.5-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function kindIcon(kind) { return icon(kind === 'mc' ? 'quiz' : (kind === 'mag' ? 'estimate' : 'name')); }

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
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 2100);
  }
  function copyText(text, okMsg, onFail) {
    function fail() { if (onFail) onFail(); else toast(t('copied')); }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(okMsg || t('copied')); }, fail);
        return;
      }
    } catch (e) {}
    fail();
  }
  function topbar(extra) {
    return '<div class="topbar">' +
      '<div class="brand"><div class="brand-mark">' + icon('spark') + '</div><div><div class="brand-name">Saber</div>' +
      '<div class="brand-tag">' + esc(t('brandTag')) + '</div></div></div>' +
      '<div class="top-actions">' + (extra || '') +
      '<button class="pill-btn" data-action="lang" aria-label="Language">' + (S.lang === 'en' ? 'ES' : 'EN') + '</button>' +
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
        name: CH.name, score: CH.score, mix: mixName(CH.mix), date: formatDateLabel(CH.date)
      })) + '</span></div><div class="btn-row"><button class="btn small" data-action="accept-challenge">' + esc(t('acceptChallenge')) +
        '</button><button class="btn small secondary" data-action="dismiss-challenge">' + esc(t('dismiss')) + '</button></div></div>';
    }

    html += '<section class="card hero">' +
      '<div class="eyebrow">' + esc(tpl('heroEyebrow', { day: day, date: formatDateLabel(tk) })) + '</div>' +
      '<h1>' + esc(t('heroTitle')) + '</h1>' +
      '<p>' + esc(t('heroSub')) + '</p>' +
      '<div class="mix-chips">' +
      '<span class="chip mc">' + icon('quiz') + L.PRESETS[S.mix].counts.mc + ' ' + esc(t('kind_mc')) + '</span>' +
      '<span class="chip mag">' + icon('estimate') + L.PRESETS[S.mix].counts.mag + ' ' + esc(t('kind_mag')) + '</span>' +
      '<span class="chip rar">' + icon('name') + L.PRESETS[S.mix].counts.rarity + ' ' + esc(t('kind_rarity')) + '</span>' +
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
      html += '<button class="btn" data-action="start-daily">' + esc(t('playToday')) + '</button>';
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
    $app().innerHTML = html;
  }

  /* ---------------- play ---------------- */
  function clearTimer() {
    if (run && run._timer) { clearInterval(run._timer); run._timer = null; }
  }

  function startRun(opts) {
    clearTimer();
    var preset = L.presetOf(opts.preset || S.mix);
    var date = opts.date || todayKey();
    var mix = opts.randomMix ? L.practiceMix(D, null, preset) : L.dailyMix(D, date, preset);
    run = {
      isDaily: !!opts.isDaily, date: date, preset: preset, mode: opts.mode || 'practice',
      blitz: !!opts.blitz, archive: opts.archive || null, challenge: opts.challenge || null,
      mix: mix, idx: 0, answers: [], hintShown: false, hintHidden: [],
      _draftMag: '', _draftRar: '', _deadline: null, _deadlineIdx: -1, _timer: null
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

  function submitMag() {
    var inp = document.getElementById('mag-input');
    if (!inp) return;
    var n = L.parseNumber(inp.value);
    if (!isFinite(n) || n <= 0) { formError = t('formErrMag'); render(); return; }
    formError = '';
    clearTimer();
    var cur = run.mix[run.idx], item = cur.item;
    run.answers[run.idx] = { kind: 'mag', id: item.id, pts: L.magPoints(n, item.answer), max: 5, guess: n };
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
    if (!txt) { formError = t('formErrRar'); render(); return; }
    formError = '';
    clearTimer();
    var n = L.normalizeText(txt);
    var matched = L.findRarityAnswer(item, txt);
    var exact = matched && [matched.en, matched.es].concat(matched.aliases || []).some(function (x) { return L.normalizeText(x) === n; });
    run.answers[run.idx] = { kind: 'rarity', id: item.id, pts: matched ? L.rarityPoints(matched.tier) : 0, max: 5,
      matched: matched, text: txt, fuzzy: !!(matched && !exact) };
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
    run._draftMag = ''; run._draftRar = '';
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
          esc(L.formatNumber(ans.guess, S.lang) + ' ' + pick(item.unit)) + '</div>';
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
        var share = L.formatShare(L.rarityShareFor(item, ans.matched));
        html += '<div class="fb-answer" style="font-size:13.5px;color:var(--muted)">' + esc(tpl('fbCrowdShare', { p: share })) + '</div>';
      }
      if (ans.fuzzy) html += '<div class="hint-box">' + icon('bulb') + '<span>' + esc(t('fbFuzzyNote')) + '</span></div>';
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
        if (sug) html += '<div class="hint-box">' + icon('bulb') + '<span>' + esc(tpl('didYouMean', { name: sug.en })) + '</span></div>';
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
    else if (run.mode === 'challenge' && run.challenge) modeTag = '<span class="chip rar">' + icon('users') + esc(tpl('challengeVs', { name: run.challenge.name })) + '</span>';
    var steps = '';
    for (var di = 0; di < run.mix.length; di++) {
      var dcls = 'pdot' + (run.answers[di] ? ' done' : '') + (di === run.idx ? (ans ? ' current done' : ' current') : '');
      steps += '<i class="' + dcls + '"></i>';
    }
    var html = topbar('<button class="pill-btn round" data-action="quit" aria-label="Quit run">' + icon('x') + '</button>');
    html += '<div class="play-top"><span class="progress-meta">' + (run.idx + 1) + ' / ' + run.mix.length + '</span>' +
      '<span class="score-pill">' + esc(tpl('scoreLabel', { s: score })) + '</span></div>' +
      '<div class="steps">' + steps + '</div>';
    var kindCls = kind === 'mc' ? 'mc' : (kind === 'mag' ? 'mag' : 'rar');
    html += '<section class="card q-card">' +
      '<div class="q-tags"><span class="chip ' + kindCls + '">' + kindIcon(kind) + ' ' + esc(kindLabel(kind)) + '</span>' +
      '<span class="chip plain">' + esc(pick(CAT[item.category] || { en: item.category, es: item.category })) + '</span>' + modeTag + '</div>' +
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
        html += '<p class="q-sub">' + esc(t('qSubMag')) + '</p>' +
          '<form id="mag-form" autocomplete="off" novalidate><div class="input-row"><div class="input-wrap">' +
          '<input id="mag-input" inputmode="decimal" autocomplete="off" placeholder="' + esc(t('phMag')) + '" value="' +
          esc(run._draftMag || '') + '" aria-label="' + esc(t('fbYourGuess')) + '">' +
          '<span class="input-unit">' + esc(pick(item.unit)) + '</span></div></div>' +
          '<div class="form-error">' + esc(formError) + '</div>' +
          '<button class="btn" type="submit">' + esc(t('lockIn')) + '</button></form>';
      } else {
        html += '<p class="q-sub">' + esc(t('qSubRar')) + '</p>' +
          '<form id="rar-form" autocomplete="off" novalidate><div class="input-wrap text">' +
          '<input id="rar-input" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="' +
          esc(t('phRar')) + '" value="' + esc(run._draftRar || '') + '"></div>' +
          '<div class="form-error">' + esc(formError) + '</div>' +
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
    $app().innerHTML = html;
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
    if (r.mode === 'daily') return S.streak > 0 ? tpl('resStreak', { n: S.streak }) : t('resStreakNone');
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
    if (r.mode === 'challenge' && r.challenge) return tpl('challengeVs', { name: r.challenge.name });
    return t('dateLabelPractice');
  }

  function renderResult() {
    var r = resultView;
    if (!r) { view = 'home'; renderHome(); return; }
    var tk = todayKey();
    var html = topbar();
    html += '<section class="card result-hero">' +
      '<div class="eyebrow">' + resultEyebrow(r) + '</div>' +
      '<h1 style="font-family:var(--serif);font-size:24px;margin:8px 0 2px">' + esc(resultTitle(r)) + '</h1>' +
      '<div class="score-ring" style="--p:' + Math.round(100 * r.score / Math.max(1, r.max)) + '"><div class="score-ring-in">' +
      '<div class="result-score">' + r.score + '<small>/' + r.max + '</small></div></div></div>' +
      '<div class="result-rank">' + esc(rankFor(r.score)) + '</div>' +
      '<div class="result-marks">' + r.marks.join('') + '</div>' +
      '<div class="result-sub">' + esc(resultSubtitle(r)) + '</div>' +
      '</section>';

    if (r.challenge) {
      var c = r.challenge;
      var verdict = c.result === 'win' ? tpl('winBy', { d: c.diff }) : (c.result === 'lose' ? tpl('loseBy', { d: c.diff }) : t('tie'));
      html += '<div class="banner"><div class="banner-main">' + icon('users') + '<div><b>' + esc(tpl('challengeVs', { name: c.name })) + '</b><br>' +
        esc(tpl('challengeLine', { name: c.name, score: c.score, you: c.you })) + ' — ' + esc(verdict) + '</div></div></div>';
    }

    if (r.mode === 'daily' && S.today && S.today.date === tk && S.today.repair) {
      html += '<div class="streak-row"><span>❄️ ' + esc(tpl('repairText', { n: S.today.repair.oldStreak })) + '</span>' +
        '<button class="btn small" data-action="repair">' + esc(t('repairBtn')) + '</button></div>';
    }

    html += '<button class="btn accent" data-action="dive-log">' + icon('dive') + esc(t('diveLogBtn')) + '</button>';

    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(t('resBreakdown')) + '</div><div class="breakdown">';
    r.items.forEach(function (it) {
      var item = findItem(it.kind, it.id);
      html += '<div class="bd-row"><div class="bd-kind ' + it.kind + '">' + kindIcon(it.kind) + '</div>' +
        '<div class="bd-label">' + esc(itemTitle(it.kind, item)) + '</div>' +
        '<div class="bd-pts">' + it.pts + '/5</div></div>';
    });
    html += '</div></section>';

    // fun vote
    html += '<section class="card tight"><div class="eyebrow" style="margin-bottom:8px">' + esc(r.fun == null ? t('funQ') : t('funThanks')) + '</div>';
    if (r.fun == null) {
      html += '<div class="btn-row"><button class="btn secondary" data-action="fun" data-v="1">' + esc(t('funYes')) + '</button>' +
        '<button class="btn secondary" data-action="fun" data-v="0">' + esc(t('funNo')) + '</button></div>';
    } else {
      html += '<div class="result-sub">' + (r.fun ? esc(t('funYes')) : esc(t('funNo'))) + '</div>';
    }
    html += '</section>';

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
    $app().innerHTML = html;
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
      '<div class="result-sub" style="font-weight:700;color:var(--ink);max-width:290px;margin:0 auto">' + esc(tpl('outscored', { p: pct })) + '</div>' +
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
          (a.guess != null ? ' · ' + esc(t('fbYourGuess').toLowerCase()) + ': ' + esc(L.formatNumber(a.guess, S.lang)) : '') + '</div>';
      } else {
        var shares = L.rarityShares(item);
        var top = shares.slice(0, 6);
        if (a.matched) {
          html += '<div class="dl-stat">' + esc(tpl('crowdRar', { p: L.formatShare(L.rarityShareFor(item, a.matched)) })) + '</div>';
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
            '<div class="share-bar"><i style="width:' + w + '%"></i></div><div class="share-pct">' + L.formatShare(s.share) + '</div></div>';
        });
        html += '</div>';
      }
      html += '</section>';
    });
    html += '<button class="btn secondary" data-action="back-result">' + esc(t('backToResult')) + '</button>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
    $app().innerHTML = html;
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
    $app().innerHTML = html;
  }

  /* ---------------- modals ---------------- */
  function closeModal() {
    if (adTimer) { clearInterval(adTimer); adTimer = null; }
    chModal = null;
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
  function baseUrl() {
    var o = location.origin;
    if (!o || o === 'null') return location.href.split('?')[0].split('#')[0];
    return o + location.pathname;
  }
  function challengeLink(name) {
    var r = chModal;
    var url = baseUrl() + '?ch=' + r.score + '&chdate=' + r.date + '&chmix=' + r.preset;
    if (name) url += '&chn=' + encodeURIComponent(name);
    return url;
  }
  function openChallengeModal() {
    var r = resultView;
    if (!r) return;
    chModal = { score: r.score, date: r.date, preset: r.preset, name: '' };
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
    function draw() {
      root.innerHTML = '<div class="modal-backdrop"><div class="modal center">' +
        '<h2>' + esc(t('adTitle')) + '</h2>' +
        '<div class="ad-box"><div class="ad-label">' + esc(t('adLabel')) + '</div>' +
        '<div class="ad-count">' + (left > 0 ? left : '✓') + '</div>' +
        '<div class="ad-note">' + esc(t('adNote')) + '</div></div>' +
        '<p>' + esc(t(whyKey)) + '</p>' +
        '<button class="btn" data-ad-ok ' + (left > 0 ? 'disabled' : '') + '>' +
        (left > 0 ? esc(tpl('adWait', { s: left })) : esc(t('getHint'))) + '</button>' +
        '<button class="text-link" data-ad-cancel>' + esc(t('cancel')) + '</button></div></div>';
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
      S.adsToday.n += 1; S.metrics.hints += 1;
      saveState();
      toast(t('repaired'));
      render();
    }, 'adWhyRepair');
  }
  function onAcceptChallenge() {
    if (!CH) return;
    var ch = CH; CH = null;
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    startRun({ isDaily: false, preset: ch.mix, date: ch.date, mode: 'challenge', challenge: ch });
  }
  function onSuggest(promptId) {
    if (!run) return;
    var a = run.answers[run.idx];
    if (!a || !a.text) return;
    var arr = loadSuggestions();
    arr.push({ promptId: promptId, text: a.text, date: todayKey() });
    saveSuggestions(arr);
    S.metrics.suggestions += 1; saveState();
    openModal('<h2>' + esc(t('suggestBtn')) + '</h2><p>' + esc(t('suggestThanks')) + '</p><p><b>' + esc(a.text) + '</b></p>' +
      '<button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
  }
  function onExport() {
    exportText = JSON.stringify({ exportedAt: new Date().toISOString(), state: S, suggestions: loadSuggestions() }, null, 2);
    copyText(exportText, t('exported'), null);
    openModal('<h2>' + esc(t('exportTitle')) + '</h2><div class="fb-explain" style="white-space:pre-wrap;max-height:240px;overflow:auto;font-size:11.5px">' +
      esc(exportText) + '</div><button class="btn" data-action="modal-close">' + esc(t('close')) + '</button>');
  }

  /* ---------------- render + events ---------------- */
  function render() {
    document.documentElement.lang = S.lang;
    if (view !== 'play') clearTimer();
    if (view === 'play' && run) renderPlay();
    else if (view === 'result' && resultView) renderResult();
    else if (view === 'divelog' && diveView) renderDiveLog();
    else if (view === 'stats') renderStats();
    else { view = 'home'; renderHome(); }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el) return;
    var a = el.getAttribute('data-action');
    if (a === 'modal-close') {
      if (el.classList.contains('modal-backdrop') && ev.target !== el) return;
      closeModal(); return;
    }
    if (a === 'lang') { S.lang = S.lang === 'en' ? 'es' : 'en'; saveState(); render(); return; }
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
      copyText(url, t('linkCopied'), function () { toast(t('linkCopied')); });
      return;
    }
    if (a === 'fun') { onFun(el.getAttribute('data-v') === '1'); return; }
    if (a === 'dive-log') { diveView = resultView; S.metrics.diveLogs += 1; saveState(); view = 'divelog'; render(); return; }
    if (a === 'back-result') { view = 'result'; render(); return; }
    if (a === 'stats') { view = 'stats'; render(); return; }
    if (a === 'export') { onExport(); return; }
    if (a === 'suggest') { onSuggest(el.getAttribute('data-id')); return; }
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

  document.addEventListener('input', function (ev) {
    if (ev.target && ev.target.id === 'mag-input' && run) run._draftMag = ev.target.value;
    if (ev.target && ev.target.id === 'rar-input' && run) run._draftRar = ev.target.value;
    if (ev.target && ev.target.id === 'ch-name' && chModal) {
      var link = document.getElementById('ch-link');
      if (link) link.textContent = challengeLink(ev.target.value.trim());
    }
  });

  render();
})();
