/* Saber — PWA client module (zero dependencies).
   Owns everything that lives outside #app (which app.js morphs in place):
   - service worker registration (secure contexts only) + unobtrusive update
     prompt: a new worker waits; the light update card only appears when the
     player is not mid-round or in a modal, "Not now" snoozes it for 12 hours
     (never nags on every reload), and "Update now" posts SKIP_WAITING and
     reloads once on controllerchange with a short fallback;
   - install pill via beforeinstallprompt, or an iOS "Share → Add to Home Screen"
     hint when running in iOS Safari outside standalone mode;
   - subtle offline indicator driven by window online/offline events.
   Rendered into #pwa-ui appended to <body>, styled in styles.css. UI copy comes
   from window.SABER_I18N (same lang resolution as app.js). See docs/PWA.md. */
(function () {
  'use strict';

  var STATE_KEY = 'saber.v1';
  var INSTALL_DISMISS_KEY = 'saber.pwa.installDismissed';
  var UPDATE_SNOOZE_KEY = 'saber.pwa.updateSnoozedUntil';
  var UPDATE_SNOOZE_MS = 12 * 60 * 60 * 1000;
  var I18N = window.SABER_I18N || { en: {}, es: {} };

  var ui = null;
  var installWrap = null;
  var iosHint = null;
  var updateBar = null;
  var offlinePill = null;
  var deferredPrompt = null;
  var waitingWorker = null;
  var registration = null;
  var installAvailable = false;
  var updateReady = false;
  var updateVisible = false;
  var updateApplying = false;
  var updateFallbackTimer = null;
  var iosHintOpen = false;
  var reloading = false;

  function detectLang() {
    try {
      var q = new URLSearchParams(location.search).get('lang');
      if (q === 'es' || q === 'en') return q;
    } catch (e) {}
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (raw) {
        var state = JSON.parse(raw);
        if (state && (state.lang === 'es' || state.lang === 'en')) return state.lang;
      }
    } catch (e) {}
    var docLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (docLang.indexOf('es') === 0) return 'es';
    if (docLang.indexOf('en') === 0) return 'en';
    var nav = (navigator.language || 'en').toLowerCase();
    return nav.indexOf('es') === 0 ? 'es' : 'en';
  }

  function t(key) {
    var lang = detectLang();
    return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
  }

  function isStandalone() {
    try {
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) {}
    return window.navigator.standalone === true;
  }

  function isIos() {
    var ua = navigator.userAgent || '';
    if (/iphone|ipad|ipod/i.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }

  function isInstallDismissed() {
    try { return localStorage.getItem(INSTALL_DISMISS_KEY) === '1'; } catch (e) { return false; }
  }

  function dismissInstall() {
    try { localStorage.setItem(INSTALL_DISMISS_KEY, '1'); } catch (e) {}
  }

  function isUpdateSnoozed() {
    try {
      var until = Number(localStorage.getItem(UPDATE_SNOOZE_KEY) || 0);
      return isFinite(until) && until > Date.now();
    } catch (e) { return false; }
  }

  function snoozeUpdate() {
    try { localStorage.setItem(UPDATE_SNOOZE_KEY, String(Date.now() + UPDATE_SNOOZE_MS)); } catch (e) {}
  }

  /* Never cover an active run or a modal: app.js mirrors app view into
     body[data-view] and emits saber:ui whenever the view/modal changes. */
  function isBusyView() {
    var v = '';
    try { v = (document.body && document.body.getAttribute('data-view')) || ''; } catch (e) {}
    return v === 'play' || v === 'groups';
  }

  function isModalOpen() {
    var root = document.getElementById('modal-root');
    return !!(root && root.firstElementChild);
  }

  function applyTexts() {
    if (!ui) return;
    var nodes = ui.querySelectorAll('[data-pwa-text]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = t(nodes[i].getAttribute('data-pwa-text'));
    var arias = ui.querySelectorAll('[data-pwa-aria]');
    for (var j = 0; j < arias.length; j++) arias[j].setAttribute('aria-label', t(arias[j].getAttribute('data-pwa-aria')));
    syncBottomInset();
  }

  /* Reserve room at the bottom of #app while the floating bottom stack is
     visible so the last buttons/footer can always scroll clear of it. */
  function syncBottomInset() {
    if (!ui || !document.body) return;
    var stack = ui.querySelector('.pwa-bottom');
    var height = 0;
    if (stack) {
      for (var i = 0; i < stack.children.length; i++) {
        if (!stack.children[i].hidden) { height = stack.children[i].offsetHeight; break; }
      }
    }
    document.body.style.setProperty('--pwa-inset', height ? (height + 22) + 'px' : '0px');
  }

  function ensureUi() {
    if (ui) return ui;
    if (!document.body) return null;
    ui = document.createElement('div');
    ui.id = 'pwa-ui';
    ui.className = 'pwa-ui';
    ui.innerHTML = [
      '<div class="pwa-bottom">',
      '  <div class="pwa-offline" id="pwa-offline" role="status" aria-live="polite" hidden>',
      '    <span class="pwa-dot" aria-hidden="true"></span>',
      '    <span data-pwa-text="pwaOffline"></span>',
      '  </div>',
      '  <div class="pwa-ios-hint" id="pwa-ios-hint" role="status" hidden>',
      '    <span class="pwa-ios-ic" aria-hidden="true">',
      '      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">',
      '        <path d="M12 15V4M8.5 7.5L12 4l3.5 3.5"/><path d="M5 13.5v5.5h14v-5.5"/>',
      '      </svg>',
      '    </span>',
      '    <span class="pwa-ios-text" data-pwa-text="pwaInstallIos"></span>',
      '    <button type="button" class="pwa-btn pwa-btn-ghost" data-pwa-action="ios-close" data-pwa-text="pwaClose"></button>',
      '  </div>',
      '  <div class="pwa-update" id="pwa-update" role="status" aria-live="polite" hidden>',
      '    <span class="pwa-update-ic" aria-hidden="true">',
      '      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">',
      '        <path d="M20 11a8 8 0 0 0-14.3-3.7L4 9"/><path d="M4 5v4h4"/><path d="M4 13a8 8 0 0 0 14.3 3.7L20 15"/><path d="M20 19v-4h-4"/>',
      '      </svg>',
      '    </span>',
      '    <span class="pwa-update-msg" data-pwa-text="pwaUpdate"></span>',
      '    <div class="pwa-update-actions">',
      '      <button type="button" class="pwa-btn pwa-btn-ghost" data-pwa-action="later" data-pwa-text="pwaUpdateLater"></button>',
      '      <button type="button" class="pwa-btn pwa-btn-primary" data-pwa-action="update" data-pwa-text="pwaUpdateNow"></button>',
      '    </div>',
      '  </div>',
      '  <div class="pwa-install" id="pwa-install" hidden>',
      '    <button type="button" class="pwa-install-main" data-pwa-action="install" data-pwa-aria="pwaInstallAria">',
      '      <svg class="pwa-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
      '        <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
      '      </svg>',
      '      <span data-pwa-text="pwaInstall"></span>',
      '    </button>',
      '    <button type="button" class="pwa-install-dismiss" data-pwa-action="install-dismiss" data-pwa-aria="pwaDismiss">×</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(ui);
    installWrap = ui.querySelector('#pwa-install');
    iosHint = ui.querySelector('#pwa-ios-hint');
    updateBar = ui.querySelector('#pwa-update');
    offlinePill = ui.querySelector('#pwa-offline');
    ui.addEventListener('click', onUiClick);
    if (typeof ResizeObserver === 'function') {
      try { new ResizeObserver(syncBottomInset).observe(ui.querySelector('.pwa-bottom')); } catch (e) {}
    }
    applyTexts();
    return ui;
  }

  function syncInstall() {
    if (!installWrap) return;
    var show = installAvailable && !updateVisible && !isBusyView() && !isModalOpen() && !isStandalone() && !isInstallDismissed();
    installWrap.hidden = !show;
    if (!show) {
      iosHintOpen = false;
      if (iosHint) iosHint.hidden = true;
    } else if (iosHintOpen && isIos()) {
      iosHint.hidden = false;
    }
    syncBottomInset();
  }

  function syncUpdate() {
    if (!updateBar) return;
    var show = updateReady && !updateApplying && !isUpdateSnoozed() && !isBusyView() && !isModalOpen();
    updateBar.hidden = !show;
    updateVisible = show;
    syncInstall();
    syncBottomInset();
  }

  function showInstall() {
    if (isStandalone() || isInstallDismissed()) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () { showInstall(); });
      return;
    }
    ensureUi();
    installAvailable = true;
    syncInstall();
  }

  function hideInstall() {
    installAvailable = false;
    iosHintOpen = false;
    if (installWrap) installWrap.hidden = true;
    if (iosHint) iosHint.hidden = true;
    syncBottomInset();
  }

  function showUpdate(worker) {
    waitingWorker = worker;
    ensureUi();
    updateReady = true;
    syncUpdate();
  }

  function hideUpdate() {
    updateVisible = false;
    if (updateBar) updateBar.hidden = true;
    syncInstall();
    syncBottomInset();
  }

  function resetUpdateButton() {
    if (!updateBar) return;
    var btn = updateBar.querySelector('[data-pwa-action="update"]');
    if (!btn) return;
    btn.disabled = false;
    btn.textContent = t('pwaUpdateNow');
  }

  function applyUpdate() {
    if (!waitingWorker || updateApplying) return;
    updateApplying = true;
    reloading = true;
    if (updateBar) {
      var btn = updateBar.querySelector('[data-pwa-action="update"]');
      if (btn) { btn.disabled = true; btn.textContent = t('pwaUpdating'); }
    }
    try {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } catch (e) {
      updateApplying = false;
      reloading = false;
      resetUpdateButton();
      syncUpdate();
      return;
    }
    if (updateFallbackTimer) clearTimeout(updateFallbackTimer);
    updateFallbackTimer = setTimeout(function () {
      updateFallbackTimer = null;
      if (!reloading) return;
      reloading = false;
      try { location.reload(); } catch (e) {}
    }, 2000);
  }

  function onInstallClick() {
    if (deferredPrompt) {
      var promptEvent = deferredPrompt;
      deferredPrompt = null;
      hideInstall();
      try {
        promptEvent.prompt();
        if (promptEvent.userChoice && typeof promptEvent.userChoice.then === 'function') {
          promptEvent.userChoice.then(function () {}, function () {});
        }
      } catch (e) {}
      return;
    }
    if (isIos()) {
      iosHintOpen = !iosHintOpen;
      if (iosHint) iosHint.hidden = !iosHintOpen;
      syncBottomInset();
    }
  }

  function onUiClick(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-pwa-action]') : null;
    if (!el) return;
    var action = el.getAttribute('data-pwa-action');
    if (action === 'install') onInstallClick();
    else if (action === 'install-dismiss') { dismissInstall(); hideInstall(); }
    else if (action === 'ios-close') { iosHintOpen = false; if (iosHint) iosHint.hidden = true; syncBottomInset(); }
    else if (action === 'update') applyUpdate();
    else if (action === 'later') { snoozeUpdate(); hideUpdate(); }
  }

  function syncOffline() {
    var offline = navigator.onLine === false;
    if (!offline) {
      if (offlinePill) offlinePill.hidden = true;
      syncBottomInset();
      return;
    }
    ensureUi();
    if (offlinePill) offlinePill.hidden = false;
    syncBottomInset();
  }

  function isSecure() {
    if (typeof window.isSecureContext === 'boolean') return window.isSecureContext;
    var host = location.hostname;
    return location.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !isSecure()) return;
    var sw = navigator.serviceWorker;
    sw.addEventListener('controllerchange', function () {
      if (!reloading) return;
      reloading = false;
      if (updateFallbackTimer) { clearTimeout(updateFallbackTimer); updateFallbackTimer = null; }
      try { location.reload(); } catch (e) {}
    });
    sw.register('/sw.js').then(function (reg) {
      registration = reg;
      if (reg.waiting) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed' && sw.controller) showUpdate(worker);
        });
      });
    }).catch(function () {});
  }

  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    deferredPrompt = ev;
    showInstall();
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    hideInstall();
  });

  window.addEventListener('online', syncOffline);
  window.addEventListener('offline', syncOffline);

  function init() {
    syncOffline();
    if (isIos() && !isStandalone() && !isInstallDismissed()) showInstall();
    registerServiceWorker();
    if (window.MutationObserver) {
      try {
        new MutationObserver(function () { applyTexts(); })
          .observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
      } catch (e) {}
    }
    document.addEventListener('saber:ui', function () {
      syncUpdate();
      syncInstall();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      syncUpdate();
      syncInstall();
      if (registration && navigator.onLine !== false) {
        try { registration.update().catch(function () {}); } catch (e) {}
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
