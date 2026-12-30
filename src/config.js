/* Saber — runtime configuration (zero dependencies).
   Reads from the supplied environment object so tests and future deploy targets
   can construct config without mutating process.env. */
'use strict';

function loadConfig(env = process.env) {
  const port = Number(env.PORT || 4173);
  const host = env.HOST || '127.0.0.1';
  return {
    port,
    host,
    nodeEnv: env.NODE_ENV || 'development',
    siteUrl: env.SITE_URL || 'http://localhost:' + port,
    supabaseUrl: env.SUPABASE_URL || '',
    supabaseAnonKey: env.SUPABASE_ANON_KEY || ''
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

module.exports = { loadConfig, getSupabaseConfig };
