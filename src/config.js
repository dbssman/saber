/* Saber — runtime configuration (zero dependencies).
   Reads from the supplied environment object so tests and future deploy targets
   can construct config without mutating process.env. */
'use strict';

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
  return {
    port,
    host,
    nodeEnv,
    siteUrl,
    supabaseUrl: source.SUPABASE_URL || '',
    supabaseAnonKey: source.SUPABASE_ANON_KEY || '',
    logLevel: String(source.LOG_LEVEL || '').trim()
  };
}

/* Public Supabase client settings for GET /api/config.
   Only exposes values when BOTH an http(s) SUPABASE_URL and a non-empty
   SUPABASE_ANON_KEY are present; a partial or invalid configuration is treated
   as "auth disabled" and returns empty strings so nothing half-configured leaks
   to the browser. Only the public anon key is ever represented here — the
   server never reads a service-role key. */
function getSupabaseConfig(config) {
  const clean = (value) => String(value == null ? '' : value).trim();
  const url = clean(config && config.supabaseUrl).replace(/\/+$/, '');
  const anonKey = clean(config && config.supabaseAnonKey);
  let validUrl = false;
  if (url) {
    try {
      const parsed = new URL(url);
      validUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (err) {
      validUrl = false;
    }
  }
  if (!validUrl || !anonKey) {
    return { supabaseUrl: '', supabaseAnonKey: '', authEnabled: false };
  }
  return { supabaseUrl: url, supabaseAnonKey: anonKey, authEnabled: true };
}

module.exports = { loadConfig, getSupabaseConfig, parsePort, DEFAULT_PORT, DEFAULT_HOST, PRODUCTION_HOST };
