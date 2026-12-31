/* Saber — cookie / storage consent manager (zero dependencies, UMD).
 *
 * Launch state: analytics and ads are disabled on the server (/api/config
 * consent flags are false), so only strictly necessary storage is used and NO
 * banner is shown or stored. The path is ready for later: when the server
 * enables a non-essential category, this module shows a consent banner with
 * equally prominent Accept all / Reject all, granular settings, no pre-ticked
 * boxes, stores proof of the choice in localStorage['saber.consent.v1'] (which
 * is documented in the cookie policy) and exposes openSettings() so consent can
 * be changed or withdrawn just as easily.
 *
 * Browser: window.SaberConsent singleton auto-initialises.
 * Node tests: require('../public/consent.js') -> { createConsentManager, ... }
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'saber.consent.v1';
  var CONSENT_VERSION = '1.0';

  var TEXT = {
    en: {
      bannerAria: 'Cookie consent',
      bannerTitle: 'Cookies on Saber',
      bannerBody: 'We would like to use optional analytics and advertising cookies. Strictly necessary storage stays on. You can accept all, reject all, or choose per category — rejecting works just as well.',
      acceptAll: 'Accept all',
      rejectAll: 'Reject all',
      settings: 'Settings',
      saveChoices: 'Save choices',
      cancel: 'Cancel',
      close: 'Close',
      settingsTitle: 'Cookie settings',
      settingsBody: 'Choose which optional categories you allow. You can change or withdraw your choice at any time from this button in the footer.',
      necessaryTitle: 'Strictly necessary',
      necessaryBody: 'Sign-in session cookies and local game state. Always on so the game and optional login work.',
      analyticsTitle: 'Analytics',
      analyticsBody: 'Helps us understand which features are used.',
      adsTitle: 'Advertising',
      adsBody: 'Allows personalised or measured advertising where offered.',
      saved: 'Your cookie choice has been saved.',
      noOptional: 'No optional cookies are used today. Only strictly necessary storage is active.',
      cookiePolicy: 'Cookie policy',
      privacyPolicy: 'Privacy policy'
    },
    es: {
      bannerAria: 'Consentimiento de cookies',
      bannerTitle: 'Cookies en Saber',
      bannerBody: 'Nos gustaría usar cookies opcionales de analítica y publicidad. El almacenamiento estrictamente necesario sigue activo. Puedes aceptar todo, rechazar todo o elegir por categoría: rechazar funciona igual de bien.',
      acceptAll: 'Aceptar todo',
      rejectAll: 'Rechazar todo',
      settings: 'Configuración',
      saveChoices: 'Guardar elección',
      cancel: 'Cancelar',
      close: 'Cerrar',
      settingsTitle: 'Configuración de cookies',
      settingsBody: 'Elige qué categorías opcionales permites. Puedes cambiar o retirar tu elección en cualquier momento desde este botón del pie de página.',
      necessaryTitle: 'Estrictamente necesarias',
      necessaryBody: 'Cookies de sesión para el inicio de sesión y estado local del juego. Siempre activas para que el juego y el acceso opcional funcionen.',
      analyticsTitle: 'Analítica',
      analyticsBody: 'Nos ayuda a entender qué funciones se usan.',
      adsTitle: 'Publicidad',
      adsBody: 'Permite publicidad personalizada o medida cuando se ofrezca.',
      saved: 'Tu elección de cookies se ha guardado.',
      noOptional: 'Hoy no se usan cookies opcionales. Solo está activo el almacenamiento estrictamente necesario.',
      cookiePolicy: 'Política de cookies',
      privacyPolicy: 'Política de privacidad'
    }
  };

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeConfig(raw) {
    var source = raw && typeof raw === 'object' ? raw : {};
    var consent = source.consent && typeof source.consent === 'object' ? source.consent : source;
    return {
      version: typeof consent.version === 'string' && consent.version ? consent.version : CONSENT_VERSION,
      analytics: consent.analytics === true,
      ads: consent.ads === true
    };
  }

  function renderBannerHtml(lang, config, prefs) {
    var t = TEXT[lang === 'es' ? 'es' : 'en'];
    var locale = lang === 'es' ? 'es' : 'en';
    var cookieHref = locale === 'es' ? '/es/cookies' : '/cookies';
    var privacyHref = locale === 'es' ? '/es/privacidad' : '/privacy';
    return '<div class="consent-banner" role="dialog" aria-live="polite" aria-label="' + escapeHtml(t.bannerAria) + '" data-consent-banner>' +
      '<div class="consent-inner">' +
      '<div class="consent-copy"><b class="consent-title">' + escapeHtml(t.bannerTitle) + '</b>' +
      '<p>' + escapeHtml(t.bannerBody) + '</p>' +
      '<div class="consent-links"><a href="' + cookieHref + '">' + escapeHtml(t.cookiePolicy) + '</a> · <a href="' + privacyHref + '">' + escapeHtml(t.privacyPolicy) + '</a></div></div>' +
      '<div class="consent-actions">' +
      '<button type="button" class="btn small consent-btn" data-consent-action="accept-all">' + escapeHtml(t.acceptAll) + '</button>' +
      '<button type="button" class="btn small consent-btn" data-consent-action="reject-all">' + escapeHtml(t.rejectAll) + '</button>' +
      '<button type="button" class="text-link consent-settings-link" data-consent-action="open-settings">' + escapeHtml(t.settings) + '</button>' +
      '</div></div></div>';
  }

  function renderSettingsHtml(lang, config, prefs) {
    var t = TEXT[lang === 'es' ? 'es' : 'en'];
    var required = !!(config.analytics || config.ads);
    var rows = '<div class="consent-cat consent-cat-required">' +
      '<label><input type="checkbox" checked disabled aria-disabled="true"> <span><b>' + escapeHtml(t.necessaryTitle) + '</b><small>' + escapeHtml(t.necessaryBody) + '</small></span></label>' +
      '</div>';
    if (config.analytics) {
      rows += '<div class="consent-cat"><label><input type="checkbox" data-consent-cat="analytics"' + (prefs.analytics ? ' checked' : '') + '> <span><b>' + escapeHtml(t.analyticsTitle) + '</b><small>' + escapeHtml(t.analyticsBody) + '</small></span></label></div>';
    }
    if (config.ads) {
      rows += '<div class="consent-cat"><label><input type="checkbox" data-consent-cat="ads"' + (prefs.ads ? ' checked' : '') + '> <span><b>' + escapeHtml(t.adsTitle) + '</b><small>' + escapeHtml(t.adsBody) + '</small></span></label></div>';
    }
    var footerNote = required ? t.settingsBody : t.noOptional;
    return '<div class="consent-panel-backdrop" data-consent-backdrop>' +
      '<div class="consent-panel" role="dialog" aria-modal="true" aria-label="' + escapeHtml(t.settingsTitle) + '">' +
      '<h2>' + escapeHtml(t.settingsTitle) + '</h2>' +
      '<p>' + escapeHtml(footerNote) + '</p>' +
      '<div class="consent-cats">' + rows + '</div>' +
      '<div class="consent-actions consent-actions-panel">' +
      (required ? '<button type="button" class="btn small consent-btn" data-consent-action="save-preferences">' + escapeHtml(t.saveChoices) + '</button>' : '') +
      (required ? '<button type="button" class="btn small consent-btn" data-consent-action="accept-all">' + escapeHtml(t.acceptAll) + '</button>' : '') +
      (required ? '<button type="button" class="btn small consent-btn" data-consent-action="reject-all">' + escapeHtml(t.rejectAll) + '</button>' : '') +
      '<button type="button" class="btn small secondary" data-consent-action="close-settings">' + escapeHtml(t.close) + '</button>' +
      '</div></div></div>';
  }

  function detectLang(doc, storage) {
    try {
      if (global.location && global.location.search) {
        var q = new URLSearchParams(global.location.search).get('lang');
        if (q === 'es' || q === 'en') return q;
      }
    } catch (e) { /* ignore */ }
    try {
      var raw = storage && typeof storage.getItem === 'function' ? storage.getItem('saber.v1') : null;
      if (raw) {
        var state = JSON.parse(raw);
        if (state && (state.lang === 'es' || state.lang === 'en')) return state.lang;
      }
    } catch (e) { /* ignore */ }
    try {
      var docLang = String((doc && doc.documentElement && doc.documentElement.getAttribute('lang')) || '').toLowerCase();
      if (docLang.indexOf('es') === 0) return 'es';
      if (docLang.indexOf('en') === 0) return 'en';
    } catch (e) { /* ignore */ }
    try {
      var nav = String((global.navigator && global.navigator.language) || 'en').toLowerCase();
      return nav.indexOf('es') === 0 ? 'es' : 'en';
    } catch (e) { return 'en'; }
  }

  function createConsentManager(options) {
    options = options || {};
    var storage = options.storage;
    if (storage === undefined) {
      try { storage = global.localStorage || null; } catch (e) { storage = null; }
    }
    var doc = options.document || (global.document || null);
    var now = typeof options.now === 'function' ? options.now : function () { return Date.now(); };
    var config = normalizeConfig(options.config || {});
    var lang = options.lang === 'es' ? 'es' : (options.lang === 'en' ? 'en' : detectLang(doc, storage));
    var root = null;
    var panelOpen = false;
    var memoryRecord = null;
    var initialized = false;
    var listenersAttached = false;

    function storageGet(key) {
      try {
        if (storage && typeof storage.getItem === 'function') {
          var value = storage.getItem(key);
          if (value != null) return value;
        }
      } catch (e) { /* storage blocked */ }
      return memoryRecord && memoryRecord.key === key ? memoryRecord.value : null;
    }
    function storageSet(key, value) {
      memoryRecord = { key: key, value: value };
      try {
        if (storage && typeof storage.setItem === 'function') storage.setItem(key, value);
      } catch (e) { /* storage blocked: memory fallback still honours choice */ }
    }
    function storageRemove(key) {
      memoryRecord = null;
      try {
        if (storage && typeof storage.removeItem === 'function') storage.removeItem(key);
      } catch (e) { /* ignore */ }
    }

    function requiredCategories() {
      var out = [];
      if (config.analytics) out.push('analytics');
      if (config.ads) out.push('ads');
      return out;
    }
    function requiresConsent() {
      return requiredCategories().length > 0;
    }
    function readRecord() {
      var raw = storageGet(STORAGE_KEY);
      if (!raw) return null;
      try {
        var rec = JSON.parse(raw);
        return rec && typeof rec === 'object' ? rec : null;
      } catch (e) {
        return null;
      }
    }
    function validRecord(rec) {
      return !!(rec && rec.version === config.version && rec.categories && typeof rec.categories === 'object');
    }
    function hasDecision() {
      return requiresConsent() && validRecord(readRecord());
    }
    function needsBanner() {
      return requiresConsent() && !hasDecision();
    }
    function getPreferences() {
      var prefs = { necessary: true, analytics: false, ads: false };
      if (!requiresConsent()) return prefs;
      var rec = readRecord();
      if (validRecord(rec)) {
        prefs.analytics = config.analytics && rec.categories.analytics === true;
        prefs.ads = config.ads && rec.categories.ads === true;
      }
      return prefs;
    }
    function save(prefs, source) {
      var next = {
        version: config.version,
        timestamp: new Date(now()).toISOString(),
        categories: {
          analytics: config.analytics && !!(prefs && prefs.analytics),
          ads: config.ads && !!(prefs && prefs.ads)
        },
        source: source || 'preferences'
      };
      if (!requiresConsent()) {
        // Never write consent storage while only strictly necessary storage is
        // used: there is nothing to ask or remember at launch.
        return null;
      }
      storageSet(STORAGE_KEY, JSON.stringify(next));
      panelOpen = false;
      emit();
      if (root) render();
      return next;
    }
    function acceptAll() {
      return save({ analytics: true, ads: true }, 'accept_all');
    }
    function rejectAll() {
      return save({ analytics: false, ads: false }, 'reject_all');
    }
    function savePreferences(prefs, source) {
      prefs = prefs || {};
      return save({ analytics: prefs.analytics === true, ads: prefs.ads === true }, source || 'preferences');
    }
    function hasConsent(category) {
      if (category === 'necessary') return true;
      if (category !== 'analytics' && category !== 'ads') return false;
      return requiresConsent() ? getPreferences()[category] === true : false;
    }
    function canLoad(category) {
      if (category === 'necessary') return true;
      if (category === 'analytics') return config.analytics && hasConsent('analytics');
      if (category === 'ads') return config.ads && hasConsent('ads');
      return false;
    }
    function getState() {
      var prefs = getPreferences();
      return {
        version: config.version,
        required: requiresConsent(),
        decided: hasDecision(),
        needsBanner: needsBanner(),
        preferences: prefs,
        consent: { necessary: true, analytics: prefs.analytics, ads: prefs.ads },
        categories: requiredCategories()
      };
    }
    function configure(raw) {
      config = normalizeConfig(raw);
      return getState();
    }
    function emit() {
      if (!doc || typeof doc.dispatchEvent !== 'function') return;
      try {
        var event;
        if (typeof global.CustomEvent === 'function') event = new global.CustomEvent('saber:consent', { detail: getState() });
        else {
          event = doc.createEvent('CustomEvent');
          event.initCustomEvent('saber:consent', false, false, getState());
        }
        doc.dispatchEvent(event);
      } catch (e) { /* ignore */ }
    }

    function setRoot(nextRoot) {
      root = nextRoot || null;
      if (root && !listenersAttached && typeof root.addEventListener === 'function') {
        listenersAttached = true;
        root.addEventListener('click', function (ev) {
          var target = ev && ev.target && typeof ev.target.closest === 'function'
            ? ev.target.closest('[data-consent-action]')
            : null;
          if (!target) {
            if (ev && ev.target && ev.target.hasAttribute && ev.target.hasAttribute('data-consent-backdrop')) {
              panelOpen = false;
              render();
            }
            return;
          }
          var action = target.getAttribute('data-consent-action');
          if (action === 'accept-all') { panelOpen = false; acceptAll(); }
          else if (action === 'reject-all') { panelOpen = false; rejectAll(); }
          else if (action === 'open-settings') { panelOpen = true; render(); }
          else if (action === 'close-settings') { panelOpen = false; render(); }
          else if (action === 'save-preferences') {
            var prefs = { analytics: false, ads: false };
            var boxes = typeof root.querySelectorAll === 'function' ? root.querySelectorAll('[data-consent-cat]') : [];
            for (var i = 0; i < boxes.length; i++) {
              var key = boxes[i].getAttribute('data-consent-cat');
              if (key === 'analytics' || key === 'ads') prefs[key] = !!boxes[i].checked;
            }
            panelOpen = false;
            savePreferences(prefs, 'preferences');
          }
        });
      }
    }
    function render() {
      if (!root) return;
      if (panelOpen) root.innerHTML = renderSettingsHtml(lang, config, getPreferences());
      else if (needsBanner()) root.innerHTML = renderBannerHtml(lang, config, getPreferences());
      else root.innerHTML = '';
    }
    function openSettings() {
      panelOpen = true;
      if (root) render();
      return getState();
    }
    function closeSettings() {
      panelOpen = false;
      if (root) render();
      return getState();
    }
    function refresh() {
      lang = options.lang === 'es' ? 'es' : (options.lang === 'en' ? 'en' : detectLang(doc, storage));
      render();
      return getState();
    }
    function resetConsent() {
      storageRemove(STORAGE_KEY);
      panelOpen = false;
      render();
      emit();
      return getState();
    }
    function init(opts) {
      opts = opts || {};
      if (opts.config) configure(opts.config);
      if (opts.lang === 'es' || opts.lang === 'en') lang = opts.lang;
      if (opts.root) setRoot(opts.root);
      else if (!root && doc) setRoot(doc.getElementById ? doc.getElementById('consent-root') : null);
      if (!initialized && !opts.config && global.fetch && doc) {
        initialized = true;
        return Promise.resolve()
          .then(function () { return global.fetch('/api/config', { credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store' }); })
          .then(function (res) { return res && res.ok ? res.json() : null; })
          .then(function (data) { if (data) configure(data); render(); emit(); return getState(); })
          .catch(function () { render(); return getState(); });
      }
      initialized = true;
      render();
      emit();
      return Promise.resolve(getState());
    }

    return {
      init: init,
      configure: configure,
      setRoot: setRoot,
      render: render,
      refresh: refresh,
      openSettings: openSettings,
      closeSettings: closeSettings,
      acceptAll: acceptAll,
      rejectAll: rejectAll,
      savePreferences: savePreferences,
      resetConsent: resetConsent,
      needsBanner: needsBanner,
      hasDecision: hasDecision,
      requiresConsent: requiresConsent,
      isActive: requiresConsent,
      hasConsent: hasConsent,
      canLoad: canLoad,
      getState: getState,
      getPreferences: getPreferences,
      getConfig: function () { return { version: config.version, analytics: config.analytics, ads: config.ads }; }
    };
  }

  function mountBrowserSingleton() {
    if (!global || typeof global.document === 'undefined') return null;
    var manager = createConsentManager();
    global.SaberConsent = manager;
    function start() {
      if (!global.document.getElementById('consent-root')) {
        var rootEl = global.document.createElement('div');
        rootEl.id = 'consent-root';
        (global.document.body || global.document.documentElement).appendChild(rootEl);
      }
      manager.init().catch(function () { /* consent UI must never break the game */ });
    }
    try {
      if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', start);
      else start();
    } catch (e) { /* ignore */ }
    return manager;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    CONSENT_VERSION: CONSENT_VERSION,
    TEXT: TEXT,
    createConsentManager: createConsentManager,
    renderBannerHtml: renderBannerHtml,
    renderSettingsHtml: renderSettingsHtml,
    detectLang: detectLang
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined' && window === global) mountBrowserSingleton();
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
