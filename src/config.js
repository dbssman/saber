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

module.exports = { loadConfig };
