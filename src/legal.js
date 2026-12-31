/* Saber — bilingual legal pages (EN / Spain-Spanish), operator identity and
   cookie/data inventory metadata. Zero dependencies.

   The pages are server-rendered at stable, crawlable URLs so they work without
   JavaScript and carry their own canonical/hreflang/Open Graph/Twitter/JSON-LD
   metadata using the runtime SITE_URL. Operator identity fields come from the
   environment (see loadConfig / .env.example); missing values render as clearly
   marked, non-linked placeholders naming the env var that configures them.

   This is product/compliance copy, not legal advice: have Spanish counsel review
   the final pages before relying on them. See docs/LEGAL_PRIVACY.md. */
'use strict';

const LEGAL_VERSION = '1.0';
const LEGAL_LAST_UPDATED = '2026-12-31';
const SITE_NAME = 'Saber';

const PAGE_DEFINITIONS = [
  {
    id: 'legal',
    paths: { en: '/legal', es: '/es/aviso-legal' },
    labels: { en: 'Legal notice', es: 'Aviso legal' },
    titles: {
      en: 'Legal Notice — Saber',
      es: 'Aviso legal — Saber'
    },
    descriptions: {
      en: 'Saber legal notice (LSSI-CE art. 10): operator identity, hosting, intellectual property, link policy and applicable law.',
      es: 'Aviso legal de Saber (art. 10 LSSI-CE): identidad del operador, alojamiento, propiedad intelectual, política de enlaces y legislación aplicable.'
    }
  },
  {
    id: 'privacy',
    paths: { en: '/privacy', es: '/es/privacidad' },
    labels: { en: 'Privacy', es: 'Privacidad' },
    titles: {
      en: 'Privacy Policy — Saber',
      es: 'Política de privacidad — Saber'
    },
    descriptions: {
      en: 'How Saber processes personal data under the GDPR and Spain’s LOPDGDD: purposes, legal bases, retention, transfers, your rights and account deletion.',
      es: 'Cómo trata Saber los datos personales conforme al RGPD y la LOPDGDD: fines, bases jurídicas, conservación, transferencias, tus derechos y eliminación de cuenta.'
    }
  },
  {
    id: 'cookies',
    paths: { en: '/cookies', es: '/es/cookies' },
    labels: { en: 'Cookies', es: 'Cookies' },
    titles: {
      en: 'Cookie Policy — Saber',
      es: 'Política de cookies — Saber'
    },
    descriptions: {
      en: 'Saber’s cookie and device-storage policy (LSSI-CE art. 22.2, ePrivacy): strictly necessary cookies, localStorage inventory and no tracking for now.',
      es: 'Política de cookies y almacenamiento del dispositivo de Saber (art. 22.2 LSSI-CE, ePrivacy): cookies necesarias, inventario de localStorage y sin rastreo por ahora.'
    }
  },
  {
    id: 'terms',
    paths: { en: '/terms', es: '/es/terminos' },
    labels: { en: 'Terms of Use', es: 'Términos de uso' },
    titles: {
      en: 'Terms of Use — Saber',
      es: 'Términos de uso — Saber'
    },
    descriptions: {
      en: 'Saber’s terms of use: eligibility (14+ in Spain), optional account, acceptable use and UGC, editorial notes, EU consumer rules and liability.',
      es: 'Términos de uso de Saber: edad mínima (14 años en España), cuenta opcional, uso aceptable y contenido de usuarios, notas editoriales, consumo en la UE y responsabilidad.'
    }
  },
  {
    id: 'delete-account',
    paths: { en: '/delete-account', es: '/es/eliminar-cuenta' },
    labels: { en: 'Account deletion', es: 'Eliminar cuenta' },
    titles: {
      en: 'Delete your account and data — Saber',
      es: 'Eliminar tu cuenta y tus datos — Saber'
    },
    descriptions: {
      en: 'How to delete your Saber account and data in the app or without installing it, what is deleted, what is retained and how long backups take.',
      es: 'Cómo eliminar tu cuenta y tus datos de Saber desde la app o sin instalarla, qué se borra, qué se conserva y cuánto tardan las copias de seguridad.'
    }
  },
  {
    id: 'contact',
    paths: { en: '/contact', es: '/es/contacto' },
    labels: { en: 'Contact', es: 'Contacto' },
    titles: {
      en: 'Contact and support — Saber',
      es: 'Contacto y soporte — Saber'
    },
    descriptions: {
      en: 'Contact Saber for support, privacy requests, account deletion, abuse reports, security disclosure or accessibility feedback.',
      es: 'Contacta con Saber para soporte, solicitudes de privacidad, eliminación de cuenta, denuncias de abuso, seguridad o accesibilidad.'
    }
  }
];

const ROUTE_MAP = {};
for (const page of PAGE_DEFINITIONS) {
  ROUTE_MAP[page.paths.en] = { page, lang: 'en' };
  ROUTE_MAP[page.paths.es] = { page, lang: 'es' };
}

function pageById(id) {
  return PAGE_DEFINITIONS.find((p) => p.id === id) || null;
}

function pagePath(id, lang) {
  const page = pageById(id);
  if (!page) return '/';
  return page.paths[lang === 'es' ? 'es' : 'en'];
}

function normalizePathname(pathname) {
  const raw = String(pathname == null ? '' : pathname);
  if (!raw || raw === '/') return '/';
  return raw.replace(/\/+$/, '') || '/';
}

function resolveLegalPath(pathname) {
  const clean = normalizePathname(pathname);
  const hit = ROUTE_MAP[clean];
  if (!hit) return null;
  return {
    page: hit.page,
    lang: hit.lang,
    path: hit.page.paths[hit.lang],
    alternates: {
      en: hit.page.paths.en,
      es: hit.page.paths.es,
      'x-default': hit.page.paths.en
    }
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/* ---------------- operator identity + placeholders ---------------- */

const OPERATOR_FIELDS = {
  operatorName: {
    env: 'LEGAL_OPERATOR_NAME',
    configKey: 'legalOperatorName',
    label: { en: 'legal operator name', es: 'nombre legal del operador' }
  },
  operatorNif: {
    env: 'LEGAL_OPERATOR_NIF',
    configKey: 'legalOperatorNif',
    label: { en: 'NIF/CIF', es: 'NIF/CIF' }
  },
  operatorAddress: {
    env: 'LEGAL_OPERATOR_ADDRESS',
    configKey: 'legalOperatorAddress',
    label: { en: 'registered address', es: 'domicilio social' }
  },
  contactEmail: {
    env: 'LEGAL_CONTACT_EMAIL',
    configKey: 'legalContactEmail',
    label: { en: 'contact email', es: 'correo de contacto' }
  },
  privacyEmail: {
    env: 'LEGAL_PRIVACY_EMAIL',
    configKey: 'legalPrivacyEmail',
    fallback: 'contactEmail',
    label: { en: 'privacy email', es: 'correo de privacidad' }
  },
  securityEmail: {
    env: 'LEGAL_SECURITY_EMAIL',
    configKey: 'legalSecurityEmail',
    fallback: 'contactEmail',
    label: { en: 'security email', es: 'correo de seguridad' }
  }
};

function operatorValue(config, field) {
  const spec = OPERATOR_FIELDS[field];
  if (!spec || !config) return '';
  if (spec.fallback) {
    const direct = String(config[spec.configKey] == null ? '' : config[spec.configKey]).trim();
    if (direct) return direct;
    return operatorValue(config, spec.fallback);
  }
  return String(config[spec.configKey] == null ? '' : config[spec.configKey]).trim();
}

function placeholderHtml(spec, lang) {
  const locale = lang === 'es' ? 'es' : 'en';
  const text = locale === 'es'
    ? '[PENDIENTE: ' + spec.label[locale] + ' — configura ' + spec.env + ']'
    : '[PENDING: ' + spec.label[locale] + ' — set ' + spec.env + ']';
  return '<span class="legal-placeholder" data-env="' + escapeHtml(spec.env) + '">' + escapeHtml(text) + '</span>';
}

function operatorHtml(config, field, lang) {
  const spec = OPERATOR_FIELDS[field];
  if (!spec) return '';
  const value = operatorValue(config, field);
  if (!value) return placeholderHtml(spec, lang);
  return escapeHtml(value);
}

function operatorEmailHtml(config, field, lang) {
  const spec = OPERATOR_FIELDS[field];
  if (!spec) return '';
  const value = operatorValue(config, field);
  if (!value) return placeholderHtml(spec, lang);
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)) {
    return '<a href="mailto:' + escapeHtml(value) + '">' + escapeHtml(value) + '</a>';
  }
  return escapeHtml(value);
}

function dpoHtml(config, lang) {
  const name = String((config && config.legalDpoName) || '').trim();
  const email = String((config && config.legalDpoEmail) || '').trim();
  if (!name && !email) {
    return lang === 'es'
      ? 'No se ha designado Delegado de Protección de Datos (el RGPD no lo exige para este tratamiento); las cuestiones de privacidad se atienden en ' + operatorEmailHtml(config, 'privacyEmail', lang) + '.'
      : 'No Data Protection Officer has been appointed (the GDPR does not require one for this processing); privacy matters are handled at ' + operatorEmailHtml(config, 'privacyEmail', lang) + '.';
  }
  const parts = [];
  if (name) parts.push(escapeHtml(name));
  if (email) {
    parts.push(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)
      ? '<a href="mailto:' + escapeHtml(email) + '">' + escapeHtml(email) + '</a>'
      : escapeHtml(email));
  }
  return parts.join(' · ');
}

function getOperatorConfig(config) {
  const out = {};
  for (const field of Object.keys(OPERATOR_FIELDS)) {
    const spec = OPERATOR_FIELDS[field];
    const value = operatorValue(config, field);
    out[field] = { value, placeholder: !value, env: spec.env };
  }
  out.dpoName = String((config && config.legalDpoName) || '').trim();
  out.dpoEmail = String((config && config.legalDpoEmail) || '').trim();
  return out;
}

/* ---------------- inventory (also asserted by tests/legal.test.js) ---------------- */

const COOKIE_INVENTORY = [
  {
    name: 'saber_session',
    provider: 'Saber',
    purpose: { en: 'Keeps the optional Google account signed in (opaque 256-bit session token; only its SHA-256 hash is stored server-side).', es: 'Mantiene iniciada la cuenta opcional de Google (token de sesión opaco de 256 bits; en el servidor solo se guarda su hash SHA-256).' },
    type: { en: 'First-party HTTP cookie', es: 'Cookie HTTP propia' },
    duration: { en: '30 days, or until logout / account deletion', es: '30 días, o hasta cerrar sesión / eliminar la cuenta' },
    attributes: 'HttpOnly; SameSite=Lax; Path=/; Secure on HTTPS',
    necessity: { en: 'Strictly necessary for the optional sign-in and sync feature; exempt from consent but disclosed here.', es: 'Estrictamente necesaria para el inicio de sesión y la sincronización opcionales; exenta de consentimiento pero se informa aquí.' }
  },
  {
    name: 'saber_oauth',
    provider: 'Saber',
    purpose: { en: 'Binds the single-use OAuth state, PKCE verifier and OIDC nonce transaction to this browser during Google sign-in.', es: 'Vincula al navegador la transacción única de OAuth (state, verificador PKCE y nonce OIDC) durante el inicio de sesión con Google.' },
    type: { en: 'First-party HTTP cookie', es: 'Cookie HTTP propia' },
    duration: { en: '10 minutes; cleared on callback or error', es: '10 minutos; se borra al volver de Google o ante un error' },
    attributes: 'HttpOnly; SameSite=Lax; Path=/api/auth; Secure on HTTPS',
    necessity: { en: 'Strictly necessary for a secure login flow; exempt from consent but disclosed here.', es: 'Estrictamente necesaria para un inicio de sesión seguro; exenta de consentimiento pero se informa aquí.' }
  }
];

const STORAGE_INVENTORY = [
  {
    name: 'saber.v1',
    writtenBy: 'public/app.js (also read by public/pwa.js)',
    purpose: { en: 'Core game state and offline play: language, mix/category, custom formats, tournaments, streak/best/days, today, daily results (including typed rarity answers and guesses), last 80 runs in history, local metrics, adsToday and deletion tombstones.', es: 'Estado principal del juego y juego sin conexión: idioma, formato/categoría, formatos propios, torneos, racha/récord/días, ronda de hoy, resultados diarios (incluidas respuestas escritas y estimaciones), últimas 80 partidas del historial, métricas locales, adsToday y marcas de borrado.' },
    localOnly: { en: 'Stays on this device; sent to the server only if you sign in (sync) or submit a feature action.', es: 'Permanece en este dispositivo; solo se envía al servidor si inicias sesión (sincronización) o usas una función que lo requiera.' },
    duration: { en: 'Until you clear browser site data or uninstall the app', es: 'Hasta que borres los datos del sitio en el navegador o desinstales la app' }
  },
  {
    name: 'saber.v1.premerge',
    writtenBy: 'public/app.js',
    purpose: { en: 'One-time backup of local state taken before the first sync merge, so local progress is not lost.', es: 'Copia única del estado local antes de la primera fusión de sincronización, para no perder el progreso local.' },
    localOnly: { en: 'Stays on this device.', es: 'Permanece en este dispositivo.' },
    duration: { en: 'Until you clear browser site data', es: 'Hasta que borres los datos del sitio en el navegador' }
  },
  {
    name: 'saber.suggestions.v1',
    writtenBy: 'public/app.js',
    purpose: { en: 'Local copy of name-one suggestions you saved (question id, free text and date).', es: 'Copia local de las sugerencias de «nombra uno» que guardaste (id de pregunta, texto libre y fecha).' },
    localOnly: { en: 'Stored locally; the text is also sent to POST /api/suggestions when you submit it.', es: 'Se guarda en local; el texto también se envía a POST /api/suggestions al enviarlo.' },
    duration: { en: 'Until you clear browser site data', es: 'Hasta que borres los datos del sitio en el navegador' }
  },
  {
    name: 'saber.groups.v1',
    writtenBy: 'public/groups.js',
    purpose: { en: 'Recent live rooms on this device: room name, group code, display name and the secret room bearer token (pid) used to reconnect. The token is a credential, not a tracker.', es: 'Salas en directo recientes en este dispositivo: nombre de la sala, código, nombre visible y el token secreto de jugador (pid) para reconectar. El token es una credencial, no un rastreador.' },
    localOnly: { en: 'Stays on this device; used for same-origin group requests.', es: 'Permanece en este dispositivo; se usa para peticiones de salas del mismo origen.' },
    duration: { en: 'Until you clear browser site data (the room itself expires after 12 h of inactivity)', es: 'Hasta que borres los datos del sitio en el navegador (la sala caduca tras 12 h de inactividad)' }
  },
  {
    name: 'saber.pwa.installDismissed',
    writtenBy: 'public/pwa.js',
    purpose: { en: 'Remembers that you dismissed the install prompt so it is not shown again.', es: 'Recuerda que cerraste la invitación a instalar la app para no repetirla.' },
    localOnly: { en: 'Stays on this device.', es: 'Permanece en este dispositivo.' },
    duration: { en: 'Until you clear browser site data', es: 'Hasta que borres los datos del sitio en el navegador' }
  },
  {
    name: 'saber.pwa.updateSnoozedUntil',
    writtenBy: 'public/pwa.js',
    purpose: { en: 'Stores a timestamp to snooze the update prompt for 12 hours after choosing “Later”.', es: 'Guarda una marca de tiempo para posponer el aviso de actualización 12 horas tras elegir «Más tarde».' },
    localOnly: { en: 'Stays on this device.', es: 'Permanece en este dispositivo.' },
    duration: { en: 'Until you clear site data or the timestamp expires', es: 'Hasta que borres los datos del sitio o caduque la marca' }
  },
  {
    name: 'saber.consent.v1',
    writtenBy: 'public/consent.js',
    purpose: { en: 'Only written if non-essential categories (analytics or ads) are enabled and you make a choice: stores consent version, timestamp and your category choices so the banner respects them and you can withdraw or change them. Not used at the moment because no non-essential processing is active.', es: 'Solo se escribe si hay categorías no esenciales activas (analítica o anuncios) y haces una elección: guarda versión del consentimiento, fecha y tus categorías para respetarlas y poder retirarlas o cambiarlas. Actualmente no se usa porque no hay tratamientos no esenciales activos.' },
    localOnly: { en: 'Stays on this device; needed to prove and honour your consent choice.', es: 'Permanece en este dispositivo; necesario para acreditar y respetar tu elección.' },
    duration: { en: 'Until you clear site data or the consent version changes', es: 'Hasta que borres los datos del sitio o cambie la versión del consentimiento' }
  }
];

const LEGACY_STORAGE_KEYS = ['saber.auth.v1', 'saber.auth.pkce.v1'];
const SERVICE_WORKER_CACHES = ['saber-shell-*'];

/* ---------------- small HTML helpers ---------------- */

function tbl(headers, rows) {
  const head = headers.map((h) => '<th scope="col">' + h + '</th>').join('');
  const body = rows.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('\n');
  return '<div class="legal-table-wrap"><table class="legal-table"><thead><tr>' + head + '</tr></thead><tbody>\n' + body + '\n</tbody></table></div>';
}

function ul(items) {
  return '<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>';
}

function linkTo(pageId, lang, label) {
  return '<a href="' + escapeHtml(pagePath(pageId, lang)) + '">' + escapeHtml(label) + '</a>';
}

function operatorTable(config, lang) {
  const es = lang === 'es';
  const rows = [
    [es ? '<strong>Nombre legal</strong>' : '<strong>Legal name</strong>', operatorHtml(config, 'operatorName', lang)],
    [es ? '<strong>NIF/CIF</strong>' : '<strong>NIF/CIF (Spanish tax ID)</strong>', operatorHtml(config, 'operatorNif', lang)],
    [es ? '<strong>Domicilio social</strong>' : '<strong>Registered address</strong>', operatorHtml(config, 'operatorAddress', lang)],
    [es ? '<strong>Correo de contacto</strong>' : '<strong>Contact email</strong>', operatorEmailHtml(config, 'contactEmail', lang)],
    [es ? '<strong>Correo de privacidad</strong>' : '<strong>Privacy email</strong>', operatorEmailHtml(config, 'privacyEmail', lang)],
    [es ? '<strong>Actividad</strong>' : '<strong>Activity</strong>', es
      ? 'Operación de Saber, un juego gratuito de preguntas, estimaciones y «nombra uno» en el navegador, con cuentas opcionales, salas en directo y sugerencias.'
      : 'Operation of Saber, a free browser game of trivia, estimates and name-one questions, with optional accounts, live rooms and suggestions.'],
    [es ? '<strong>Registro / autorización</strong>' : '<strong>Registry / authorisation</strong>', es
      ? 'No procede: esta actividad no requiere inscripción en un registro profesional ni autorización administrativa específica.'
      : 'Not applicable: this activity does not require registration in a professional register or a specific administrative authorisation.'],
    [es ? '<strong>Alojamiento</strong>' : '<strong>Hosting provider</strong>', es
      ? 'Railway (Railway Corp.): infraestructura de servidor web y base de datos PostgreSQL.'
      : 'Railway (Railway Corp.): web server and PostgreSQL database infrastructure.']
  ];
  return tbl([es ? 'Dato' : 'Item', es ? 'Detalle' : 'Detail'], rows);
}

/* ---------------- page content ---------------- */

function legalNoticeContent(lang, config, siteUrl) {
  const es = lang === 'es';
  const controller = operatorHtml(config, 'operatorName', lang);
  const sections = [
    {
      id: 'operator',
      heading: es ? 'Identidad del operador (art. 10 LSSI-CE)' : 'Operator identity (LSSI-CE art. 10)',
      html: (es
        ? '<p>En cumplimiento del artículo 10 de la Ley 34/2002, de 11 de julio, de servicios de la sociedad de la información y de comercio electrónico (LSSI-CE), se informa de los datos del titular de este sitio web y servicio:</p>'
        : '<p>In compliance with Article 10 of Spanish Law 34/2002 of 11 July on information society and e-commerce services (LSSI-CE), the owner of this website and service provides the following information:</p>') +
        operatorTable(config, lang) +
        '<p class="legal-note">' + (es
          ? 'Sitio servido en <code>' + escapeHtml(siteUrl) + '</code>. El operador está establecido en España (Unión Europea). Los datos marcados como pendientes deben completarse mediante las variables de entorno indicadas antes de la publicación comercial o de la revisión legal.'
          : 'Site served at <code>' + escapeHtml(siteUrl) + '</code>. The operator is established in Spain (European Union). Fields marked as pending must be completed through the named environment variables before commercial publication or legal review.') + '</p>'
    },
    {
      id: 'documents',
      heading: es ? 'Documentos relacionados' : 'Related documents',
      html: '<p>' + (es
        ? 'Estas páginas forman parte de la información precontractual y de transparencia de Saber:'
        : 'These pages form part of Saber’s transparency and pre-contractual information:') + '</p>' +
        ul([
          linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + (es ? ' — tratamiento de datos y derechos.' : ' — data processing and rights.'),
          linkTo('cookies', lang, es ? 'Política de cookies' : 'Cookie Policy') + (es ? ' — cookies y almacenamiento del dispositivo.' : ' — cookies and device storage.'),
          linkTo('terms', lang, es ? 'Términos de uso' : 'Terms of Use') + (es ? ' — reglas del servicio y contenido de usuarios.' : ' — service rules and user content.'),
          linkTo('delete-account', lang, es ? 'Eliminar cuenta y datos' : 'Account and data deletion') + (es ? ' — cómo borrar tu cuenta.' : ' — how to delete your account.'),
          linkTo('contact', lang, es ? 'Contacto y soporte' : 'Contact and support') + (es ? ' — vías de contacto y moderación.' : ' — contact and moderation routes.')
        ])
    },
    {
      id: 'ip',
      heading: es ? 'Propiedad intelectual e industrial' : 'Intellectual and industrial property',
      html: es
        ? '<p>El nombre y la marca Saber, el logotipo, el diseño visual, el código de la aplicación, el banco de preguntas, las explicaciones, las traducciones y demás contenidos propios son titularidad de ' + controller + ' o se usan con autorización. Queda prohibida su reproducción, distribución, transformación o comunicación pública sin autorización previa, salvo los usos permitidos por la ley (por ejemplo, copia privada o cita con atribución).</p><p>Algunos contenidos o referencias pueden derivarse de fuentes públicas de terceros (por ejemplo, artículos de Wikipedia bajo CC BY-SA u otras obras citadas); en tal caso se respeta su licencia y atribución. Las marcas de terceros (como Google) pertenecen a sus titulares y se mencionan solo para identificar el servicio de inicio de sesión.</p>'
        : '<p>The Saber name and mark, logo, visual design, application code, question bank, explanations, translations and other original content are owned by ' + controller + ' or used with permission. Reproduction, distribution, transformation or public communication without prior permission is not allowed, except for uses permitted by law (such as private copying or quotation with attribution).</p><p>Some content or references may derive from public third-party sources (for example Wikipedia articles under CC BY-SA or other cited works); their licence and attribution are respected. Third-party marks (such as Google) belong to their owners and are named only to identify the sign-in service.</p>'
    },
    {
      id: 'links',
      heading: es ? 'Política de enlaces' : 'Link policy',
      html: es
        ? '<p>Este sitio puede enlazar a sitios o servicios de terceros (por ejemplo, el inicio de sesión de Google o fuentes citadas) por comodidad o atribución. Saber no controla esos sitios ni responde de su contenido, disponibilidad o prácticas de privacidad; se aplican sus propias condiciones. No se permite presentar Saber mediante marcos (framing) ni enlazarlo de forma que sugiera patrocinio, asociación o afiliación inexistentes.</p>'
        : '<p>This site may link to third-party sites or services (for example Google sign-in or cited sources) for convenience or attribution. Saber does not control those sites and is not responsible for their content, availability or privacy practices; their own terms apply. Framing Saber or linking to it in a way that suggests non-existent sponsorship, association or affiliation is not permitted.</p>'
    },
    {
      id: 'liability',
      heading: es ? 'Responsabilidad y disponibilidad' : 'Liability and availability',
      html: es
        ? '<p>Saber es un servicio gratuito ofrecido con diligencia razonable y con ánimo de entretenimiento y aprendizaje. El operador no garantiza la ausencia de interrupciones, errores o inexactitudes en las preguntas, ni la conservación permanente de datos locales o sincronizados, en la medida permitida por la ley. Nada en este aviso excluye o limita la responsabilidad por dolo, culpa grave, daños personales o los derechos imperativos de consumidores y usuarios. El uso de enlaces a terceros y de funciones opcionales como Google se rige por las condiciones de dichos terceros.</p>'
        : '<p>Saber is a free service provided with reasonable care for entertainment and learning. To the extent permitted by law, the operator does not guarantee uninterrupted availability, freedom from errors or accuracy of every question, nor permanent preservation of local or synced data. Nothing in this notice excludes or limits liability for wilful misconduct, gross negligence, personal injury or mandatory consumer rights. Use of third-party links and optional features such as Google sign-in is governed by those third parties’ terms.</p>'
    },
    {
      id: 'law',
      heading: es ? 'Legislación aplicable y jurisdicción' : 'Applicable law and jurisdiction',
      html: es
        ? '<p>Estas páginas y el uso de Saber se rigen por la legislación española. Si eres consumidor, también te amparan las normas imperativas de tu país de residencia habitual en la Unión Europea y puedes acudir a los juzgados y tribunales de tu domicilio. Para usuarios fuera de la Unión Europea se respetan las normas imperativas de protección al consumidor de su país cuando resulten aplicables. Antes de acudir a los tribunales puedes contactar con nosotros en ' + operatorEmailHtml(config, 'contactEmail', lang) + ' o con los organismos de consumo y resolución alternativa de litigios (ADR) competentes.</p>'
        : '<p>These pages and the use of Saber are governed by Spanish law. If you are a consumer, mandatory rules of your country of habitual residence in the European Union also protect you, and you may bring proceedings in the courts of your domicile. For users outside the European Union, mandatory consumer-protection rules of your country remain unaffected where applicable. Before going to court you can contact us at ' + operatorEmailHtml(config, 'contactEmail', lang) + ' or the competent consumer and alternative dispute resolution (ADR) bodies.</p>'
    },
    {
      id: 'language',
      heading: es ? 'Idioma, versión y actualizaciones' : 'Language, version and updates',
      html: es
        ? '<p>Las versiones en inglés y en español son igualmente auténticas. En caso de discrepancia, la versión en español prevalecerá para los usuarios en España, sin perjuicio de los derechos imperativos de otros países. Versión ' + LEGAL_VERSION + ', actualizada el ' + LEGAL_LAST_UPDATED + '. Cualquier cambio se publicará en esta página con su fecha; los cambios relevantes se anunciarán cuando corresponda.</p>'
        : '<p>The English and Spanish versions are equally authentic. In case of inconsistency, the Spanish version prevails for users in Spain, without prejudice to mandatory rights in other countries. Version ' + LEGAL_VERSION + ', last updated ' + LEGAL_LAST_UPDATED + '. Changes are posted on this page with their date; material changes will be notified where appropriate.</p>'
    }
  ];
  return {
    lead: es
      ? 'Información legal sobre el titular, el alojamiento y las condiciones de uso de Saber.'
      : 'Legal information about the owner, hosting and terms of use of Saber.',
    sections
  };
}

function privacyContent(lang, config) {
  const es = lang === 'es';
  const controller = operatorHtml(config, 'operatorName', lang);
  const sections = [
    {
      id: 'summary',
      heading: es ? 'En resumen' : 'In short',
      html: es
        ? ul([
            'Puedes jugar a Saber sin registrarte: la partida en solitario y tu progreso se guardan solo en tu dispositivo.',
            'Ahora mismo no hay anuncios, analítica ni rastreadores de terceros, y no vendemos datos personales. Solo se usan cookies y almacenamiento estrictamente necesarios.',
            'Iniciar sesión con Google es opcional y sirve para sincronizar tu progreso entre dispositivos.',
            'Las salas en directo y las sugerencias de respuestas incluyen contenido que escribes tú y otras personas; lo moderamos y lo borramos según los plazos indicados.',
            'Puedes exportar tus datos y eliminar tu cuenta desde la propia app o desde la web, y ejercer tus derechos de RGPD escribiendo a ' + operatorEmailHtml(config, 'privacyEmail', lang) + '.'
          ])
        : ul([
            'You can play Saber without an account: solo play and your progress stay on your device.',
            'There are no ads, analytics or third-party trackers right now, and we never sell personal data. Only strictly necessary cookies and storage are used.',
            'Signing in with Google is optional and enables cross-device sync.',
            'Live rooms and answer suggestions include content you and other people type in; we moderate it and delete it on the schedule below.',
            'You can export your data and delete your account in the app or on the web, and exercise your GDPR rights by writing to ' + operatorEmailHtml(config, 'privacyEmail', lang) + '.'
          ])
    },
    {
      id: 'controller',
      heading: es ? 'Responsable del tratamiento' : 'Data controller',
      html: es
        ? '<p>El responsable del tratamiento de los datos descritos en esta política es ' + controller + ', con NIF/CIF ' + operatorHtml(config, 'operatorNif', lang) + ' y domicilio en ' + operatorHtml(config, 'operatorAddress', lang) + ', establecido en España (Unión Europea). Correo de privacidad: ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Delegado de Protección de Datos: ' + dpoHtml(config, lang) + '.</p><p>Al estar establecido en España no necesitamos representante en la Unión Europea conforme al artículo 27 del RGPD. La autoridad de control principal es la Agencia Española de Protección de Datos (AEPD, <a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>), sin perjuicio de que puedas acudir a la autoridad de tu país de residencia habitual o lugar de trabajo en la UE.</p>'
        : '<p>The controller for the data described in this policy is ' + controller + ', Spanish tax ID (NIF/CIF) ' + operatorHtml(config, 'operatorNif', lang) + ', registered at ' + operatorHtml(config, 'operatorAddress', lang) + ', established in Spain (European Union). Privacy email: ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Data Protection Officer: ' + dpoHtml(config, lang) + '.</p><p>Because we are established in Spain we do not need an EU representative under Article 27 GDPR. The lead supervisory authority is the Spanish data protection authority (AEPD, <a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>), without prejudice to your right to complain to the authority of your habitual residence or place of work in the EU.</p>'
    },
    {
      id: 'data',
      heading: es ? 'Datos que tratamos, para qué y con qué base jurídica' : 'Data we process, purposes and legal bases',
      html: tbl(
        [es ? 'Tratamiento' : 'Processing', es ? 'Datos y finalidad' : 'Data and purpose', es ? 'Base jurídica (RGPD art. 6)' : 'Legal basis (GDPR art. 6)'],
        [
          [es ? 'Juego local' : 'Local gameplay', es ? 'Idioma, formato, estadísticas, racha, formatos propios, torneos, respuestas e historial guardados en el almacenamiento del navegador. Finalidad: prestar el juego y el modo sin conexión.' : 'Language, mix, stats, streak, custom formats, tournaments, answers and history in browser storage. Purpose: provide the game and offline play.', es ? 'Ejecución del servicio solicitado (art. 6.1.b) y almacenamiento técnico estrictamente necesario; no se envía al servidor salvo que uses sincronización u otra función.' : 'Performance of the requested service (Art. 6(1)(b)) and strictly necessary technical storage; not sent to the server unless you use sync or another feature.'],
          [es ? 'Cuenta opcional de Google y sincronización' : 'Optional Google account and sync', es ? 'Identificador de Google (sub), correo, verificación, nombre visible, URL de avatar, idioma y fechas; resultados diarios (incluidas respuestas escritas y estimaciones), partidas, ajustes, formatos propios y torneos. Finalidad: iniciar sesión y sincronizar tu progreso entre dispositivos.' : 'Google subject id, email, verification flag, display name, avatar URL, locale and timestamps; daily results (including typed answers and estimates), runs, settings, custom formats and tournaments. Purpose: sign in and sync your progress across devices.', es ? 'Ejecución del contrato o servicio solicitado (art. 6.1.b). Iniciar sesión es opcional; el juego como invitado sigue disponible.' : 'Performance of the contract/requested service (Art. 6(1)(b)). Sign-in is optional; guest play remains available.'],
          [es ? 'Inicio de sesión con Google' : 'Google sign-in', es ? 'El intercambio OAuth y tu perfil son tratados por Google conforme a sus propias políticas; nosotros recibimos los datos de perfil indicados y nunca guardamos tokens de acceso o refresco de Google.' : 'The OAuth exchange and your profile are processed by Google under its own policies; we receive the profile data above and never store Google access or refresh tokens.', es ? 'Ejecución del servicio de inicio de sesión (art. 6.1.b).' : 'Performance of the sign-in service (Art. 6(1)(b)).'],
          [es ? 'Salas en directo' : 'Live rooms', es ? 'Nombre de la sala, nombres visibles (hasta 24 caracteres), respuestas (incluido texto libre), puntuaciones, estado de la sala y código; las salas caducan a las 12 h de inactividad y las partidas terminadas se conservan 30 días. Finalidad: multijugador en tiempo real y prevención de abusos.' : 'Room name, display names (up to 24 characters), answers (including free text), scores, host state and room code; rooms expire after 12 h of inactivity and finished match snapshots are kept for 30 days. Purpose: real-time multiplayer and abuse prevention.', es ? 'Ejecución del servicio (art. 6.1.b) e interés legítimo en la seguridad y prevención de abusos (art. 6.1.f).' : 'Performance of the service (Art. 6(1)(b)) and legitimate interest in security and abuse prevention (Art. 6(1)(f)).'],
          [es ? 'Sugerencias de respuestas («nombra uno»)' : 'Answer suggestions (name-one)', es ? 'Identificador de la pregunta y texto libre que envías (máximo 200 caracteres), idioma, fecha y, si inicias sesión, vínculo con tu cuenta. Finalidad: revisar y mejorar el banco de respuestas y moderar abusos. Puedes retirar tu consentimiento escribiendo a privacidad; las sugerencias vinculadas a tu cuenta se borran al eliminarla.' : 'Question id and free text you submit (up to 200 characters), language, date and, when signed in, a link to your account. Purpose: review and improve the answer bank and moderate abuse. You can withdraw consent by emailing privacy; suggestions linked to your account are deleted with it.', es ? 'Tu consentimiento al enviarla (art. 6.1.a).' : 'Your consent when submitting (Art. 6(1)(a)).'],
          [es ? 'Seguridad, límites de uso y registros' : 'Security, rate limiting and logs', es ? 'La IP se procesa solo en memoria para limitar sugerencias (30/10 min); los registros de la aplicación contienen método, ruta sin parámetros, estado, duración, id de petición y fecha, sin IP, cookies ni cuerpo. La infraestructura de alojamiento puede registrar IP y metadatos de conexión según sus políticas.' : 'IP addresses are processed only in memory to rate-limit suggestions (30/10 min); application logs contain method, path without query, status, duration, request id and timestamp, with no IP, cookies or body. Hosting infrastructure may log IP addresses and connection metadata under its own policies.', es ? 'Interés legítimo en la seguridad y prevención del abuso (art. 6.1.f).' : 'Legitimate interest in security and abuse prevention (Art. 6(1)(f)).'],
          [es ? 'Estadísticas de la comunidad y analítica' : 'Crowd stats and analytics', es ? 'Actualmente no se recogen estadísticas de la comunidad en el servidor: el análisis de la ronda se simula en el dispositivo. Si en el futuro añadimos analítica o publicidad, actualizaremos esta política y pediremos consentimiento previo cuando sea obligatorio.' : 'No server-side crowd statistics are collected today: the Dive Log is simulated on the device. If we add analytics or ads later, we will update this policy and ask for consent first where required.', es ? 'Consentimiento (art. 6.1.a) cuando corresponda; el interés legítimo solo para contadores agregados sin identificadores si se decide así y se documenta.' : 'Consent (Art. 6(1)(a)) where required; legitimate interest only for aggregate counters without identifiers if adopted and documented.'],
          [es ? 'Pagos (si se activan)' : 'Payments (if enabled)', es ? 'Actualmente no hay pagos reales; la tienda es una demo claramente etiquetada. Si se activan, se informará del proveedor de pago, los datos de facturación y la base jurídica contractual y legal antes de cobrar.' : 'There are no real payments today; the shop is a clearly labelled demo. If enabled, the payment provider, billing data and contractual/legal bases will be disclosed before any charge.', es ? 'Ejecución del contrato y obligaciones legales (art. 6.1.b y 6.1.c).' : 'Contract performance and legal obligations (Art. 6(1)(b) and 6(1)(c)).']
        ]
      )
    },
    {
      id: 'recipients',
      heading: es ? 'Destinatarios y encargados del tratamiento' : 'Recipients and subprocessors',
      html: '<p>' + (es
        ? 'No vendemos datos personales ni los compartimos con redes publicitarias. Los proveedores que actúan como encargados del tratamiento son:'
        : 'We do not sell personal data or share it with advertising networks. Our processors are:') + '</p>' +
        tbl(
          [es ? 'Proveedor' : 'Provider', es ? 'Función' : 'Role', es ? 'Datos' : 'Data', es ? 'Ubicación y garantías' : 'Location and safeguards'],
          [
            ['Railway (Railway Corp.)', es ? 'Alojamiento web y base de datos PostgreSQL' : 'Web hosting and PostgreSQL database', es ? 'Datos de la cuenta, sincronización, salas, sugerencias y registros de la aplicación' : 'Account data, sync, rooms, suggestions and application logs', es ? 'Instalaciones de Railway; puede implicar acceso fuera del EEE con garantías del capítulo V del RGPD (véase «Transferencias internacionales»).' : 'Railway facilities; may involve access outside the EEA with GDPR Chapter V safeguards (see “International transfers”).'],
            ['Google (Google LLC)', es ? 'Inicio de sesión OAuth y carga del avatar si eliges iniciar sesión' : 'OAuth sign-in and avatar loading if you choose to sign in', es ? 'Perfil básico (sub, correo, nombre, avatar, idioma); tu IP al interactuar con Google y al cargar el avatar alojado en googleusercontent.com' : 'Basic profile (sub, email, name, avatar, locale); your IP when interacting with Google and loading the avatar hosted on googleusercontent.com', es ? 'Google actúa como responsable independiente del inicio de sesión conforme a su política de privacidad; Google LLC está en EE. UU. y aplica sus propias garantías de transferencia.' : 'Google acts as an independent controller for sign-in under its privacy policy; Google LLC is in the US and applies its own transfer safeguards.']
          ]
        ) +
        '<p>' + (es
          ? 'También podemos comunicar datos a autoridades públicas cuando exista una obligación legal válida. Actualmente no hay proveedor de correo, analítica, publicidad ni pagos; si contratamos alguno, lo añadiremos aquí y en la política de cookies antes de usarlo.'
          : 'We may also disclose data to public authorities where a valid legal obligation exists. There is no email, analytics, advertising or payment provider today; if we bring one on, we will list it here and in the cookie policy before using it.') + '</p>'
    },
    {
      id: 'transfers',
      heading: es ? 'Transferencias internacionales y usuarios fuera de la UE' : 'International transfers and users outside the EU',
      html: es
        ? '<p>Saber está operado desde España (EEE). Algunos proveedores (Railway y Google) están establecidos en Estados Unidos o pueden prestar servicios desde otros países, por lo que puede haber un acceso o transferencia internacional de datos. En tal caso nos apoyamos en las garantías del capítulo V del RGPD: decisiones de adecuación de la Comisión Europea cuando existan, Cláusulas Contractuales Tipo (CCT) y, cuando proceda, el Marco de Privacidad de Datos UE-EE. UU. o medidas suplementarias. Puedes pedir más información sobre las garantías aplicables escribiendo a ' + operatorEmailHtml(config, 'privacyEmail', lang) + '.</p><p><strong>Si estás fuera del EEE</strong> (por ejemplo en Reino Unido, Suiza, Estados Unidos u otra región), tus datos pueden tratarse en España y en los países donde operan nuestros proveedores. Sin perjuicio de lo anterior, respetamos las normas locales imperativas que te resulten aplicables (como el RGPD del Reino Unido, la LDP suiza o las leyes estatales de privacidad de EE. UU.) y atendemos tus solicitudes de derechos en todo el mundo. No vendemos datos personales ni los usamos para publicidad comportamental entre sitios.</p>'
        : '<p>Saber is operated from Spain (EEA). Some providers (Railway and Google) are established in the United States or may provide services from other countries, so international access or transfer of data may occur. Where this happens we rely on GDPR Chapter V safeguards: European Commission adequacy decisions where they exist, Standard Contractual Clauses (SCCs) and, where applicable, the EU–US Data Privacy Framework or supplementary measures. You can request more information about the safeguards by writing to ' + operatorEmailHtml(config, 'privacyEmail', lang) + '.</p><p><strong>If you are outside the EEA</strong> (for example in the UK, Switzerland, the United States or another region), your data may be processed in Spain and in the countries where our providers operate. We still respect mandatory local rules that apply to you (such as the UK GDPR, the Swiss FADP or US state privacy laws) and handle rights requests worldwide. We do not sell personal data or use it for cross-site behavioural advertising.</p>'
    },
    {
      id: 'retention',
      heading: es ? 'Cuánto tiempo conservamos los datos' : 'How long we keep data',
      html: tbl(
        [es ? 'Datos' : 'Data', es ? 'Plazo de conservación' : 'Retention period', es ? 'Cómo se borran' : 'How it is deleted'],
        [
          [es ? 'Estado local en tu dispositivo' : 'Local device state', es ? 'Hasta que borres los datos del sitio o desinstales la app' : 'Until you clear site data or uninstall the app', es ? 'Configuración del navegador; no se borra al eliminar la cuenta en el servidor.' : 'Browser settings; not removed by deleting the server account.'],
          [es ? 'Cuenta, resultados sincronizados, partidas, ajustes, formatos propios y torneos' : 'Account, synced results, runs, settings, custom formats and tournaments', es ? 'Mientras la cuenta esté activa; las cuentas sin actividad durante 24 meses se eliminan automáticamente' : 'While the account is active; accounts inactive for 24 months are deleted automatically', es ? 'Eliminación de cuenta (baja inmediata en cascada) y limpieza periódica de inactividad.' : 'Account deletion (immediate cascade) and periodic inactivity cleanup.'],
          [es ? 'Sesiones' : 'Sessions', es ? '30 días o hasta cerrar sesión' : '30 days or until logout', es ? 'Borrado al cerrar sesión y limpieza de sesiones caducadas.' : 'Deleted on logout and by expired-session cleanup.'],
          [es ? 'Transacciones OAuth' : 'OAuth transactions', es ? '10 minutos' : '10 minutes', es ? 'Se consumen al volver de Google y se purgan las caducadas.' : 'Consumed on callback; expired rows are purged.'],
          [es ? 'Salas en directo (grupos)' : 'Live group rooms', es ? '12 horas de inactividad' : '12 hours of inactivity', es ? 'Barrido automático y al iniciar el servidor.' : 'Automatic sweep and startup cleanup.'],
          [es ? 'Partidas de grupo terminadas (nombres, respuestas, puntuaciones)' : 'Finished group match snapshots (names, answers, scores)', es ? '30 días desde su creación' : '30 days from creation', es ? 'Borrado automático por la limpieza de retención.' : 'Automatic deletion by retention cleanup.'],
          [es ? 'Sugerencias de respuestas' : 'Answer suggestions', es ? 'Pendientes o rechazadas: 12 meses desde el envío. Aprobadas: 24 meses. Las vinculadas a una cuenta se borran al eliminarla.' : 'Pending or rejected: 12 months from submission. Approved: 24 months. Account-linked suggestions are deleted with the account.', es ? 'Limpieza periódica de retención y borrado inmediato al eliminar la cuenta.' : 'Periodic retention cleanup and immediate deletion on account deletion.'],
          [es ? 'Registros del servidor' : 'Server logs', es ? '30 días (retención del alojamiento; sin IP, consulta ni cuerpo en los registros de la app)' : '30 days (host retention; app logs contain no IP, query or body)', es ? 'Rotación del proveedor de alojamiento.' : 'Hosting provider rotation.'],
          [es ? 'Copias de seguridad' : 'Backups', es ? '30–90 días en rotación' : '30–90 days rolling', es ? 'Los datos borrados desaparecen al caducar las copias; no se usan para otros fines.' : 'Deleted data ages out when backups expire; backups are not used for other purposes.'],
          [es ? 'Registros fiscales o de pago (si se activan)' : 'Tax or payment records (if enabled)', es ? 'Plazos legales aplicables (orientativamente 4–6 años)' : 'Applicable statutory periods (typically 4–6 years)', es ? 'Conservación segregada exigida por ley.' : 'Segregated retention required by law.']
        ]
      )
    },
    {
      id: 'rights',
      heading: es ? 'Tus derechos' : 'Your rights',
      html: es
        ? '<p>Si el RGPD o una ley local equivalente te resulta aplicable, tienes derecho a: acceder a tus datos, rectificarlos, suprimirlos («derecho al olvido»), limitar u oponerte al tratamiento, recibir tus datos en un formato portable, retirar tu consentimiento en cualquier momento y no ser objeto de decisiones basadas únicamente en tratamientos automatizados con efectos jurídicos o similares. Actualmente no elaboramos perfiles ni tomamos decisiones automatizadas de ese tipo.</p><p>Puedes ejercer estos derechos sin coste escribiendo a ' + operatorEmailHtml(config, 'privacyEmail', lang) + ', desde la app (exportar y eliminar cuenta) o mediante la página ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + '. Solo pediremos la información necesaria para verificar tu identidad. Responderemos en el plazo de un mes; en casos complejos podemos prorrogarlo hasta dos meses más y te avisaremos. También puedes presentar una reclamación ante la AEPD (<a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>) o ante la autoridad de control de tu país de residencia o trabajo en la UE; fuera de la UE, ante la autoridad local competente.</p>'
        : '<p>Where the GDPR or an equivalent local law applies to you, you have the right to: access your data, rectify it, erase it (“right to be forgotten”), restrict or object to processing, receive your data in a portable format, withdraw consent at any time, and not be subject to decisions based solely on automated processing with legal or similarly significant effects. We do not carry out profiling or such automated decisions today.</p><p>You can exercise these rights free of charge by writing to ' + operatorEmailHtml(config, 'privacyEmail', lang) + ', in the app (export and delete account) or through the ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + ' page. We only ask for the information needed to verify your identity. We will reply within one month; for complex requests we may extend this by up to two more months and will tell you. You may also lodge a complaint with the AEPD (<a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>) or the supervisory authority of your habitual residence or workplace in the EU; outside the EU, your competent local authority.</p>'
    },
    {
      id: 'account',
      heading: es ? 'Cuenta, exportación y eliminación' : 'Account, export and deletion',
      html: es
        ? '<p>Con la sesión iniciada, abre tu cuenta en la barra superior para cerrar sesión o eliminar la cuenta; tus estadísticas incluyen la exportación de datos en JSON (también disponible en GET /api/auth/export). La exportación incluye perfil, ajustes, resultados diarios, partidas, formatos, torneos y sugerencias vinculadas a tu cuenta; no incluye salas ni partidas de grupo porque no requieren cuenta ni están vinculadas a ella.</p><p>Al eliminar la cuenta se borran tu perfil, sesiones, datos sincronizados, formatos, torneos y sugerencias vinculadas; las copias de seguridad caducan en el plazo indicado arriba. Los datos guardados en tu navegador (progreso local, ajustes, sugerencias locales, salas recientes) no se borran automáticamente: límpialos desde los ajustes del navegador. El parámetro <code>?reset=1</code> es una ayuda de desarrollo que solo borra la clave principal y no es un control general de supresión. Más detalles en ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta y datos' : 'Account and data deletion') + '.</p>'
        : '<p>When signed in, open your account from the top bar to sign out or delete your account; your stats include a JSON data export (also available at GET /api/auth/export). The export includes profile, settings, daily results, runs, formats, tournaments and suggestions linked to your account; it excludes group rooms and matches because they require no account and are not linked to it.</p><p>Deleting your account removes your profile, sessions, synced data, formats, tournaments and account-linked suggestions; backups expire within the period above. Data in your browser (local progress, settings, local suggestions, recent rooms) is not removed automatically: clear it in your browser settings. <code>?reset=1</code> is a development helper that only clears the main key and is not a general erasure control. See ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta y datos' : 'Account and data deletion') + ' for details.</p>'
    },
    {
      id: 'children',
      heading: es ? 'Menores de edad' : 'Children',
      html: es
        ? '<p>Saber no está dirigido a menores de 14 años. En España la edad de consentimiento para servicios de la sociedad de la información es 14 años (artículo 7 de la LOPDGDD, Ley Orgánica 3/2018). Si un menor de 14 años quiere crear una cuenta o enviar datos personales (por ejemplo una sugerencia con datos identificativos), necesita la autorización de sus padres o tutores, que pueden contactarnos en ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. No recogemos la edad ni datos de niños deliberadamente; si detectamos una cuenta de un menor de 14 años sin autorización, la eliminaremos. Fuera de España puede aplicarse una edad mínima local distinta; cuando sea mayor, prevalecerá. No hay chat ni publicidad dirigida a menores.</p>'
        : '<p>Saber is not directed at children under 14. In Spain the age of digital consent for information-society services is 14 (Article 7 of LOPDGDD, Organic Law 3/2018). If a child under 14 wants to create an account or submit personal data (for example a suggestion containing identifying details), a parent or guardian must authorise it and can contact us at ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. We do not knowingly collect age or children’s data; if we learn of an under-14 account without authorisation, we will delete it. Outside Spain a different local minimum age may apply and, where higher, prevails. There is no chat and no advertising directed at children.</p>'
    },
    {
      id: 'cookies',
      heading: es ? 'Cookies y tecnologías similares' : 'Cookies and similar technologies',
      html: es
        ? '<p>Solo usamos cookies estrictamente necesarias para el inicio de sesión opcional (<code>saber_session</code>, <code>saber_oauth</code>) y almacenamiento local del navegador para el juego, las salas recientes, las preferencias de PWA y, si algún día se activan categorías opcionales, tu elección de consentimiento. Actualmente no hay cookies de analítica, publicidad ni seguimiento, por lo que no se muestra un banner de consentimiento. El detalle completo está en la ' + linkTo('cookies', lang, es ? 'Política de cookies' : 'Cookie Policy') + '.</p>'
        : '<p>We only use strictly necessary cookies for optional sign-in (<code>saber_session</code>, <code>saber_oauth</code>) and browser local storage for gameplay, recent rooms, PWA preferences and, if optional categories are ever enabled, your consent choice. There are no analytics, advertising or tracking cookies right now, so no consent banner is shown. Full detail is in the ' + linkTo('cookies', lang, es ? 'Política de cookies' : 'Cookie Policy') + '.</p>'
    },
    {
      id: 'security',
      heading: es ? 'Seguridad' : 'Security',
      html: es
        ? '<p>Aplicamos medidas técnicas y organizativas razonables: HTTPS, cookies HttpOnly/SameSite/Secure, tokens de sesión opacos guardados solo como hash SHA-256, política CSP estricta sin scripts de terceros, control de acceso a la base de datos, minimización de datos y copias de seguridad con retención limitada. Ningún sistema es 100 % seguro. Si se produce una violación de seguridad con riesgo para tus derechos, la notificaremos a la AEPD en 72 horas cuando proceda y a las personas afectadas si el riesgo es alto.</p>'
        : '<p>We apply reasonable technical and organisational measures: HTTPS, HttpOnly/SameSite/Secure cookies, opaque session tokens stored only as SHA-256 hashes, a strict CSP with no third-party scripts, database access controls, data minimisation and backups with limited retention. No system is 100% secure. If a security breach risks your rights, we will notify the AEPD within 72 hours where required and affected users where the risk is high.</p>'
    },
    {
      id: 'changes',
      heading: es ? 'Cambios y contacto' : 'Changes and contact',
      html: es
        ? '<p>Versión ' + LEGAL_VERSION + ', actualizada el ' + LEGAL_LAST_UPDATED + '. Publicaremos cualquier cambio en esta página con su fecha y, si es sustancial, avisaremos en la app o por los medios disponibles. Para cualquier duda o solicitud: ' + operatorEmailHtml(config, 'privacyEmail', lang) + ' o la página de ' + linkTo('contact', lang, es ? 'Contacto' : 'Contact') + '.</p>'
        : '<p>Version ' + LEGAL_VERSION + ', last updated ' + LEGAL_LAST_UPDATED + '. We will post changes on this page with their date and, if material, notify you in the app or by available means. For any question or request: ' + operatorEmailHtml(config, 'privacyEmail', lang) + ' or the ' + linkTo('contact', lang, es ? 'Contacto' : 'Contact') + ' page.</p>'
    }
  ];
  return {
    lead: es
      ? 'Esta política explica qué datos personales trata Saber, con qué bases jurídicas, cuánto se conservan y cómo ejercer tus derechos en la UE y fuera de ella.'
      : 'This policy explains what personal data Saber processes, on which legal bases, how long it is kept and how to exercise your rights in the EU and elsewhere.',
    sections
  };
}

function cookiesContent(lang, config) {
  const es = lang === 'es';
  const cookieRows = COOKIE_INVENTORY.map((c) => [
    '<code>' + escapeHtml(c.name) + '</code>',
    escapeHtml(c.provider),
    escapeHtml(c.purpose[lang]),
    escapeHtml(c.type[lang]),
    escapeHtml(c.duration[lang]),
    '<code>' + escapeHtml(c.attributes) + '</code>',
    escapeHtml(c.necessity[lang])
  ]);
  const storageRows = STORAGE_INVENTORY.map((s) => [
    '<code>' + escapeHtml(s.name) + '</code>',
    escapeHtml(s.writtenBy),
    escapeHtml(s.purpose[lang]),
    escapeHtml(s.localOnly[lang]),
    escapeHtml(s.duration[lang])
  ]);
  const sections = [
    {
      id: 'what',
      heading: es ? 'Qué son las cookies y el almacenamiento local' : 'What cookies and local storage are',
      html: es
        ? '<p>Las cookies son pequeños archivos que el navegador guarda al visitar un sitio. El almacenamiento local (localStorage), el almacenamiento de sesión y las cachés del service worker también guardan información en tu dispositivo. El artículo 5.3 de la Directiva ePrivacy y el artículo 22.2 de la LSSI-CE se aplican a cualquier acceso o almacenamiento de información en tu equipo terminal, incluido localStorage, no solo a las cookies. El almacenamiento estrictamente necesario para prestar el servicio solicitado está exento de consentimiento previo, pero debe informarse con claridad, como hacemos aquí.</p>'
        : '<p>Cookies are small files your browser stores when you visit a site. Local storage (localStorage), session storage and service-worker caches also store information on your device. Article 5(3) of the ePrivacy Directive and Article 22.2 of the Spanish LSSI-CE cover any storage of or access to information on your terminal equipment, including localStorage, not just cookies. Storage strictly necessary to provide the requested service is exempt from prior consent but must be clearly disclosed, as we do here.</p>'
    },
    {
      id: 'necessary-cookies',
      heading: es ? 'Cookies estrictamente necesarias' : 'Strictly necessary cookies',
      html: (es
        ? '<p>Saber solo establece estas dos cookies, ambas propias y exclusivamente cuando decides iniciar sesión con Google:</p>'
        : '<p>Saber only sets these two first-party cookies, and only when you choose to sign in with Google:</p>') +
        tbl(
          [es ? 'Nombre' : 'Name', es ? 'Proveedor' : 'Provider', es ? 'Finalidad' : 'Purpose', es ? 'Tipo' : 'Type', es ? 'Duración' : 'Duration', es ? 'Atributos' : 'Attributes', es ? 'Necesidad' : 'Necessity'],
          cookieRows
        )
    },
    {
      id: 'terminal-storage',
      heading: es ? 'Almacenamiento en tu dispositivo' : 'Storage on your device',
      html: (es
        ? '<p>Estas claves de localStorage pueden existir en tu navegador. No son cookies y, salvo la indicada como sincronizada o enviada al usar una función, no salen de tu dispositivo:</p>'
        : '<p>These localStorage keys may exist in your browser. They are not cookies and, except where noted as synced or sent when you use a feature, they never leave your device:</p>') +
        tbl(
          [es ? 'Clave' : 'Key', es ? 'Escrita por' : 'Written by', es ? 'Contenido y finalidad' : 'Contents and purpose', es ? 'Ámbito' : 'Scope', es ? 'Duración / borrado' : 'Duration / clearing'],
          storageRows
        ) +
        '<p class="legal-note">' + (es
          ? 'También pueden existir cachés del service worker (' + SERVICE_WORKER_CACHES.map(escapeHtml).join(', ') + ') con el código de la app, fuentes, iconos y preguntas para jugar sin conexión; no guardan datos de usuario ni respuestas de la API y se borran al actualizar o desinstalar. Las claves antiguas ' + LEGACY_STORAGE_KEYS.map((k) => '<code>' + escapeHtml(k) + '</code>').join(' y ') + ' se eliminan al cargar la app y no se usan. Los parámetros de URL (<code>?ch=</code>, <code>?group=</code>, <code>?date=</code>, <code>?lang=</code>) pueden contener un nombre de reto o código de sala que tú compartes; quedan en tu historial y en el enlace que compartas.'
          : 'Service-worker caches (' + SERVICE_WORKER_CACHES.map(escapeHtml).join(', ') + ') may also hold the app shell, fonts, icons and questions for offline play; they do not store user data or API responses and are cleared on update or uninstall. Legacy keys ' + LEGACY_STORAGE_KEYS.map((k) => '<code>' + escapeHtml(k) + '</code>').join(' and ') + ' are removed on app load and are no longer used. URL parameters (<code>?ch=</code>, <code>?group=</code>, <code>?date=</code>, <code>?lang=</code>) may contain a challenge name or room code you choose to share; they remain in your browser history and in the link you share.') + '</p>'
    },
    {
      id: 'no-tracking',
      heading: es ? 'Sin analítica, publicidad ni rastreo por ahora' : 'No analytics, advertising or tracking for now',
      html: es
        ? '<p><strong>Actualmente no hay cookies de analítica, publicidad ni seguimiento</strong>, ni scripts o SDK de terceros, y la CSP del servidor solo permite conexiones al propio origen. No se hace ninguna petición a terceros salvo que elijas iniciar sesión con Google (redirección OAuth y carga del avatar desde googleusercontent.com, que expone tu IP a Google) y los enlaces que tú pulses. La tienda y los anuncios simulados (<code>?ads=</code>) no hacen peticiones de red. No vendemos datos ni creamos perfiles publicitarios.</p><p>Como solo usamos almacenamiento estrictamente necesario, <strong>no se muestra un banner de cookies</strong> en la versión actual. El sistema de consentimiento ya está preparado: si en el futuro se activan la analítica o la publicidad, se pedirá consentimiento previo, informado, granular y fácil de rechazar (Aceptar todo y Rechazar todo igual de visibles, sin casillas premarcadas ni muros de cookies), se guardará la prueba de la elección en <code>saber.consent.v1</code> y podrás cambiar o retirar tu consentimiento con la misma facilidad desde «Configuración de cookies».</p>'
        : '<p><strong>There are no analytics, advertising or tracking cookies right now</strong>, no third-party scripts or SDKs, and the server CSP only allows same-origin connections. No third-party requests happen unless you choose Google sign-in (OAuth redirect and avatar load from googleusercontent.com, which exposes your IP to Google) and links you click. The demo shop and simulated ads (<code>?ads=</code>) make no network requests. We do not sell data or build advertising profiles.</p><p>Because we only use strictly necessary storage, <strong>no cookie banner is shown</strong> in the current version. The consent path is already prepared: if analytics or ads are enabled later, prior, informed, granular consent will be requested with “Accept all” and “Reject all” equally prominent, no pre-ticked boxes and no cookie walls; proof of your choice is stored in <code>saber.consent.v1</code>; and you can change or withdraw consent just as easily from “Cookie settings”.</p>'
    },
    {
      id: 'manage',
      heading: es ? 'Cómo aceptar, gestionar o borrar' : 'How to accept, manage or delete',
      html: es
        ? ul([
            'Puedes borrar o bloquear cookies y datos de sitio desde los ajustes de tu navegador (Privacidad → Cookies y datos de sitios) o borrando los datos de la app instalada.',
            'Bloquear las cookies esenciales desactiva el inicio de sesión y la sincronización, pero el juego en solitario sigue funcionando.',
            'Borrar los datos del sitio elimina tu progreso local, ajustes, formatos propios, sugerencias guardadas localmente y salas recientes; no elimina tu cuenta del servidor (para eso usa ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + ').',
            'Si en el futuro hay categorías opcionales, aparecerá un botón «Configuración de cookies» en el pie de página de la app para cambiar o retirar tu consentimiento en cualquier momento; retirarlo no afecta a la licitud del tratamiento previo.'
          ])
        : ul([
            'You can delete or block cookies and site data in your browser settings (Privacy → Cookies and site data) or by clearing the installed app’s data.',
            'Blocking essential cookies disables sign-in and sync, but solo play still works.',
            'Clearing site data removes your local progress, settings, custom formats, locally saved suggestions and recent rooms; it does not delete your server account (use ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + ' for that).',
            'If optional categories are enabled later, a “Cookie settings” button will appear in the app footer so you can change or withdraw consent at any time; withdrawal does not affect the lawfulness of prior processing.'
          ])
    },
    {
      id: 'changes',
      heading: es ? 'Versión, cambios y contacto' : 'Version, changes and contact',
      html: es
        ? '<p>Versión ' + LEGAL_VERSION + ', actualizada el ' + LEGAL_LAST_UPDATED + '. Esta tabla se actualiza en el mismo cambio que añada cualquier cookie, clave de almacenamiento o script nuevo (lo comprueba una prueba automática). Si tienes dudas, escribe a ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Para el tratamiento de datos, consulta la ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + '.</p>'
        : '<p>Version ' + LEGAL_VERSION + ', last updated ' + LEGAL_LAST_UPDATED + '. This table is updated in the same change that adds any new cookie, storage key or script (checked by an automated test). If you have questions, write to ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. For data processing, see the ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + '.</p>'
    }
  ];
  return {
    lead: es
      ? 'Transparencia sobre las cookies y el almacenamiento del dispositivo que usa Saber, con el inventario exacto de claves y cookies.'
      : 'Transparency about the cookies and device storage Saber uses, with the exact inventory of keys and cookies.',
    sections
  };
}

function termsContent(lang, config) {
  const es = lang === 'es';
  const sections = [
    {
      id: 'service',
      heading: es ? 'El servicio' : 'The service',
      html: es
        ? '<p>Saber es un juego gratuito en el navegador y app web instalable (PWA) de trivia diaria, estimaciones numéricas y «nombra uno», con modos de práctica, Blitz, archivo y modos de juego, cuentas opcionales con Google para sincronizar, salas en directo y sugerencias de respuestas. El servicio se ofrece en inglés y español y seguirá evolucionando. Actualmente no hay anuncios reales ni pagos: la tienda, las pistas con anuncio y el análisis de la ronda son simulados y se etiquetan como tales; no hay apuestas ni premios en metálico.</p>'
        : '<p>Saber is a free browser game and installable web app (PWA) for daily trivia, number estimates and name-one questions, with practice, Blitz, archive and game modes, optional Google accounts for sync, live rooms and answer suggestions. The service is offered in English and Spanish and will keep evolving. There are no real ads or payments today: the shop, rewarded hints and Dive Log are simulated and labelled as such; there is no gambling or cash prize.</p>'
    },
    {
      id: 'eligibility',
      heading: es ? 'Requisitos de edad y uso' : 'Eligibility',
      html: es
        ? '<p>Debes tener al menos 14 años para usar Saber con cuenta o enviar contenido. En España la edad de consentimiento digital es 14 años (art. 7 LOPDGDD); si eres menor de 14, solo puedes usar funciones que impliquen datos personales (cuenta, sugerencias) con autorización de tus padres o tutores, escribiendo a ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Si eres menor de edad, usa el servicio con supervisión. Debes tener capacidad para aceptar estos términos; fuera de España se aplica la edad mínima local cuando sea mayor.</p>'
        : '<p>You must be at least 14 years old to use Saber with an account or submit content. In Spain the digital consent age is 14 (LOPDGDD art. 7); if you are under 14 you may only use features involving personal data (account, suggestions) with parent or guardian authorisation obtained by writing to ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Minors should use the service with supervision. You must have capacity to accept these terms; outside Spain any higher local minimum age applies.</p>'
    },
    {
      id: 'account',
      heading: es ? 'Cuenta opcional' : 'Optional account',
      html: es
        ? '<p>El inicio de sesión con Google es opcional; puedes jugar como invitado. Debes dar información exacta y mantener la seguridad de tu cuenta de Google; una cuenta por persona. Podemos suspender o cerrar cuentas que incumplan estos términos, abusen del servicio o supongan un riesgo de seguridad o legal. Puedes cerrar sesión o eliminar tu cuenta en cualquier momento; consulta la ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + ' y ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + '.</p>'
        : '<p>Google sign-in is optional; you can play as a guest. You must provide accurate information and keep your Google account secure; one account per person. We may suspend or close accounts that breach these terms, abuse the service or create a security or legal risk. You can sign out or delete your account at any time; see the ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + ' and ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + '.</p>'
    },
    {
      id: 'ugc',
      heading: es ? 'Uso aceptable y contenido de usuarios' : 'Acceptable use and user-generated content',
      html: es
        ? '<p>Los nombres visibles, nombres de sala, nombres de retos y sugerencias que introduces son contenido de usuario. No está permitido publicar o introducir contenido ilegal, de odio, sexual, violento, acosador, discriminatorio, que revele datos personales de terceros (doxxing), suplantación, spam, malware, ni intentar acceder sin autorización a cuentas, salas, servidores o datos, extraer datos de forma masiva o saltarte los límites. Actualmente no hay chat.</p><p>Nos concedes una licencia no exclusiva y gratuita para alojar, mostrar, moderar y eliminar tu contenido de usuario solo en la medida necesaria para operar y proteger el servicio; conservas la titularidad de lo que creas. Puedes reportar nombres, salas o sugerencias abusivas mediante la página de ' + linkTo('contact', lang, es ? 'Contacto' : 'Contact') + '; podemos renombrar, retirar o eliminar contenido y cerrar cuentas reincidentes.</p>'
        : '<p>Display names, room names, challenge names and suggestions you enter are user-generated content. You must not post or submit illegal, hateful, sexual, violent, harassing or discriminatory content, other people’s personal data (doxxing), impersonation, spam or malware, nor attempt unauthorised access to accounts, rooms, servers or data, scrape at scale or bypass limits. There is no chat today.</p><p>You grant us a non-exclusive, royalty-free licence to host, display, moderate and remove your user content only as needed to operate and protect the service; you keep ownership of what you create. You can report abusive names, rooms or suggestions through the ' + linkTo('contact', lang, es ? 'Contacto' : 'Contact') + ' page; we may rename, remove or delete content and terminate repeat infringers.</p>'
    },
    {
      id: 'editorial',
      heading: es ? 'Juego, preguntas y contenido editorial' : 'Gameplay, questions and editorial content',
      html: es
        ? '<p>Las preguntas, explicaciones y estimaciones tienen finalidad de entretenimiento y aprendizaje. Las elaboramos con cuidado razonable y enlazamos fuentes cuando procede, pero pueden contener errores o quedarse desfasadas; agradecemos las correcciones. Las puntuaciones, percentiles y el análisis de la ronda son informativos; el análisis de la ronda y las estadísticas de la comunidad son simulados por ahora y se marcarán como reales cuando haya estadísticas en directo. El juego no garantiza resultados ni ofrece asesoramiento profesional.</p>'
        : '<p>Questions, explanations and estimates are for entertainment and learning. We prepare them with reasonable care and link sources where appropriate, but they may contain errors or become outdated; corrections are welcome. Scores, percentiles and the Dive Log are for information only; the Dive Log and crowd statistics are simulated for now and will be marked as live once real statistics are available. The game does not guarantee outcomes or provide professional advice.</p>'
    },
    {
      id: 'ip',
      heading: es ? 'Propiedad intelectual' : 'Intellectual property',
      html: es
        ? '<p>El nombre Saber, el logotipo, el diseño, el código, el banco de preguntas y las traducciones están protegidos. No puedes copiar, revender, extraer ni crear obras derivadas del servicio sin permiso, salvo lo permitido por ley. Las fuentes de terceros citadas conservan su licencia y atribución (por ejemplo, texto derivado de Wikipedia bajo CC BY-SA). Las sugerencias enviadas podrán usarse de forma gratuita para mejorar el banco de respuestas, conforme a la ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + '.</p>'
        : '<p>The Saber name, logo, design, code, question bank and translations are protected. You may not copy, resell, extract or create derivative works from the service without permission, except as permitted by law. Cited third-party sources keep their licence and attribution (for example text derived from Wikipedia under CC BY-SA). Submitted suggestions may be used free of charge to improve the answer bank, in line with the ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + '.</p>'
    },
    {
      id: 'availability',
      heading: es ? 'Disponibilidad y cambios' : 'Availability and changes',
      html: es
        ? '<p>Saber es un servicio gratuito sin garantía de disponibilidad ni nivel de servicio. Podemos mantenerlo, actualizarlo, cambiar funciones o suspenderlo por mantenimiento o razones técnicas. No somos responsables de pérdidas de datos locales o sincronizados en la medida permitida por la ley; te recomendamos usar la exportación si quieres conservar una copia. Nada en estos términos afecta a tus derechos imperativos como consumidor.</p>'
        : '<p>Saber is a free service with no availability or service-level guarantee. We may maintain, update, change features or suspend it for maintenance or technical reasons. To the extent permitted by law we are not liable for loss of local or synced data; we recommend using the export if you want a copy. Nothing in these terms affects your mandatory consumer rights.</p>'
    },
    {
      id: 'paid',
      heading: es ? 'Funciones de pago (si se activan)' : 'Paid features (if enabled)',
      html: es
        ? '<p>Actualmente no hay pagos reales ni suscripciones: la tienda es una demostración y no se realiza ningún cargo. Si en el futuro se activan funciones de pago, se mostrará antes de comprar la información precontractual exigida (identidad, precio con impuestos, duración, renovación, cancelación y derecho de desistimiento), se gestionará el cobro mediante la tienda de aplicaciones o un proveedor de pagos y se respetarán las normas de consumo de la UE (Directiva 2011/83/UE y TRLGDCU). En particular, tendrás 14 días para desistir de compras digitales; si solicitas acceso inmediato, deberás dar tu consentimiento expreso y reconocer que pierdes el desistimiento una vez iniciado el suministro. Se ofrecerán factura, soporte y vías de reclamación y resolución alternativa de litigios.</p>'
        : '<p>There are no real payments or subscriptions right now: the shop is a demo and no charge is made. If paid features are enabled later, the required pre-contract information (identity, price including taxes, duration, renewal, cancellation and withdrawal right) will be shown before purchase, payment will be handled by the app store or a payment provider, and EU consumer rules (Directive 2011/83/EU and Spanish TRLGDCU) will be respected. In particular you will have 14 days to withdraw from digital purchases; if you request immediate access you must give express consent and acknowledge that the withdrawal right is lost once supply begins. Invoices, support, complaints and alternative dispute resolution routes will be provided.</p>'
    },
    {
      id: 'liability',
      heading: es ? 'Responsabilidad' : 'Liability',
      html: es
        ? '<p>El servicio se presta «tal cual» en la medida permitida por la ley. Nada en estos términos excluye o limita nuestra responsabilidad por dolo, culpa grave, muerte o daños personales, ni los derechos imperativos de consumidores y usuarios. Eres responsable de usar un dispositivo y navegador seguros y de conservar tus copias.</p>'
        : '<p>The service is provided “as is” to the extent permitted by law. Nothing in these terms excludes or limits our liability for wilful misconduct, gross negligence, death or personal injury, or mandatory consumer rights. You are responsible for using a secure device and browser and keeping your own copies.</p>'
    },
    {
      id: 'termination',
      heading: es ? 'Finalización y baja' : 'Termination',
      html: es
        ? '<p>Puedes dejar de usar Saber y eliminar tu cuenta en cualquier momento. Podemos suspender o cerrar el acceso por incumplimiento grave de estos términos, riesgo de seguridad o obligación legal. Las cláusulas de propiedad intelectual, responsabilidad y ley aplicable seguirán vigentes tras la terminación.</p>'
        : '<p>You may stop using Saber and delete your account at any time. We may suspend or terminate access for serious breach of these terms, security risk or legal obligation. The intellectual property, liability and governing law clauses survive termination.</p>'
    },
    {
      id: 'law',
      heading: es ? 'Ley aplicable, jurisdicción e idioma' : 'Governing law, jurisdiction and language',
      html: es
        ? '<p>Estos términos se rigen por la legislación española. Si eres consumidor en la UE, también te amparan las normas imperativas de tu país de residencia y puedes acudir a los juzgados de tu domicilio; fuera de la UE se respetan las normas imperativas locales. Puedes contactarnos antes de reclamar en ' + operatorEmailHtml(config, 'contactEmail', lang) + ' y acudir a los organismos de consumo o ADR competentes. Las versiones inglesa y española son igualmente auténticas; en caso de discrepancia, la versión española prevalece para usuarios en España. Versión ' + LEGAL_VERSION + ', actualizada el ' + LEGAL_LAST_UPDATED + '. Los cambios se publicarán aquí.</p>'
        : '<p>These terms are governed by Spanish law. If you are a consumer in the EU, mandatory rules of your country of residence also protect you and you may bring proceedings in your local courts; outside the EU mandatory local rules are respected. You can contact us before claiming at ' + operatorEmailHtml(config, 'contactEmail', lang) + ' and use competent consumer or ADR bodies. The English and Spanish versions are equally authentic; in case of inconsistency the Spanish version prevails for users in Spain. Version ' + LEGAL_VERSION + ', last updated ' + LEGAL_LAST_UPDATED + '. Changes will be posted here.</p>'
    }
  ];
  return {
    lead: es
      ? 'Condiciones de uso de Saber: qué puedes esperar del servicio, qué se espera de ti y cómo se aplican las normas de consumo de la UE.'
      : 'Terms of use for Saber: what you can expect from the service, what is expected of you and how EU consumer rules apply.',
    sections
  };
}

function deleteAccountContent(lang, config) {
  const es = lang === 'es';
  const sections = [
    {
      id: 'overview',
      heading: es ? 'Borrar tu cuenta y tus datos de Saber' : 'Delete your Saber account and data',
      html: es
        ? '<p>Esta página es el recurso público para eliminar una cuenta de Saber <strong>sin instalar ninguna app</strong> (también válido para las fichas de Google Play y App Store). El responsable es ' + operatorHtml(config, 'operatorName', lang) + ' (' + operatorEmailHtml(config, 'privacyEmail', lang) + '). Si juegas como invitado no tienes cuenta: tus datos están solo en tu navegador y se borran limpiando los datos del sitio.</p>'
        : '<p>This is the public web resource for deleting a Saber account <strong>without installing any app</strong> (also suitable for Google Play and App Store listings). The controller is ' + operatorHtml(config, 'operatorName', lang) + ' (' + operatorEmailHtml(config, 'privacyEmail', lang) + '). If you play as a guest you have no account: your data is only in your browser and is removed by clearing site data.</p>'
    },
    {
      id: 'in-app',
      heading: es ? 'Eliminar desde la app o la web (con sesión iniciada)' : 'Delete in the app or on the web (signed in)',
      html: es
        ? '<ol><li>Inicia sesión con tu cuenta de Google en Saber.</li><li>Pulsa tu cuenta (arriba a la derecha) para abrir «Tu cuenta».</li><li>Elige <strong>Eliminar cuenta</strong> y confirma.</li></ol><p>La eliminación de la cuenta en el servidor es inmediata: se cierran todas las sesiones y se borran los datos asociados. Al terminar se borra tu cookie de sesión. Los datos locales del navegador (racha, estadísticas, ajustes, sugerencias locales, salas recientes) no se borran solos; si quieres eliminarlos, borra los datos del sitio en tu navegador.</p>'
        : '<ol><li>Sign in to Saber with your Google account.</li><li>Tap your account (top right) to open “Your account”.</li><li>Choose <strong>Delete account</strong> and confirm.</li></ol><p>Server-side account deletion is immediate: all sessions are closed and associated data is erased, and your session cookie is cleared. Local browser data (streak, stats, settings, local suggestions, recent rooms) is not removed automatically; clear site data in your browser if you want that too.</p>'
    },
    {
      id: 'web',
      heading: es ? 'Eliminar sin instalar la app (por correo)' : 'Delete without installing the app (by email)',
      html: es
        ? '<p>Si no puedes o no quieres iniciar sesión en el navegador, envía un correo a ' + operatorEmailHtml(config, 'privacyEmail', lang) + ' con el asunto «Eliminar cuenta Saber» desde la dirección de Google vinculada a tu cuenta. Podemos pedirte una verificación razonable de que la cuenta es tuya (por ejemplo, responder desde ese correo). Atenderemos la solicitud en un plazo máximo de 30 días, normalmente antes. También puedes usar el botón de la app/web si inicias sesión.</p>'
        : '<p>If you cannot or do not want to sign in on the web, email ' + operatorEmailHtml(config, 'privacyEmail', lang) + ' with the subject “Delete Saber account” from the Google address linked to your account. We may ask for reasonable verification that the account is yours (for example, a reply from that address). We will handle the request within 30 days, usually sooner. You can also use the in-app/web button when signed in.</p>'
    },
    {
      id: 'deleted',
      heading: es ? 'Qué se borra' : 'What is deleted',
      html: es
        ? ul([
            'Tu perfil de cuenta: identificador de Google (sub), correo, verificación, nombre visible, URL de avatar, idioma y fechas.',
            'Todas tus sesiones activas (se cierran en todos los dispositivos) y transacciones OAuth pendientes.',
            'Tus datos sincronizados: resultados diarios (incluidas respuestas y reparaciones de racha), partidas, ajustes, formatos propios y torneos.',
            'Las sugerencias de respuestas vinculadas a tu cuenta se eliminan de inmediato; no guardamos el texto con una referencia anónima de usuario.',
            'Se revoca cualquier acceso futuro y se borra tu cookie de sesión.'
          ])
        : ul([
            'Your account profile: Google subject id, email, verification flag, display name, avatar URL, locale and timestamps.',
            'All active sessions (signed out on every device) and pending OAuth transactions.',
            'Synced data: daily results (including answers and streak repairs), runs, settings, custom formats and tournaments.',
            'Answer suggestions linked to your account are deleted immediately; we do not keep the text with an anonymised user reference.',
            'Any future access is revoked and your session cookie is cleared.'
          ])
    },
    {
      id: 'retained',
      heading: es ? 'Qué se conserva y durante cuánto tiempo' : 'What is retained and for how long',
      html: (es
        ? '<p>No guardamos una copia «sombra» de tu cuenta. Pueden quedar los siguientes datos no vinculados a tu cuenta o exigidos por ley:</p>'
        : '<p>We do not keep a “shadow” copy of your account. The following data may remain, either unlinked to your account or required by law:</p>') +
        ul([
          es ? 'Salas en directo en las que participaste y partidas terminadas: no requieren cuenta ni están vinculadas a ella. Las salas caducan a las 12 h de inactividad; las partidas terminadas (nombres visibles, respuestas y puntuaciones) se borran automáticamente a los 30 días.' : 'Live rooms you joined and finished matches: they require no account and are not linked to it. Rooms expire after 12 h of inactivity; finished match snapshots (display names, answers and scores) are deleted automatically after 30 days.',
          es ? 'Sugerencias enviadas como invitado (sin cuenta): se conservan como máximo 12 meses si están pendientes o rechazadas, y 24 meses si se aprueban; no podemos vincularlas a ti.' : 'Suggestions submitted as a guest (no account): kept for at most 12 months if pending or rejected and 24 months if approved; we cannot link them to you.',
          es ? 'Copias de seguridad en rotación: los datos borrados desaparecen cuando caducan las copias (30–90 días) y no se usan para otros fines.' : 'Rolling backups: deleted data ages out when backups expire (30–90 days) and is not used for other purposes.',
          es ? 'Registros técnicos del servidor: la aplicación no guarda IP, consultas ni cuerpos; el alojamiento puede conservar metadatos de conexión según su política (orientativamente 30 días).' : 'Technical server logs: the application does not store IP addresses, queries or bodies; the host may keep connection metadata under its policy (typically 30 days).',
          es ? 'Registros fiscales o de facturación: actualmente no existen porque no hay pagos reales; si se activan, se conservarán solo los exigidos por ley.' : 'Tax or billing records: none exist today because there are no real payments; if enabled, only those required by law will be kept.'
        ])
    },
    {
      id: 'export',
      heading: es ? 'Exportar tus datos antes de borrar' : 'Export your data before deleting',
      html: es
        ? '<p>Con la sesión iniciada, abre «Tus estadísticas» y pulsa <strong>Exportar datos (JSON)</strong>, o descarga GET /api/auth/export. Incluye perfil, ajustes, resultados diarios, partidas, formatos, torneos y sugerencias. No incluye salas ni partidas de grupo porque no están vinculadas a la cuenta.</p>'
        : '<p>When signed in, open “Your stats” and press <strong>Export data (JSON)</strong>, or download GET /api/auth/export. It includes profile, settings, daily results, runs, formats, tournaments and suggestions. It excludes group rooms and matches because they are not linked to the account.</p>'
    },
    {
      id: 'local',
      heading: es ? 'Datos locales de tu dispositivo' : 'Local data on your device',
      html: es
        ? '<p>El progreso local, las estadísticas, los ajustes, las sugerencias guardadas y los tokens de salas recientes se guardan en el almacenamiento local (localStorage) de tu navegador. Para borrarlos, elimina los datos del sitio en los ajustes del navegador o desinstala la app; cerrar sesión no los borra. El parámetro <code>?reset=1</code> es una ayuda de desarrollo que solo elimina la clave principal del juego, no un control general de supresión.</p>'
        : '<p>Local progress, stats, settings, saved suggestions and recent-room tokens live in your browser’s localStorage. To remove them, clear site data in your browser settings or uninstall the app; signing out does not clear them. <code>?reset=1</code> is a development helper that only removes the main game key, not a general erasure control.</p>'
    },
    {
      id: 'help',
      heading: es ? 'Plazos, problemas y contacto' : 'Timing, problems and contact',
      html: es
        ? '<p>La eliminación con sesión es inmediata; las solicitudes por correo se atienden en 30 días como máximo. Si tienes problemas para eliminar tu cuenta, escribe a ' + operatorEmailHtml(config, 'privacyEmail', lang) + ' o visita ' + linkTo('contact', lang, es ? 'Contacto' : 'Contact') + '. También puedes reclamar ante la AEPD (<a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>). Versión ' + LEGAL_VERSION + ', actualizada el ' + LEGAL_LAST_UPDATED + '.</p>'
        : '<p>Signed-in deletion is immediate; email requests are handled within 30 days at most. If you have trouble deleting your account, email ' + operatorEmailHtml(config, 'privacyEmail', lang) + ' or visit ' + linkTo('contact', lang, es ? 'Contacto' : 'Contact') + '. You may also complain to the AEPD (<a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>). Version ' + LEGAL_VERSION + ', last updated ' + LEGAL_LAST_UPDATED + '.</p>'
    }
  ];
  return {
    lead: es
      ? 'Cómo eliminar tu cuenta de Saber y qué ocurre con tus datos, con o sin la app instalada.'
      : 'How to delete your Saber account and what happens to your data, with or without the app installed.',
    sections
  };
}

function contactContent(lang, config) {
  const es = lang === 'es';
  const sections = [
    {
      id: 'contact',
      heading: es ? 'Contacto y soporte' : 'Contact and support',
      html: (es
        ? '<p>Puedes escribirnos por correo; no ofrecemos soporte telefónico ni chat en directo. Intentamos responder a las consultas de soporte en unos días laborables, sin garantía de plazo, y a las solicitudes de privacidad en el plazo legal de un mes.</p>'
        : '<p>You can email us; we do not offer phone support or live chat. We try to answer support questions within a few working days (no fixed response time) and privacy requests within the legal one-month period.</p>') +
        tbl(
          [es ? 'Asunto' : 'Topic', es ? 'Contacto' : 'Contact', es ? 'Qué incluir' : 'What to include'],
          [
            [es ? 'Soporte general, errores y accesibilidad' : 'General support, bugs and accessibility', operatorEmailHtml(config, 'contactEmail', lang), es ? 'Describe el problema, dispositivo/navegador e idioma; no envíes contraseñas ni tokens.' : 'Describe the issue, device/browser and language; do not send passwords or tokens.'],
            [es ? 'Privacidad y derechos RGPD/LOPDGDD' : 'Privacy and GDPR/LOPDGDD rights', operatorEmailHtml(config, 'privacyEmail', lang), es ? 'Indica el derecho que ejercitas y la cuenta afectada; pediremos solo la verificación necesaria.' : 'State the right you are exercising and the affected account; we ask only for necessary verification.'],
            [es ? 'Eliminar cuenta' : 'Account deletion', linkTo('delete-account', lang, es ? 'Página de eliminación de cuenta' : 'Account deletion page') + ' · ' + operatorEmailHtml(config, 'privacyEmail', lang), es ? 'Puedes borrarla desde la app con sesión o escribirnos desde el correo de Google.' : 'Delete it in the app while signed in or email us from the Google address.'],
            [es ? 'Abuso, moderación y contenido ilegal (DSA)' : 'Abuse, moderation and illegal content (DSA)', operatorEmailHtml(config, 'contactEmail', lang), es ? 'Sala/código, nombre visible o sugerencia, motivo y captura si es posible. No hay chat; podemos renombrar, retirar o borrar contenido.' : 'Room/code, display name or suggestion, reason and screenshot if possible. There is no chat; we can rename, remove or delete content.'],
            [es ? 'Seguridad y divulgación de vulnerabilidades' : 'Security and vulnerability disclosure', operatorEmailHtml(config, 'securityEmail', lang), es ? 'Pasos para reproducir y alcance; no accedas a datos ajenos ni hagas pruebas destructivas.' : 'Reproduction steps and scope; do not access others’ data or run destructive tests.'],
            [es ? 'Correcciones editoriales' : 'Editorial corrections', operatorEmailHtml(config, 'contactEmail', lang), es ? 'Id de pregunta, idioma y fuente fiable que lo respalde.' : 'Prompt id, language and a reliable supporting source.']
          ]
        )
    },
    {
      id: 'operator',
      heading: es ? 'Datos del operador' : 'Operator details',
      html: operatorTable(config, lang) +
        '<p>' + (es
          ? 'Para asuntos de privacidad, el contacto es ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Delegado de Protección de Datos: ' + dpoHtml(config, lang) + '.'
          : 'For privacy matters, the contact is ' + operatorEmailHtml(config, 'privacyEmail', lang) + '. Data Protection Officer: ' + dpoHtml(config, lang) + '.') + '</p>'
    },
    {
      id: 'rights',
      heading: es ? 'Privacidad, eliminación de cuenta y reclamaciones' : 'Privacy, deletion and complaints',
      html: es
        ? '<p>Para acceder, exportar, rectificar, suprimir, limitar, oponerte o retirar tu consentimiento, consulta la ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + ' y la página de ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + '. Si no estás conforme con nuestra respuesta, puedes reclamar ante la Agencia Española de Protección de Datos (<a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>) o la autoridad de control de tu país en la UE.</p>'
        : '<p>To access, export, rectify, erase, restrict, object or withdraw consent, see the ' + linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy') + ' and the ' + linkTo('delete-account', lang, es ? 'Eliminar cuenta' : 'Account deletion') + ' page. If you disagree with our reply, you may complain to the Spanish Data Protection Agency (<a href="https://www.aepd.es" rel="noopener noreferrer">www.aepd.es</a>) or the supervisory authority of your EU country.</p>'
    },
    {
      id: 'security',
      heading: es ? 'Seguridad y divulgación responsable' : 'Security and responsible disclosure',
      html: es
        ? '<p>Si encuentras una vulnerabilidad, escríbenos a ' + operatorEmailHtml(config, 'securityEmail', lang) + ' con los pasos para reproducirla y no publiques detalles ni accedas a datos de otras personas antes de que lo resolvamos. Agradecemos la divulgación coordinada de buena fe; nos comprometemos a revisar el informe y a no emprender acciones contra quien actúe de buena fe y sin causar daños.</p>'
        : '<p>If you find a vulnerability, email ' + operatorEmailHtml(config, 'securityEmail', lang) + ' with reproduction steps and do not publish details or access other people’s data before we resolve it. We welcome coordinated good-faith disclosure; we will review the report and will not take action against researchers who act in good faith without causing harm.</p>'
    },
    {
      id: 'accessibility',
      heading: es ? 'Accesibilidad y editorial' : 'Accessibility and editorial',
      html: es
        ? '<p>Saber tiene como objetivo WCAG 2.2 AA: navegación por teclado, foco visible, contraste alto, etiquetas accesibles y respeto por «reducir movimiento». Si encuentras una barrera, cuéntanoslo en ' + operatorEmailHtml(config, 'contactEmail', lang) + ' e intentaremos corregirla. Las preguntas y explicaciones se revisan con cuidado humano y pueden apoyarse en borradores asistidos por IA; no estamos afiliados a las fuentes o marcas de terceros citadas.</p>'
        : '<p>Saber targets WCAG 2.2 AA: keyboard navigation, visible focus, high contrast, accessible labels and reduced-motion support. If you encounter a barrier, tell us at ' + operatorEmailHtml(config, 'contactEmail', lang) + ' and we will try to fix it. Questions and explanations receive human review and may use AI-assisted drafts; we are not affiliated with the third-party sources or marks cited.</p>'
    },
    {
      id: 'documents',
      heading: es ? 'Documentos legales' : 'Legal documents',
      html: ul([
        linkTo('legal', lang, es ? 'Aviso legal' : 'Legal notice'),
        linkTo('privacy', lang, es ? 'Política de privacidad' : 'Privacy Policy'),
        linkTo('cookies', lang, es ? 'Política de cookies' : 'Cookie Policy'),
        linkTo('terms', lang, es ? 'Términos de uso' : 'Terms of Use'),
        linkTo('delete-account', lang, es ? 'Eliminar cuenta y datos' : 'Account and data deletion')
      ]) + '<p class="legal-note">' + (es
        ? 'Versión ' + LEGAL_VERSION + ', actualizada el ' + LEGAL_LAST_UPDATED + '.'
        : 'Version ' + LEGAL_VERSION + ', last updated ' + LEGAL_LAST_UPDATED + '.') + '</p>'
    }
  ];
  return {
    lead: es
      ? 'Vías de contacto para soporte, privacidad, eliminación de cuenta, moderación, seguridad y accesibilidad.'
      : 'Contact routes for support, privacy, deletion, moderation, security and accessibility.',
    sections
  };
}

function pageContent(pageId, lang, config, siteUrl) {
  switch (pageId) {
    case 'legal': return legalNoticeContent(lang, config, siteUrl);
    case 'privacy': return privacyContent(lang, config);
    case 'cookies': return cookiesContent(lang, config);
    case 'terms': return termsContent(lang, config);
    case 'delete-account': return deleteAccountContent(lang, config);
    case 'contact': return contactContent(lang, config);
    default: return null;
  }
}

/* ---------------- page shell ---------------- */

const UI = {
  en: {
    skip: 'Skip to content',
    home: 'Play Saber',
    legalHome: 'Legal & privacy',
    back: 'Back to the game',
    contents: 'On this page',
    footerNote: 'Saber is a free bilingual game. No ads or trackers for now — only strictly necessary storage.',
    language: 'Language',
    otherLang: 'Español',
    otherLangAria: 'Leer esta página en español',
    currentLang: 'English',
    lastUpdated: 'Last updated',
    version: 'Version',
    tocAria: 'Contents of this page'
  },
  es: {
    skip: 'Saltar al contenido',
    home: 'Jugar a Saber',
    legalHome: 'Legal y privacidad',
    back: 'Volver al juego',
    contents: 'En esta página',
    footerNote: 'Saber es un juego gratuito y bilingüe. De momento no hay anuncios ni rastreadores: solo almacenamiento estrictamente necesario.',
    language: 'Idioma',
    otherLang: 'English',
    otherLangAria: 'Read this page in English',
    currentLang: 'Español',
    lastUpdated: 'Última actualización',
    version: 'Versión',
    tocAria: 'Contenido de esta página'
  }
};

function buildPageJsonLd(page, lang, siteUrl, path) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': siteUrl + path + '#webpage',
    name: page.titles[lang],
    description: page.descriptions[lang],
    url: siteUrl + path,
    inLanguage: lang === 'es' ? 'es-ES' : 'en',
    isPartOf: {
      '@type': 'WebSite',
      '@id': siteUrl + '/#website',
      name: SITE_NAME,
      url: siteUrl + '/'
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: siteUrl + '/'
    },
    dateModified: LEGAL_LAST_UPDATED,
    version: LEGAL_VERSION
  };
}

function renderAlternateLinks(siteUrl, page) {
  return [
    '<link rel="alternate" hreflang="en" href="' + escapeHtml(siteUrl + page.paths.en) + '">',
    '<link rel="alternate" hreflang="es" href="' + escapeHtml(siteUrl + page.paths.es) + '">',
    '<link rel="alternate" hreflang="x-default" href="' + escapeHtml(siteUrl + page.paths.en) + '">'
  ].join('\n  ');
}

function renderLegalPage(pageId, lang, options) {
  const opts = options || {};
  const locale = lang === 'es' ? 'es' : 'en';
  const page = pageById(pageId);
  if (!page) return null;
  const siteUrl = String(opts.siteUrl || 'https://saber.up.railway.app').replace(/\/+$/, '');
  const config = opts.config || {};
  const content = pageContent(page.id, locale, config, siteUrl);
  if (!content) return null;
  const ui = UI[locale];
  const path = page.paths[locale];
  const otherLang = locale === 'es' ? 'en' : 'es';
  const otherPath = page.paths[otherLang];
  const canonical = siteUrl + path;
  const homePath = locale === 'es' ? '/?lang=es' : '/';
  const title = page.titles[locale];
  const description = page.descriptions[locale];
  const jsonLd = JSON.stringify(buildPageJsonLd(page, locale, siteUrl, path), null, 2).replace(/</g, '\\u003c');
  const toc = content.sections.length > 2
    ? '<nav class="legal-toc" aria-label="' + escapeHtml(ui.tocAria) + '"><div class="legal-toc-title">' + escapeHtml(ui.contents) + '</div><ol>' +
      content.sections.map((s) => '<li><a href="#' + escapeHtml(s.id) + '">' + escapeHtml(s.heading) + '</a></li>').join('') +
      '</ol></nav>'
    : '';
  const body = content.sections.map((s) =>
    '<section class="legal-section" id="' + escapeHtml(s.id) + '">' +
    '<h2>' + escapeHtml(s.heading) + '</h2>' + s.html + '</section>'
  ).join('\n');
  const footerLinks = PAGE_DEFINITIONS.map((p) =>
    '<a href="' + escapeHtml(p.paths[locale]) + '"' + (p.id === page.id ? ' aria-current="page"' : '') + '>' + escapeHtml(p.labels[locale]) + '</a>'
  ).join('');
  const relatedPages = PAGE_DEFINITIONS.filter((p) => p.id !== page.id).map((p) => p.id);

  return '<!doctype html>\n' +
    '<html lang="' + locale + '">\n' +
    '<head>\n' +
    '  <meta charset="utf-8">\n' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
    '  <title>' + escapeHtml(title) + '</title>\n' +
    '  <meta name="description" content="' + escapeHtml(description) + '">\n' +
    '  <meta name="robots" content="index,follow">\n' +
    '  <meta name="author" content="Saber">\n' +
    '  <meta name="theme-color" content="#f5efe3">\n' +
    '  <link rel="canonical" href="' + escapeHtml(canonical) + '">\n' +
    '  ' + renderAlternateLinks(siteUrl, page) + '\n' +
    '  <link rel="icon" href="/favicon.ico" sizes="any">\n' +
    '  <link rel="icon" type="image/svg+xml" href="/favicon.svg">\n' +
    '  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">\n' +
    '  <meta property="og:type" content="website">\n' +
    '  <meta property="og:site_name" content="Saber">\n' +
    '  <meta property="og:title" content="' + escapeHtml(title) + '">\n' +
    '  <meta property="og:description" content="' + escapeHtml(description) + '">\n' +
    '  <meta property="og:url" content="' + escapeHtml(canonical) + '">\n' +
    '  <meta property="og:image" content="' + escapeHtml(siteUrl + '/og-image.png') + '">\n' +
    '  <meta property="og:image:width" content="1200">\n' +
    '  <meta property="og:image:height" content="630">\n' +
    '  <meta property="og:image:alt" content="' + escapeHtml(locale === 'es' ? 'Saber — Aciértalo. Estímalo. Nómbralo.' : 'Saber — Know it. Estimate it. Name it.') + '">\n' +
    '  <meta property="og:locale" content="' + (locale === 'es' ? 'es_ES' : 'en_US') + '">\n' +
    '  <meta property="og:locale:alternate" content="' + (locale === 'es' ? 'en_US' : 'es_ES') + '">\n' +
    '  <meta name="twitter:card" content="summary">\n' +
    '  <meta name="twitter:title" content="' + escapeHtml(title) + '">\n' +
    '  <meta name="twitter:description" content="' + escapeHtml(description) + '">\n' +
    '  <meta name="twitter:image" content="' + escapeHtml(siteUrl + '/og-image.png') + '">\n' +
    '  <link rel="stylesheet" href="/legal.css?v=' + escapeHtml(LEGAL_VERSION.replace(/\./g, '')) + '">\n' +
    '  <script type="application/ld+json">\n' + jsonLd + '\n  </script>\n' +
    '</head>\n' +
    '<body>\n' +
    '  <a class="legal-skip" href="#main">' + escapeHtml(ui.skip) + '</a>\n' +
    '  <div class="legal-shell">\n' +
    '    <header class="legal-topbar">\n' +
    '      <a class="legal-brand" href="' + escapeHtml(homePath) + '" aria-label="' + escapeHtml(ui.back) + '">\n' +
    '        <img class="legal-brand-mark" src="/favicon.svg" width="38" height="38" alt="">\n' +
    '        <span class="legal-brand-text"><span class="legal-brand-name">Saber</span><span class="legal-brand-tag">' + escapeHtml(ui.legalHome) + '</span></span>\n' +
    '      </a>\n' +
    '      <nav class="legal-actions" aria-label="' + escapeHtml(ui.language) + '">\n' +
    '        <a class="legal-btn legal-btn-ghost" href="' + escapeHtml(otherPath) + '" hreflang="' + otherLang + '" lang="' + otherLang + '" aria-label="' + escapeHtml(ui.otherLangAria) + '">' + escapeHtml(ui.otherLang) + '</a>\n' +
    '        <a class="legal-btn legal-btn-primary" href="' + escapeHtml(homePath) + '">' + escapeHtml(ui.home) + '</a>\n' +
    '      </nav>\n' +
    '    </header>\n' +
    '    <main id="main" class="legal-main">\n' +
    '      <div class="legal-hero">\n' +
    '        <div class="legal-eyebrow">Saber · ' + escapeHtml(page.labels[locale]) + '</div>\n' +
    '        <h1>' + escapeHtml(page.labels[locale]) + '</h1>\n' +
    '        <p class="legal-lead">' + escapeHtml(content.lead) + '</p>\n' +
    '        <div class="legal-meta">' + escapeHtml(ui.version) + ' ' + escapeHtml(LEGAL_VERSION) + ' · ' + escapeHtml(ui.lastUpdated) + ' ' + escapeHtml(LEGAL_LAST_UPDATED) + '</div>\n' +
    '      </div>\n' +
    '      ' + toc + '\n' +
    '      <article class="legal-card">\n' + body + '\n      </article>\n' +
    '    </main>\n' +
    '    <footer class="legal-footer">\n' +
    '      <nav class="legal-footer-links" aria-label="' + escapeHtml(ui.legalHome) + '">' + footerLinks + '</nav>\n' +
    '      <div class="legal-footer-note">' + escapeHtml(ui.footerNote) + ' · <a href="' + escapeHtml(homePath) + '">' + escapeHtml(ui.back) + '</a></div>\n' +
    '    </footer>\n' +
    '  </div>\n' +
    '</body>\n' +
    '</html>\n';
}

module.exports = {
  LEGAL_VERSION,
  LEGAL_LAST_UPDATED,
  PAGE_DEFINITIONS,
  OPERATOR_FIELDS,
  COOKIE_INVENTORY,
  STORAGE_INVENTORY,
  LEGACY_STORAGE_KEYS,
  SERVICE_WORKER_CACHES,
  pageById,
  pagePath,
  resolveLegalPath,
  normalizePathname,
  getOperatorConfig,
  operatorHtml,
  operatorEmailHtml,
  escapeHtml,
  escapeXml,
  renderLegalPage,
  buildPageJsonLd
};
