#!/usr/bin/env node
/* Saber — provision the Supabase project via the Management API (zero dependencies).
 *
 * Creates (or reuses) a project named "saber" in a Supabase organization, waits
 * until it is ACTIVE_HEALTHY, reads the public anon/publishable API key and
 * writes a 0600 env file (default ~/.config/saber/supabase.env) with:
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_PROJECT_REF, SUPABASE_DB_PASSWORD
 *
 * Required env:
 *   SUPABASE_ACCESS_TOKEN   personal access token (https://supabase.com/dashboard/account/tokens)
 *   SUPABASE_DB_PASSWORD    database password for the new project (or --db-password)
 *   SUPABASE_ORG_ID         optional; if missing, organizations are listed and the
 *                           single one with 0 projects is picked (otherwise error)
 *
 * Flags:
 *   --dry-run               print the planned API calls; make no network requests
 *   --org <id>              organization id (same as SUPABASE_ORG_ID)
 *   --db-password <pass>    database password (same as SUPABASE_DB_PASSWORD)
 *   --name <name>           project name (default: saber)
 *   --region <region>       region (default: eu-central-1)
 *   --env-file <path>       env file to write (default: ~/.config/saber/supabase.env)
 *   --api-url <url>         Management API base (default: https://api.supabase.com)
 *   --poll-interval-ms <n>  project status poll interval (default: 10000)
 *   --timeout-ms <n>        status poll timeout (default: 600000 = 10 min)
 *   -h, --help
 *
 * Exit codes: 0 ok (or dry-run), 1 error, 2 free-plan project limit reached
 * (entitlement_required / free_project_limit) with remediation printed.
 *
 * Nothing is applied to the database here: after this script succeeds run
 *   supabase link --project-ref <ref>
 *   supabase db push --password "$SUPABASE_DB_PASSWORD"
 * See docs/SUPABASE.md.
 *
 * Testable: provision({ argv, env, fetchImpl, fs, sleep, now, stdout, stderr }).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_API_URL = 'https://api.supabase.com';
const DEFAULT_PROJECT_NAME = 'saber';
const DEFAULT_REGION = 'eu-central-1';
const DEFAULT_POLL_INTERVAL_MS = 10000;
const DEFAULT_TIMEOUT_MS = 600000;

const FAILED_STATUSES = [
  'INACTIVE', 'INIT_FAILED', 'REMOVE_FAILED', 'REMOVING', 'REMOVED',
  'PAUSE_FAILED', 'RESTORE_FAILED'
];

const USAGE = [
  'Usage: scripts/supabase/provision.js [options]',
  '',
  'Provision (or reuse) the Supabase project "saber" and write ~/.config/saber/supabase.env.',
  '',
  'Environment:',
  '  SUPABASE_ACCESS_TOKEN   required (personal access token)',
  '  SUPABASE_ORG_ID         optional; picked automatically when exactly one org has 0 projects',
  '  SUPABASE_DB_PASSWORD    required (or --db-password)',
  '  SUPABASE_API_URL        optional Management API base (default: ' + DEFAULT_API_URL + ')',
  '',
  'Options:',
  '  --dry-run               show planned API calls without network access',
  '  --org <id>              organization id (overrides SUPABASE_ORG_ID)',
  '  --db-password <pass>    database password (overrides SUPABASE_DB_PASSWORD)',
  '  --name <name>           project name (default: ' + DEFAULT_PROJECT_NAME + ')',
  '  --region <region>       region (default: ' + DEFAULT_REGION + ')',
  '  --env-file <path>       env file (default: ~/.config/saber/supabase.env)',
  '  --api-url <url>         Management API base (default: ' + DEFAULT_API_URL + ')',
  '  --poll-interval-ms <n>  poll interval while waiting for ACTIVE_HEALTHY (default: 10000)',
  '  --timeout-ms <n>        max wait for ACTIVE_HEALTHY (default: 600000)',
  '  -h, --help              show this help'
].join('\n');

const VALUE_FLAGS = {
  '--org': 'orgId',
  '--org-id': 'orgId',
  '--db-password': 'dbPassword',
  '--name': 'name',
  '--region': 'region',
  '--env-file': 'envFile',
  '--api-url': 'apiUrl',
  '--poll-interval-ms': 'pollIntervalMs',
  '--timeout-ms': 'timeoutMs'
};

function parseArgs(argv) {
  const args = { dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    if (arg === '--dry-run') { args.dryRun = true; continue; }
    if (arg === '--help' || arg === '-h') { args.help = true; continue; }
    let value;
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq !== -1) {
      value = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const key = VALUE_FLAGS[arg];
    if (!key) { args.error = 'Unknown option: ' + arg; return args; }
    if (value === undefined) {
      value = argv[++i];
      if (value === undefined) { args.error = 'Missing value for ' + arg; return args; }
    }
    args[key] = value;
  }
  return args;
}

/* Shell-safe value for a KEY=VALUE env file (plain values stay unquoted). */
function envValue(value) {
  const v = String(value);
  if (/^[A-Za-z0-9._~\/:@%+=,-]+$/.test(v)) return v;
  return "'" + v.replace(/'/g, "'\\''") + "'";
}

/* The Management API has returned several shapes for project API keys over time:
 *   new:    [{ name: 'anon', api_key: '...' }, { name: 'service_role', ... }]
 *           or a publishable key entry ({ type: 'publishable' })
 *   legacy: [{ name: 'anon', api_key: '...' }], { anon_key: '...' }, { anon: '...' }
 * Only the public anon/publishable key is ever read; service-role keys are ignored. */
function extractAnonKey(data) {
  if (!data) return '';
  if (Array.isArray(data)) {
    const anon = data.find((k) => k && typeof k === 'object' && (k.name === 'anon' || k.id === 'anon'));
    if (anon) return String(anon.api_key || anon.key || anon.value || anon.secret || '');
    const publishable = data.find((k) => k && typeof k === 'object' &&
      (k.type === 'publishable' || k.name === 'publishable' ||
        (typeof k.name === 'string' && k.name.toLowerCase().indexOf('publishable') !== -1)));
    if (publishable) return String(publishable.api_key || publishable.key || publishable.value || '');
    return '';
  }
  if (typeof data !== 'object') return '';
  if (Array.isArray(data.api_keys)) return extractAnonKey(data.api_keys);
  if (Array.isArray(data.keys)) return extractAnonKey(data.keys);
  if (typeof data.anon_key === 'string') return data.anon_key;
  if (typeof data.anonKey === 'string') return data.anonKey;
  if (typeof data.anon === 'string') return data.anon;
  if (data.anon && typeof data.anon === 'object') {
    return String(data.anon.api_key || data.anon.key || data.anon.value || '');
  }
  return '';
}

/* Recognize the free-plan project limit from the Management API response. */
function isFreeLimitError(status, text, json) {
  const haystack = (String(text || '') + ' ' + JSON.stringify(json || {})).toLowerCase();
  return /entitlement_required|free_project_limit|free[ -]?plan|project limit|active projects?|limit reached|limit of 2|quota/.test(haystack);
}

function errorMessage(res) {
  const j = res && res.json;
  if (j && typeof j === 'object') {
    const parts = [];
    if (typeof j.message === 'string' && j.message) parts.push(j.message);
    else if (typeof j.msg === 'string' && j.msg) parts.push(j.msg);
    if (typeof j.error_description === 'string' && j.error_description) parts.push(j.error_description);
    else if (typeof j.error === 'string' && j.error) parts.push(j.error);
    else if (j.error && typeof j.error === 'object' && typeof j.error.message === 'string') parts.push(j.error.message);
    if (j.code && parts.indexOf(j.code) === -1) parts.push('(' + j.code + ')');
    if (parts.length) return parts.join(' ');
  }
  const text = String((res && res.text) || '').trim();
  if (text) return text.slice(0, 400);
  return 'no response body';
}

function printLimitRemediation(errOut, res, info) {
  errOut('error: Supabase project creation blocked: free-plan limit reached (' +
    (errorMessage(res) || 'entitlement_required / free_project_limit') + ').');
  errOut('The account already has the maximum number of active free projects (2/2 active free projects).');
  errOut('');
  errOut('Remediation — pick one, then re-run this script:');
  errOut('  1. Pause or delete one of the active free projects you no longer need:');
  errOut('     https://supabase.com/dashboard/projects');
  errOut('  2. Or upgrade the target organization to a paid plan:');
  errOut('     https://supabase.com/dashboard/org/_/billing');
  errOut('');
  errOut('Then re-run:');
  errOut('  SUPABASE_ACCESS_TOKEN=... SUPABASE_ORG_ID=... SUPABASE_DB_PASSWORD=... npm run supabase:provision');
  errOut('(project name: ' + info.name + ', region: ' + info.region + ')');
}

async function provision(options) {
  options = options || {};
  const env = options.env || process.env;
  const args = parseArgs(options.argv || []);
  const fetchImpl = options.fetchImpl || ((url, init) => fetch(url, init));
  const fsImpl = options.fs || fs;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.now || (() => Date.now());
  const out = options.stdout || ((line) => process.stdout.write(String(line) + '\n'));
  const errOut = options.stderr || ((line) => process.stderr.write(String(line) + '\n'));

  if (args.error) {
    errOut('error: ' + args.error);
    errOut('Run with --help for usage.');
    return { exitCode: 1 };
  }
  if (args.help) {
    out(USAGE);
    return { exitCode: 0 };
  }

  const accessToken = String(env.SUPABASE_ACCESS_TOKEN || '').trim();
  let orgId = String(args.orgId || env.SUPABASE_ORG_ID || '').trim();
  const dbPassword = String(args.dbPassword || env.SUPABASE_DB_PASSWORD || '');
  const name = String(args.name || env.SUPABASE_PROJECT_NAME || DEFAULT_PROJECT_NAME).trim();
  const region = String(args.region || env.SUPABASE_REGION || DEFAULT_REGION).trim();
  const apiUrl = String(args.apiUrl || env.SUPABASE_API_URL || DEFAULT_API_URL).trim().replace(/\/+$/, '');
  const pollIntervalMs = args.pollIntervalMs != null ? Number(args.pollIntervalMs) : DEFAULT_POLL_INTERVAL_MS;
  const timeoutMs = args.timeoutMs != null ? Number(args.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const homeDir = String(env.HOME || '').trim() || os.homedir();
  const rawEnvFile = String(args.envFile || env.SABER_SUPABASE_ENV_FILE ||
    path.join(homeDir, '.config', 'saber', 'supabase.env')).trim();
  const envFile = rawEnvFile.startsWith('~/') ? path.join(homeDir, rawEnvFile.slice(2)) : rawEnvFile;

  if (!name) { errOut('error: project name must not be empty.'); return { exitCode: 1 }; }
  if (!region) { errOut('error: region must not be empty.'); return { exitCode: 1 }; }
  try {
    const parsedApi = new URL(apiUrl);
    if (parsedApi.protocol !== 'https:' && parsedApi.protocol !== 'http:') throw new Error('bad protocol');
  } catch (e) {
    errOut('error: invalid Management API URL: ' + apiUrl);
    return { exitCode: 1 };
  }
  if (!isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
    errOut('error: --poll-interval-ms must be a positive number.');
    return { exitCode: 1 };
  }
  if (!isFinite(timeoutMs) || timeoutMs <= 0) {
    errOut('error: --timeout-ms must be a positive number.');
    return { exitCode: 1 };
  }

  if (args.dryRun) {
    out('Dry run — no network requests will be made.');
    out('Management API: ' + apiUrl);
    out('Planned API calls:');
    let step = 1;
    out('  ' + (step++) + '. GET    /v1/projects');
    if (!orgId) {
      out('  ' + (step++) + '. GET    /v1/organizations   (SUPABASE_ORG_ID unset: pick the single org with 0 active projects, or fail with instructions)');
    }
    out('  ' + (step++) + '. POST   /v1/projects   {"name":"' + name + '","organization_id":"' +
      (orgId || '<discovered-org-id>') + '","region":"' + region + '","db_pass":"<SUPABASE_DB_PASSWORD>"}');
    out('           (skipped when a project named "' + name + '" already exists in the target org;');
    out('            on free-plan limit exit 2 with remediation instructions)');
    out('  ' + (step++) + '. GET    /v1/projects/<project-ref>   (poll every ' + pollIntervalMs + ' ms until status = ACTIVE_HEALTHY; timeout ' + timeoutMs + ' ms)');
    out('  ' + (step++) + '. GET    /v1/projects/<project-ref>/api-keys?reveal=true   (extract anon/publishable key)');
    out('  ' + (step++) + '. WRITE  ' + envFile + '   (mode 600: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_PROJECT_REF, SUPABASE_DB_PASSWORD)');
    out('');
    out('Env required for a real run: SUPABASE_ACCESS_TOKEN' + (orgId ? '' : ', SUPABASE_ORG_ID (optional when unambiguous)') + ', SUPABASE_DB_PASSWORD (or --db-password)');
    out('Next steps after a real run:');
    out('  supabase link --project-ref <project-ref>');
    out('  supabase db push --password "$SUPABASE_DB_PASSWORD"   # see docs/SUPABASE.md');
    return { exitCode: 0, dryRun: true, envFile: envFile };
  }

  if (!accessToken) {
    errOut('error: SUPABASE_ACCESS_TOKEN is required. Create a personal access token at https://supabase.com/dashboard/account/tokens.');
    return { exitCode: 1 };
  }
  if (!dbPassword || dbPassword.length < 6) {
    errOut('error: database password is required: set SUPABASE_DB_PASSWORD or pass --db-password (minimum 6 characters).');
    return { exitCode: 1 };
  }

  async function api(method, pathname, body) {
    const headers = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' };
    const init = { method: method, headers: headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetchImpl(apiUrl + pathname, init);
    } catch (err) {
      return { ok: false, status: 0, text: '', json: null, networkError: err };
    }
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    return { ok: !!res.ok, status: res.status, text: text, json: json };
  }

  function projectRef(project) {
    return String((project && (project.id || project.ref || project.project_ref)) || '').trim();
  }

  async function discoverOrg(projects) {
    const res = await api('GET', '/v1/organizations');
    if (res.networkError) return { error: 'error: could not reach ' + apiUrl + ' to list organizations: ' + res.networkError.message };
    if (!res.ok) return { error: 'error: GET /v1/organizations failed (HTTP ' + res.status + '): ' + errorMessage(res) };
    const orgs = Array.isArray(res.json) ? res.json : (res.json && Array.isArray(res.json.organizations) ? res.json.organizations : []);
    if (!orgs.length) {
      return { error: 'error: no organizations found for this token. Set SUPABASE_ORG_ID to the organization that should own "' + name + '".' };
    }
    const counts = orgs.map((org) => {
      const id = String(org.id || org.organization_id || '').trim();
      const orgName = String(org.name || org.slug || id);
      const active = projects.filter((p) => {
        if (!p || (p.organization_id && p.organization_id !== id)) return false;
        const st = String(p.status || '').toUpperCase();
        return st !== 'INACTIVE' && st !== 'REMOVING' && st !== 'REMOVED';
      }).length;
      return { id: id, name: orgName, count: active };
    });
    const empty = counts.filter((c) => c.count === 0);
    if (empty.length === 1) {
      return { orgId: empty[0].id, label: empty[0].name + ' (' + empty[0].id + ')' };
    }
    const listing = counts.map((c) => '  - ' + c.name + ' (' + c.id + '): ' + c.count + ' project(s)').join('\n');
    if (empty.length > 1) {
      return {
        error: 'error: SUPABASE_ORG_ID is not set and ' + empty.length + ' organizations have 0 projects — ambiguous.\n' +
          'Set SUPABASE_ORG_ID to the organization that should own "' + name + '".\nOrganizations:\n' + listing
      };
    }
    return {
      error: 'error: SUPABASE_ORG_ID is not set and no organization has 0 projects.\n' +
        'Set SUPABASE_ORG_ID explicitly (to an organization with a free slot or a paid plan).\nOrganizations:\n' + listing
    };
  }

  async function waitForHealthy(ref) {
    const started = now();
    let lastStatus = '';
    for (;;) {
      const res = await api('GET', '/v1/projects/' + encodeURIComponent(ref));
      if (res.ok) {
        const status = String((res.json && res.json.status) || '').toUpperCase();
        if (status && status !== lastStatus) {
          out('Project status: ' + status);
          lastStatus = status;
        }
        if (status === 'ACTIVE_HEALTHY') return { ok: true };
        if (FAILED_STATUSES.indexOf(status) !== -1) {
          if (status === 'INACTIVE') {
            return {
              ok: false,
              error: 'error: project "' + name + '" (' + ref + ') is paused (INACTIVE). ' +
                'Restore it in the Supabase Dashboard, or delete it and re-run this script to create a fresh one.'
            };
          }
          return { ok: false, error: 'error: project ' + ref + ' entered failed state ' + status + '.' };
        }
      } else if (!res.networkError && res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 429) {
        return {
          ok: false,
          error: 'error: GET /v1/projects/' + ref + ' failed (HTTP ' + res.status + '): ' + errorMessage(res)
        };
      }
      const elapsed = now() - started;
      if (elapsed >= timeoutMs) {
        return {
          ok: false,
          error: 'error: timed out after ' + timeoutMs + ' ms waiting for project ' + ref +
            ' to become ACTIVE_HEALTHY' + (lastStatus ? ' (last status: ' + lastStatus + ')' : '') +
            '. Check the Supabase Dashboard, then re-run the script to reuse the project.'
        };
      }
      await sleep(Math.max(1, Math.min(pollIntervalMs, timeoutMs - elapsed)));
    }
  }

  out('Saber Supabase provisioning → ' + apiUrl + ' (project: ' + name + ', region: ' + region + ')');

  // 1. List existing projects (reuse "saber" instead of creating a duplicate).
  const projectsRes = await api('GET', '/v1/projects');
  if (projectsRes.networkError) {
    errOut('error: could not reach ' + apiUrl + ': ' + projectsRes.networkError.message);
    return { exitCode: 1 };
  }
  if (!projectsRes.ok) {
    errOut('error: GET /v1/projects failed (HTTP ' + projectsRes.status + '): ' + errorMessage(projectsRes));
    return { exitCode: 1 };
  }
  const projects = Array.isArray(projectsRes.json)
    ? projectsRes.json
    : (projectsRes.json && Array.isArray(projectsRes.json.projects) ? projectsRes.json.projects : []);
  if (projectsRes.json != null && !Array.isArray(projectsRes.json) && !Array.isArray(projectsRes.json.projects)) {
    errOut('error: GET /v1/projects returned an unexpected response shape.');
    return { exitCode: 1 };
  }

  let project = null;
  let reused = false;
  const existing = orgId
    ? projects.find((p) => p && p.name === name && (!p.organization_id || p.organization_id === orgId))
    : projects.find((p) => p && p.name === name);
  if (existing) {
    project = existing;
    reused = true;
    if (!orgId && project.organization_id) orgId = String(project.organization_id);
    const existingRef = projectRef(project);
    out('Found existing project "' + name + '"' + (existingRef ? ' (' + existingRef + ')' : '') +
      (orgId ? ' in org ' + orgId : '') + ' — reusing it.');
    if (!existingRef) {
      errOut('error: existing project "' + name + '" has no project ref in the Management API response.');
      return { exitCode: 1 };
    }
  } else {
    // 2. Resolve the target organization when SUPABASE_ORG_ID is not set.
    if (!orgId) {
      const discovered = await discoverOrg(projects);
      if (discovered.error) {
        errOut(discovered.error);
        return { exitCode: 1 };
      }
      orgId = discovered.orgId;
      out('Selected organization: ' + discovered.label);
    }
    // 3. Create the project.
    out('Creating project "' + name + '" in org ' + orgId + ' (' + region + ')…');
    const createRes = await api('POST', '/v1/projects', {
      name: name,
      organization_id: orgId,
      region: region,
      db_pass: dbPassword
    });
    if (createRes.networkError) {
      errOut('error: could not reach ' + apiUrl + ' to create the project: ' + createRes.networkError.message);
      return { exitCode: 1 };
    }
    if (!createRes.ok) {
      if (isFreeLimitError(createRes.status, createRes.text, createRes.json)) {
        printLimitRemediation(errOut, createRes, { name: name, region: region });
        return { exitCode: 2, limit: true };
      }
      errOut('error: POST /v1/projects failed (HTTP ' + createRes.status + '): ' + errorMessage(createRes));
      return { exitCode: 1 };
    }
    project = createRes.json && typeof createRes.json === 'object' && !Array.isArray(createRes.json) ? createRes.json : {};
  }

  const ref = projectRef(project);
  if (!ref) {
    errOut('error: the Management API response did not include a project ref (id).');
    return { exitCode: 1 };
  }

  // 4. Poll until the project is ACTIVE_HEALTHY (bounded by --timeout-ms).
  const health = await waitForHealthy(ref);
  if (!health.ok) {
    errOut(health.error);
    return { exitCode: 1 };
  }
  out('Project is ACTIVE_HEALTHY: ' + ref);

  // 5. Read the public anon/publishable key (never store or print service keys).
  const keysRes = await api('GET', '/v1/projects/' + encodeURIComponent(ref) + '/api-keys?reveal=true');
  if (keysRes.networkError) {
    errOut('error: could not fetch API keys: ' + keysRes.networkError.message);
    return { exitCode: 1 };
  }
  if (!keysRes.ok) {
    errOut('error: GET /v1/projects/' + ref + '/api-keys?reveal=true failed (HTTP ' + keysRes.status + '): ' + errorMessage(keysRes));
    return { exitCode: 1 };
  }
  const anonKey = extractAnonKey(keysRes.json);
  if (!anonKey) {
    errOut('error: no anon/publishable API key found in the Management API response. Check the API keys in the Supabase Dashboard.');
    return { exitCode: 1 };
  }

  // 6. Write the local env file (0600, never committed).
  const projectUrl = 'https://' + ref + '.supabase.co';
  const dateStamp = new Date(now()).toISOString().slice(0, 10);
  const content = [
    '# Saber — Supabase project credentials.',
    '# Generated by scripts/supabase/provision.js on ' + dateStamp + '.',
    '# Secret: never commit this file. Source it locally or copy the public values to your host env.',
    'SUPABASE_URL=' + envValue(projectUrl),
    'SUPABASE_ANON_KEY=' + envValue(anonKey),
    'SUPABASE_PROJECT_REF=' + envValue(ref),
    'SUPABASE_DB_PASSWORD=' + envValue(dbPassword),
    ''
  ].join('\n');
  try {
    fsImpl.mkdirSync(path.dirname(envFile), { recursive: true, mode: 0o700 });
    fsImpl.writeFileSync(envFile, content, { mode: 0o600 });
    if (typeof fsImpl.chmodSync === 'function') fsImpl.chmodSync(envFile, 0o600);
  } catch (err) {
    errOut('error: could not write env file ' + envFile + ': ' + (err && err.message ? err.message : String(err)));
    return { exitCode: 1 };
  }

  out((reused ? 'Reused' : 'Created') + ' project "' + name + '": ' + projectUrl);
  out('Wrote env file: ' + envFile + ' (mode 600)');
  out('Next steps:');
  out('  1. Load the env file and link the CLI:');
  out('       set -a; . "' + envFile + '"; set +a');
  out('       supabase link --project-ref ' + ref);
  out('  2. Push the schema migration:');
  out('       supabase db push --password "$SUPABASE_DB_PASSWORD"');
  out('  3. Configure Google OAuth and redirect URLs (docs/SUPABASE.md).');
  out('  4. Set SUPABASE_URL and SUPABASE_ANON_KEY in your host/Railway environment (never a service-role key).');

  return {
    exitCode: 0,
    projectRef: ref,
    projectUrl: projectUrl,
    envFile: envFile,
    reused: reused,
    organizationId: orgId
  };
}

if (require.main === module) {
  provision({ argv: process.argv.slice(2) })
    .then((result) => {
      process.exitCode = result && typeof result.exitCode === 'number' ? result.exitCode : 0;
    })
    .catch((err) => {
      process.stderr.write('error: ' + (err && err.message ? err.message : String(err)) + '\n');
      process.exitCode = 1;
    });
}

module.exports = {
  provision,
  parseArgs,
  extractAnonKey,
  isFreeLimitError,
  envValue,
  DEFAULT_API_URL,
  DEFAULT_PROJECT_NAME,
  DEFAULT_REGION,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_TIMEOUT_MS
};
