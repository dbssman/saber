/* Saber — runtime configuration (zero dependencies).
   Reads from the supplied environment object so tests and future deploy targets
   can construct config without mutating process.env. */
'use strict';

const path = require('path');

const DEFAULT_PORT = 4173;
const DEFAULT_HOST = '127.0.0.1';
const PRODUCTION_HOST = '0.0.0.0';

/* Parses PORT defensively: Railway/containers may pass whitespace, strings or
   an empty value. Anything that is not a decimal integer in 0..65535 falls
   back to the development default instead of crashing the server on listen. */
function parsePort(value) {
  if (value === undefined || value === null) return DEFAULT_PORT;
  const raw = String(value).trim();
  if (!raw) return DEFAULT_PORT;
  if (!/^\d+$/.test(raw)) return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) return DEFAULT_PORT;
  return port;
}

function defaultDatabasePath(source, nodeEnv) {
  const explicit = String(source.DATABASE_PATH || '').trim();
  if (explicit) return explicit;
  const dataDir = String(source.DATA_DIR || '').trim();
  if (dataDir) return path.join(dataDir, 'saber.sqlite');
  if (String(nodeEnv).toLowerCase() === 'production') {
    return path.join(process.cwd(), '.data', 'saber.sqlite');
  }
  return ':memory:';
}

function parseCookieSecure(source, siteUrl) {
  const raw = String(source.COOKIE_SECURE == null ? '' : source.COOKIE_SECURE).trim().toLowerCase();
  if (raw === '1' || raw === 'true' || raw === 'yes') return true;
  if (raw === '0' || raw === 'false' || raw === 'no') return false;
  return /^https:\/\//i.test(String(siteUrl || ''));
}

function loadConfig(env = process.env) {
  const source = env || {};
  const nodeEnv = String(source.NODE_ENV || 'development').trim() || 'development';
  const port = parsePort(source.PORT);
  const production = nodeEnv.toLowerCase() === 'production';
  const host = String(source.HOST || '').trim() || (production ? PRODUCTION_HOST : DEFAULT_HOST);
  const railwayDomain = String(source.RAILWAY_PUBLIC_DOMAIN || '').trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const fallbackSiteUrl = (production && railwayDomain)
    ? 'https://' + railwayDomain
    : 'http://localhost:' + port;
  const siteUrl = String(source.SITE_URL || '').trim() || fallbackSiteUrl;
  const databasePath = defaultDatabasePath(source, nodeEnv);
  return {
    port,
    host,
    nodeEnv,
    siteUrl,
    databasePath,
    googleClientId: String(source.GOOGLE_CLIENT_ID || '').trim(),
    googleClientSecret: String(source.GOOGLE_CLIENT_SECRET || '').trim(),
    cookieSecure: parseCookieSecure(source, siteUrl),
    logLevel: String(source.LOG_LEVEL || '').trim()
  };
}

/* Public auth settings for GET /api/config. Google sign-in is enabled only
   when both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are configured; only
   non-secret booleans/provider are ever exposed to the browser. */
function getAuthConfig(config) {
  const clean = (value) => String(value == null ? '' : value).trim();
  const clientId = clean(config && config.googleClientId);
  const clientSecret = clean(config && config.googleClientSecret);
  if (!clientId || !clientSecret) {
    return { authEnabled: false, provider: 'google' };
  }
  return { authEnabled: true, provider: 'google' };
}

module.exports = {
  loadConfig,
  getAuthConfig,
  parsePort,
  parseCookieSecure,
  defaultDatabasePath,
  DEFAULT_PORT,
  DEFAULT_HOST,
  PRODUCTION_HOST
};
