/* Node tests for Goal 5 + 6 backend pieces:
   - supabase/config.toml + migration static checks (schema, constraints, RLS, triggers)
   - scripts/supabase/provision.js against a local mock Management API server
     (dry-run, create + poll + env file, free-plan limit exit 2, reuse, org discovery, timeout)
   - GET /api/config (configured / unconfigured / partial)
   - POST /api/suggestions (validation, 8 KB limit, rate limit, not configured,
     configured insert with anon / user token, invalid token, upstream failures)
   Run: node tests/supabase.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const { createSaberServer } = require(path.join(ROOT, 'src', 'server.js'));
const { loadConfig, getSupabaseConfig } = require(path.join(ROOT, 'src', 'config.js'));
const { provision, parseArgs, extractAnonKey, isFreeLimitError } = require(path.join(ROOT, 'scripts', 'supabase', 'provision.js'));

const silentLogger = { warn() {}, error() {} };

/* ---------------- mock HTTP server ---------------- */

async function startMock(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch (err) { body = raw; }
      const entry = { method: req.method, url: req.url, headers: req.headers, body, raw };
      requests.push(entry);
      let out;
      try {
        out = await handler(entry, requests);
      } catch (err) {
        out = { status: 500, body: { error: err.message } };
      }
      if (!out) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      const status = out.status || 200;
      let payload = '';
      if (out.body !== undefined && out.body !== null) {
        payload = typeof out.body === 'string' ? out.body : JSON.stringify(out.body);
      }
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, out.headers || {}));
      res.end(payload);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    requests,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

function capture() {
  const lines = [];
  return {
    lines,
    write(line) { lines.push(String(line)); },
    text() { return lines.join('\n'); }
  };
}

function fakeClock(start) {
  const state = { t: start || 1000000, sleeps: [] };
  return {
    state,
    now: () => state.t,
    sleep: async (ms) => { state.sleeps.push(ms); state.t += Math.max(1, ms); }
  };
}

/* ---------------- 1. schema + config.toml ---------------- */

function checkSchemaFiles() {
  const configPath = path.join(ROOT, 'supabase', 'config.toml');
  const migrationPath = path.join(ROOT, 'supabase', 'migrations', '20261230000001_saber_init.sql');
  assert.ok(fs.existsSync(configPath), 'supabase/config.toml exists');
  assert.ok(fs.existsSync(migrationPath), 'initial migration exists');

  const toml = fs.readFileSync(configPath, 'utf8');
  assert.ok(/^project_id = "saber"$/m.test(toml), 'config.toml project_id = saber');
  assert.ok(/^\[api\]$/m.test(toml), 'config.toml has [api]');
  assert.ok(/^\[auth\]$/m.test(toml), 'config.toml has [auth]');
  assert.ok(/^\[auth\.external\.google\]$/m.test(toml), 'config.toml has Google provider section');
  assert.ok(toml.includes('site_url = "http://localhost:4173"'), 'local site_url documented');
  assert.ok(/SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET/.test(toml), 'Google secret via env substitution, never hardcoded');
  assert.ok(!/client_secret\s*=\s*"[^"]+"/.test(toml), 'no hardcoded OAuth secret in config.toml');

  const sql = fs.readFileSync(migrationPath, 'utf8');
  const compact = sql.replace(/\s+/g, ' ');
  for (const needle of [
    'create table if not exists public.profiles',
    'id uuid primary key references auth.users (id) on delete cascade',
    'display_name text',
    'avatar_url text',
    "locale text check (locale in ('en', 'es'))",
    'created_at timestamptz not null default now()',
    'updated_at timestamptz not null default now()',
    'create table if not exists public.question_suggestions',
    'id bigint generated always as identity primary key',
    'user_id uuid references auth.users (id) on delete set null',
    'prompt_id text not null check (char_length(prompt_id) between 1 and 40)',
    'suggestion text not null check (char_length(suggestion) between 1 and 200)',
    "lang text not null check (lang in ('en', 'es'))",
    "status text not null default 'pending' check (status in ('pending', 'approved', 'rejected'))",
    'create index if not exists question_suggestions_user_id_idx',
    'create index if not exists question_suggestions_created_at_idx',
    'create index if not exists question_suggestions_status_idx',
    'create or replace function public.handle_new_user()',
    'security definer',
    "set search_path = ''",
    'raw_user_meta_data',
    'create trigger on_auth_user_created after insert on auth.users',
    'create trigger profiles_set_updated_at before update on public.profiles',
    'create or replace function public.set_updated_at()',
    'alter table public.profiles enable row level security',
    'alter table public.question_suggestions enable row level security',
    'create policy "profiles: select own" on public.profiles for select to authenticated using ((select auth.uid()) = id)',
    'create policy "profiles: update own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id)',
    'create policy "question_suggestions: insert public" on public.question_suggestions for insert to anon, authenticated with check ((user_id is null) or (user_id = (select auth.uid())))',
    'create policy "question_suggestions: select own" on public.question_suggestions for select to authenticated using (user_id = (select auth.uid()))',
    'revoke all on table public.profiles from anon, authenticated',
    'grant select, update on table public.profiles to authenticated',
    'grant insert on table public.question_suggestions to anon, authenticated',
    'grant select on table public.question_suggestions to authenticated'
  ]) {
    assert.ok(compact.includes(needle), 'migration includes: ' + needle);
  }
  // Least privilege: no client insert policy for profiles, no client update/delete for suggestions.
  assert.ok(!/create policy[^;]*on public\.profiles\s+for insert/i.test(sql), 'profiles has no client insert policy');
  assert.ok(!/create policy[^;]*on public\.profiles\s+for delete/i.test(sql), 'profiles has no delete policy');
  assert.ok(!/create policy[^;]*on public\.question_suggestions\s+for update/i.test(sql), 'suggestions has no update policy');
  assert.ok(!/create policy[^;]*on public\.question_suggestions\s+for delete/i.test(sql), 'suggestions has no delete policy');
  assert.ok(!/grant\s+(all|update|delete)[^;]*on table public\.question_suggestions\s+to\s+(anon|authenticated)/i.test(sql), 'no update/delete grants on suggestions');
  assert.ok(/revoke all on function public\.handle_new_user\(\) from public, anon, authenticated/.test(compact), 'security definer trigger function not callable via RPC');

  // getSupabaseConfig helper.
  assert.deepStrictEqual(getSupabaseConfig({}), { supabaseUrl: '', supabaseAnonKey: '', authEnabled: false });
  assert.deepStrictEqual(getSupabaseConfig({ supabaseUrl: 'https://p.supabase.co', supabaseAnonKey: '' }), { supabaseUrl: '', supabaseAnonKey: '', authEnabled: false });
  assert.deepStrictEqual(getSupabaseConfig({ supabaseUrl: '', supabaseAnonKey: 'anon' }), { supabaseUrl: '', supabaseAnonKey: '', authEnabled: false });
  assert.deepStrictEqual(getSupabaseConfig({ supabaseUrl: 'ftp://p.supabase.co', supabaseAnonKey: 'anon' }), { supabaseUrl: '', supabaseAnonKey: '', authEnabled: false });
  assert.deepStrictEqual(
    getSupabaseConfig({ supabaseUrl: ' https://p.supabase.co/ ', supabaseAnonKey: ' anon ' }),
    { supabaseUrl: 'https://p.supabase.co', supabaseAnonKey: 'anon', authEnabled: true }
  );
  console.log('ok schema: config.toml + migration (tables, constraints, indexes, triggers, RLS policies, grants)');
}

/* ---------------- 2. provisioning script ---------------- */

async function checkProvisionDryRun() {
  const out = capture();
  const err = capture();
  let called = 0;
  const res = await provision({
    argv: ['--dry-run', '--env-file', '/tmp/saber-dry.env', '--org', 'org-123'],
    env: { SUPABASE_DB_PASSWORD: 'do-not-print-this' },
    fetchImpl: async () => { called++; throw new Error('dry run must not fetch'); },
    stdout: out.write,
    stderr: err.write
  });
  assert.strictEqual(res.exitCode, 0);
  assert.strictEqual(called, 0, 'dry-run makes no network calls');
  assert.strictEqual(err.lines.length, 0, 'dry-run prints no errors');
  const text = out.text();
  assert.ok(text.includes('Dry run'));
  assert.ok(text.includes('GET    /v1/projects'));
  assert.ok(text.includes('POST   /v1/projects'));
  assert.ok(text.includes('"name":"saber"'));
  assert.ok(text.includes('"organization_id":"org-123"'));
  assert.ok(text.includes('"region":"eu-central-1"'));
  assert.ok(text.includes('ACTIVE_HEALTHY'));
  assert.ok(text.includes('/api-keys?reveal=true'));
  assert.ok(text.includes('/tmp/saber-dry.env'));
  assert.ok(text.includes('mode 600'));
  assert.ok(text.includes('supabase link --project-ref'));
  assert.ok(!text.includes('do-not-print-this'), 'dry-run never echoes the db password');
  assert.ok(!text.includes('service_role'), 'no service-role key involved');

  // Without an org id, dry-run mentions org discovery instead of failing.
  const out2 = capture();
  const err2 = capture();
  const res2 = await provision({
    argv: ['--dry-run', '--env-file', '/tmp/x.env', '--region', 'us-east-1'],
    env: {},
    fetchImpl: async () => { throw new Error('no fetch'); },
    stdout: out2.write,
    stderr: err2.write
  });
  assert.strictEqual(res2.exitCode, 0);
  assert.ok(out2.text().includes('/v1/organizations'));
  assert.ok(out2.text().includes('"region":"us-east-1"'));

  // Help + bad flags.
  const helpOut = capture();
  const help = await provision({ argv: ['--help'], env: {}, stdout: helpOut.write, stderr: capture().write });
  assert.strictEqual(help.exitCode, 0);
  assert.ok(helpOut.text().includes('Usage:'));
  const badErr = capture();
  const bad = await provision({ argv: ['--nope'], env: {}, stdout: capture().write, stderr: badErr.write });
  assert.strictEqual(bad.exitCode, 1);
  assert.ok(badErr.text().includes('Unknown option'));
  assert.deepStrictEqual(parseArgs(['--dry-run', '--org=abc', '--db-password', 'pw']), { dryRun: true, help: false, orgId: 'abc', dbPassword: 'pw' });
  console.log('ok provision dry-run: planned API calls, no network, no secrets echoed, flags/help');
}

async function checkProvisionCreateFlow() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-provision-'));
  const envFile = path.join(tmpDir, 'nested', 'supabase.env');
  let projectPolls = 0;
  const mock = await startMock(async (req) => {
    assert.strictEqual(req.headers.authorization, 'Bearer mgmt-token', 'management requests use the access token');
    if (req.method === 'GET' && req.url === '/v1/projects') return { status: 200, body: [] };
    if (req.method === 'POST' && req.url === '/v1/projects') {
      assert.deepStrictEqual(req.body, {
        name: 'saber',
        organization_id: 'org-abc',
        region: 'eu-central-1',
        db_pass: 'super-secret-pass'
      });
      return { status: 201, body: { id: 'abcdefghijklmnopqrst', name: 'saber', organization_id: 'org-abc', region: 'eu-central-1', status: 'COMING_UP' } };
    }
    if (req.method === 'GET' && req.url === '/v1/projects/abcdefghijklmnopqrst') {
      projectPolls++;
      if (projectPolls < 3) return { status: 200, body: { id: 'abcdefghijklmnopqrst', status: projectPolls === 1 ? 'COMING_UP' : 'ACTIVE_UNHEALTHY' } };
      return { status: 200, body: { id: 'abcdefghijklmnopqrst', status: 'ACTIVE_HEALTHY' } };
    }
    if (req.method === 'GET' && req.url === '/v1/projects/abcdefghijklmnopqrst/api-keys?reveal=true') {
      return {
        status: 200,
        body: [
          { name: 'anon', api_key: 'anon-public-key-xyz' },
          { name: 'service_role', api_key: 'service-role-secret-must-not-leak' }
        ]
      };
    }
    return null;
  });
  const out = capture();
  const err = capture();
  const clock = fakeClock();
  try {
    const res = await provision({
      argv: ['--api-url', mock.url, '--env-file', envFile, '--poll-interval-ms', '250', '--timeout-ms', '5000'],
      env: {
        SUPABASE_ACCESS_TOKEN: 'mgmt-token',
        SUPABASE_ORG_ID: 'org-abc',
        SUPABASE_DB_PASSWORD: 'super-secret-pass'
      },
      stdout: out.write,
      stderr: err.write,
      now: clock.now,
      sleep: clock.sleep
    });
    assert.strictEqual(res.exitCode, 0, 'provision succeeds: ' + err.text());
    assert.strictEqual(res.projectRef, 'abcdefghijklmnopqrst');
    assert.strictEqual(res.reused, false);
    assert.strictEqual(res.envFile, envFile);
    assert.strictEqual(err.lines.length, 0);
    assert.strictEqual(projectPolls, 3, 'polled until ACTIVE_HEALTHY');
    assert.strictEqual(clock.state.sleeps.length, 2, 'slept between polls');
    assert.ok(clock.state.sleeps.every((ms) => ms === 250));
    const calls = mock.requests.map((r) => r.method + ' ' + r.url);
    assert.deepStrictEqual(calls, [
      'GET /v1/projects',
      'POST /v1/projects',
      'GET /v1/projects/abcdefghijklmnopqrst',
      'GET /v1/projects/abcdefghijklmnopqrst',
      'GET /v1/projects/abcdefghijklmnopqrst',
      'GET /v1/projects/abcdefghijklmnopqrst/api-keys?reveal=true'
    ]);
    const text = out.text();
    assert.ok(text.includes('Project status: COMING_UP'));
    assert.ok(text.includes('Project status: ACTIVE_HEALTHY'));
    assert.ok(text.includes('Created project "saber": https://abcdefghijklmnopqrst.supabase.co'));
    assert.ok(text.includes('Wrote env file: ' + envFile + ' (mode 600)'));
    assert.ok(text.includes('supabase link --project-ref abcdefghijklmnopqrst'));
    assert.ok(text.includes('supabase db push --password "$SUPABASE_DB_PASSWORD"'));

    // Secrets never printed to stdout/stderr.
    for (const secret of ['mgmt-token', 'super-secret-pass', 'anon-public-key-xyz', 'service-role-secret-must-not-leak']) {
      assert.ok(!text.includes(secret), 'stdout must not contain secret: ' + secret);
      assert.ok(!err.text().includes(secret), 'stderr must not contain secret: ' + secret);
    }

    // Env file written with 0600 and the four expected values (no service-role key).
    const stat = fs.statSync(envFile);
    assert.strictEqual(stat.mode & 0o777, 0o600, 'env file mode 600');
    const envText = fs.readFileSync(envFile, 'utf8');
    assert.ok(envText.includes('SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co'));
    assert.ok(envText.includes('SUPABASE_ANON_KEY=anon-public-key-xyz'));
    assert.ok(envText.includes('SUPABASE_PROJECT_REF=abcdefghijklmnopqrst'));
    assert.ok(envText.includes('SUPABASE_DB_PASSWORD=super-secret-pass'));
    assert.ok(!envText.includes('service-role-secret-must-not-leak'), 'service-role key never written');
    assert.ok(!envText.includes('mgmt-token'), 'access token never written');
    assert.ok(envText.startsWith('# Saber — Supabase project credentials.'), 'header comment');
  } finally {
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log('ok provision create flow: POST project, poll to ACTIVE_HEALTHY, anon key, 0600 env file, next steps');
}

async function checkProvisionLimitError() {
  const mock = await startMock(async (req) => {
    if (req.method === 'GET' && req.url === '/v1/projects') return { status: 200, body: [] };
    if (req.method === 'POST' && req.url === '/v1/projects') {
      return {
        status: 400,
        body: {
          code: 'entitlement_required',
          message: 'free_project_limit: project limit reached — you can only have 2 active free projects'
        }
      };
    }
    return null;
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-provision-limit-'));
  const envFile = path.join(tmpDir, 'limit.env');
  const out = capture();
  const err = capture();
  try {
    const res = await provision({
      argv: ['--api-url', mock.url, '--env-file', envFile],
      env: { SUPABASE_ACCESS_TOKEN: 'tok', SUPABASE_ORG_ID: 'org-abc', SUPABASE_DB_PASSWORD: 'password-123' },
      stdout: out.write,
      stderr: err.write
    });
    assert.strictEqual(res.exitCode, 2, 'free-plan limit exits with code 2');
    assert.strictEqual(res.limit, true);
    const text = err.text();
    assert.ok(/free-plan limit reached/i.test(text), 'mentions free-plan limit: ' + text);
    assert.ok(/entitlement_required|free_project_limit/.test(text), 'includes upstream error');
    assert.ok(/Pause or delete/i.test(text), 'remediation: pause/delete a project');
    assert.ok(/upgrade/i.test(text), 'remediation: upgrade org');
    assert.ok(/re-run/i.test(text), 'tells the user to re-run');
    assert.ok(text.includes('https://supabase.com/dashboard/projects'));
    assert.ok(text.includes('npm run supabase:provision'));
    assert.strictEqual(fs.existsSync(envFile), false, 'no env file on failure');
    assert.strictEqual(mock.requests.length, 2, 'only GET projects + POST projects');
  } finally {
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  // Detection helper covers the known variants + rejects unrelated errors.
  assert.strictEqual(isFreeLimitError(400, '{"message":"entitlement_required"}', { message: 'entitlement_required' }), true);
  assert.strictEqual(isFreeLimitError(402, 'free_project_limit', null), true);
  assert.strictEqual(isFreeLimitError(403, '{"message":"Free plan limit of 2 active projects reached"}', null), true);
  assert.strictEqual(isFreeLimitError(400, '{"message":"invalid region"}', { message: 'invalid region' }), false);
  console.log('ok provision limit: entitlement_required/free_project_limit → exit 2 with remediation, no env file');
}

async function checkProvisionReuseAndShapes() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-provision-reuse-'));
  const envFile = path.join(tmpDir, 'reuse.env');
  const mock = await startMock(async (req) => {
    if (req.method === 'GET' && req.url === '/v1/projects') {
      return {
        status: 200,
        body: [
          { id: 'otherproj1234567890a', name: 'app', organization_id: 'org-other', status: 'ACTIVE_HEALTHY' },
          { id: 'existref1234567890ab', name: 'saber', organization_id: 'org-abc', status: 'COMING_UP' }
        ]
      };
    }
    if (req.method === 'POST' && req.url === '/v1/projects') {
      throw new Error('POST /v1/projects must not be called when "saber" already exists');
    }
    if (req.method === 'GET' && req.url === '/v1/projects/existref1234567890ab') {
      return { status: 200, body: { id: 'existref1234567890ab', status: 'ACTIVE_HEALTHY' } };
    }
    if (req.method === 'GET' && req.url === '/v1/projects/existref1234567890ab/api-keys?reveal=true') {
      // Legacy object shape.
      return { status: 200, body: { anon_key: 'legacy-anon-key-777' } };
    }
    return null;
  });
  const out = capture();
  const err = capture();
  try {
    const res = await provision({
      argv: ['--api-url', mock.url, '--env-file', envFile],
      env: { SUPABASE_ACCESS_TOKEN: 'tok', SUPABASE_ORG_ID: 'org-abc', SUPABASE_DB_PASSWORD: 'password-123' },
      stdout: out.write,
      stderr: err.write
    });
    assert.strictEqual(res.exitCode, 0, err.text());
    assert.strictEqual(res.reused, true);
    assert.strictEqual(res.projectRef, 'existref1234567890ab');
    assert.ok(out.text().includes('Found existing project "saber"'));
    assert.ok(out.text().includes('Reused project "saber"'));
    assert.ok(!mock.requests.some((r) => r.method === 'POST'), 'no POST /v1/projects on reuse');
    const envText = fs.readFileSync(envFile, 'utf8');
    assert.ok(envText.includes('SUPABASE_URL=https://existref1234567890ab.supabase.co'));
    assert.ok(envText.includes('SUPABASE_ANON_KEY=legacy-anon-key-777'));
  } finally {
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Paused existing project → clear error instead of hanging/failing obscurely.
  {
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-provision-paused-'));
    const paused = await startMock(async (req) => {
      if (req.method === 'GET' && req.url === '/v1/projects') {
        return { status: 200, body: [{ id: 'pausedref1234567890a', name: 'saber', organization_id: 'org-abc', status: 'INACTIVE' }] };
      }
      if (req.method === 'GET' && req.url === '/v1/projects/pausedref1234567890a') {
        return { status: 200, body: { id: 'pausedref1234567890a', status: 'INACTIVE' } };
      }
      return null;
    });
    const err = capture();
    try {
      const res = await provision({
        argv: ['--api-url', paused.url, '--env-file', path.join(tmpDir2, 'paused.env')],
        env: { SUPABASE_ACCESS_TOKEN: 'tok', SUPABASE_ORG_ID: 'org-abc', SUPABASE_DB_PASSWORD: 'password-123' },
        stdout: capture().write,
        stderr: err.write
      });
      assert.strictEqual(res.exitCode, 1);
      assert.ok(/paused \(INACTIVE\)/.test(err.text()) && /Restore/.test(err.text()), err.text());
    } finally {
      await paused.close();
      fs.rmSync(tmpDir2, { recursive: true, force: true });
    }
  }

  // API key shape extraction (new + legacy).
  assert.strictEqual(extractAnonKey([{ name: 'anon', api_key: 'a1' }, { name: 'service_role', api_key: 's1' }]), 'a1');
  assert.strictEqual(extractAnonKey([{ type: 'publishable', api_key: 'sb_publishable_1' }]), 'sb_publishable_1');
  assert.strictEqual(extractAnonKey({ api_keys: [{ name: 'anon', api_key: 'a2' }] }), 'a2');
  assert.strictEqual(extractAnonKey({ anon_key: 'a3' }), 'a3');
  assert.strictEqual(extractAnonKey({ anon: 'a4' }), 'a4');
  assert.strictEqual(extractAnonKey({ anon: { api_key: 'a5' } }), 'a5');
  assert.strictEqual(extractAnonKey([{ name: 'service_role', api_key: 's2' }]), '', 'service_role key is never chosen');
  assert.strictEqual(extractAnonKey(null), '');
  console.log('ok provision reuse: existing "saber" reused (no POST), legacy key shape, paused project handled, key extraction');
}

async function checkProvisionOrgDiscoveryAndTimeout() {
  // No SUPABASE_ORG_ID: pick the single org with 0 active projects.
  {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-provision-org-'));
    let createdOrg = null;
    const mock = await startMock(async (req) => {
      if (req.method === 'GET' && req.url === '/v1/projects') {
        return {
          status: 200,
          body: [
            { id: 'p1', name: 'app', organization_id: 'org-full', status: 'ACTIVE_HEALTHY' },
            { id: 'p2', name: 'production', organization_id: 'org-full', status: 'ACTIVE_HEALTHY' }
          ]
        };
      }
      if (req.method === 'GET' && req.url === '/v1/organizations') {
        return { status: 200, body: [{ id: 'org-full', name: 'horsite' }, { id: 'org-empty', name: 'saber-org' }] };
      }
      if (req.method === 'POST' && req.url === '/v1/projects') {
        createdOrg = req.body.organization_id;
        return { status: 201, body: { id: 'newref1234567890abcd', status: 'COMING_UP' } };
      }
      if (req.method === 'GET' && req.url === '/v1/projects/newref1234567890abcd') {
        return { status: 200, body: { id: 'newref1234567890abcd', status: 'ACTIVE_HEALTHY' } };
      }
      if (req.method === 'GET' && req.url === '/v1/projects/newref1234567890abcd/api-keys?reveal=true') {
        return { status: 200, body: [{ name: 'anon', api_key: 'anon-key-discovered' }] };
      }
      return null;
    });
    const out = capture();
    const err = capture();
    try {
      const res = await provision({
        argv: ['--api-url', mock.url, '--env-file', path.join(tmpDir, 'discovered.env')],
        env: { SUPABASE_ACCESS_TOKEN: 'tok', SUPABASE_DB_PASSWORD: 'password-123' },
        stdout: out.write,
        stderr: err.write
      });
      assert.strictEqual(res.exitCode, 0, err.text());
      assert.strictEqual(createdOrg, 'org-empty', 'project created in the org with 0 projects');
      assert.ok(out.text().includes('Selected organization: saber-org (org-empty)'));
    } finally {
      await mock.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  // Ambiguous orgs (two with 0 projects) → error with instructions, no POST.
  {
    const mock = await startMock(async (req) => {
      if (req.method === 'GET' && req.url === '/v1/projects') return { status: 200, body: [] };
      if (req.method === 'GET' && req.url === '/v1/organizations') {
        return { status: 200, body: [{ id: 'org-a', name: 'A' }, { id: 'org-b', name: 'B' }] };
      }
      return null;
    });
    const err = capture();
    try {
      const res = await provision({
        argv: ['--api-url', mock.url, '--env-file', '/tmp/never.env'],
        env: { SUPABASE_ACCESS_TOKEN: 'tok', SUPABASE_DB_PASSWORD: 'password-123' },
        stdout: capture().write,
        stderr: err.write
      });
      assert.strictEqual(res.exitCode, 1);
      assert.ok(/ambiguous/i.test(err.text()) && err.text().includes('SUPABASE_ORG_ID'), err.text());
      assert.ok(err.text().includes('org-a') && err.text().includes('org-b'));
      assert.ok(!mock.requests.some((r) => r.method === 'POST'), 'no POST on ambiguity');
    } finally {
      await mock.close();
    }
  }
  // Status polling timeout (deterministic clock).
  {
    const mock = await startMock(async (req) => {
      if (req.method === 'GET' && req.url === '/v1/projects') return { status: 200, body: [] };
      if (req.method === 'POST' && req.url === '/v1/projects') return { status: 201, body: { id: 'slowref1234567890ab' } };
      if (req.method === 'GET' && req.url === '/v1/projects/slowref1234567890ab') {
        return { status: 200, body: { id: 'slowref1234567890ab', status: 'COMING_UP' } };
      }
      return null;
    });
    const err = capture();
    const clock = fakeClock();
    try {
      const res = await provision({
        argv: ['--api-url', mock.url, '--env-file', '/tmp/never2.env', '--poll-interval-ms', '400', '--timeout-ms', '1000'],
        env: { SUPABASE_ACCESS_TOKEN: 'tok', SUPABASE_ORG_ID: 'org-abc', SUPABASE_DB_PASSWORD: 'password-123' },
        stdout: capture().write,
        stderr: err.write,
        now: clock.now,
        sleep: clock.sleep
      });
      assert.strictEqual(res.exitCode, 1);
      assert.ok(/timed out/i.test(err.text()) && err.text().includes('ACTIVE_HEALTHY'), err.text());
      assert.ok(clock.state.sleeps.length >= 2 && clock.state.sleeps.every((ms) => ms <= 400));
    } finally {
      await mock.close();
    }
  }
  // Missing credentials fail before any network call.
  {
    let called = 0;
    const err = capture();
    const res = await provision({
      argv: [],
      env: {},
      fetchImpl: async () => { called++; throw new Error('no'); },
      stdout: capture().write,
      stderr: err.write
    });
    assert.strictEqual(res.exitCode, 1);
    assert.ok(err.text().includes('SUPABASE_ACCESS_TOKEN'));
    assert.strictEqual(called, 0);
    const err2 = capture();
    const res2 = await provision({
      argv: [],
      env: { SUPABASE_ACCESS_TOKEN: 'tok' },
      fetchImpl: async () => { called++; throw new Error('no'); },
      stdout: capture().write,
      stderr: err2.write
    });
    assert.strictEqual(res2.exitCode, 1);
    assert.ok(err2.text().includes('password'));
    assert.strictEqual(called, 0);
  }
  console.log('ok provision org discovery/ambiguity, poll timeout, missing-credential validation');
}

/* ---------------- 3. server APIs ---------------- */

async function withServer(options, fn) {
  const { server } = createSaberServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function postSuggestion(base, body, headers) {
  const init = {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {})
  };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return fetch(base + '/api/suggestions', init);
}

async function checkConfigEndpoint() {
  // Unconfigured.
  await withServer({ env: {}, logger: silentLogger }, async (base) => {
    const r = await fetch(base + '/api/config');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('cache-control'), 'no-store');
    assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
    assert.deepStrictEqual(await r.json(), { ok: true, authEnabled: false, supabaseUrl: '', supabaseAnonKey: '' });
    const post = await fetch(base + '/api/config', { method: 'POST' });
    assert.strictEqual(post.status, 405);
    assert.strictEqual((await post.json()).error, 'method_not_allowed');
    const head = await fetch(base + '/api/config', { method: 'HEAD' });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(await head.text(), '');
  });

  // Partial configs are ignored (empty values, authEnabled false) + startup warning.
  for (const partial of [
    { supabaseUrl: 'https://proj.supabase.co', supabaseAnonKey: '' },
    { supabaseUrl: '', supabaseAnonKey: 'anon-key' },
    { supabaseUrl: 'not-a-url', supabaseAnonKey: 'anon-key' }
  ]) {
    const warnings = [];
    const logger = { warn: (m) => warnings.push(m), error() {} };
    await withServer({ config: partial, logger }, async (base) => {
      const r = await fetch(base + '/api/config');
      assert.strictEqual(r.status, 200);
      assert.deepStrictEqual(await r.json(), { ok: true, authEnabled: false, supabaseUrl: '', supabaseAnonKey: '' });
    });
    assert.strictEqual(warnings.length, 1, 'warns once for partial/invalid config');
    assert.ok(warnings[0].includes('Supabase auth disabled'));
  }

  // Configured.
  const warnings = [];
  const logger = { warn: (m) => warnings.push(m), error() {} };
  await withServer({ config: { supabaseUrl: 'https://proj.supabase.co/', supabaseAnonKey: ' public-anon-key ' }, logger }, async (base) => {
    const r = await fetch(base + '/api/config');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('cache-control'), 'no-store');
    assert.deepStrictEqual(await r.json(), {
      ok: true,
      authEnabled: true,
      supabaseUrl: 'https://proj.supabase.co',
      supabaseAnonKey: 'public-anon-key'
    });
  });
  assert.strictEqual(warnings.length, 0, 'no warning when fully configured');
  console.log('ok /api/config: unconfigured/partial/configured, no-store, no secrets, startup warning');
}

async function checkSuggestionsValidationAndLimits() {
  const clock = { t: 1000000 };
  await withServer({
    env: {},
    logger: silentLogger,
    suggestionsRateLimit: false,
    fetchImpl: async () => { throw new Error('upstream must not be called when unconfigured'); }
  }, async (base) => {
    // Not configured → 202 local-only fallback.
    let r = await postSuggestion(base, { promptId: 'rar-01', text: '  New answer  ', lang: 'en', date: '2026-12-30' });
    assert.strictEqual(r.status, 202);
    assert.strictEqual(r.headers.get('cache-control'), 'no-store');
    assert.deepStrictEqual(await r.json(), { ok: true, stored: false, reason: 'not_configured' });

    r = await postSuggestion(base, { promptId: 'mc-03', text: 'x'.repeat(200), lang: 'es' });
    assert.strictEqual(r.status, 202, 'optional date omitted + 200-char text accepted');
    assert.deepStrictEqual(await r.json(), { ok: true, stored: false, reason: 'not_configured' });

    // Validation failures → 400 { error: 'invalid_payload', details: [...] }.
    const invalidBodies = [
      {},
      { promptId: 'rar-01', text: '', lang: 'en' },
      { promptId: 'rar-01', text: '   ', lang: 'en' },
      { promptId: 'rar-01', text: 'x'.repeat(201), lang: 'en' },
      { promptId: 'RAR-01', text: 'valid', lang: 'en' },
      { promptId: 'has space', text: 'valid', lang: 'en' },
      { promptId: 'a'.repeat(41), text: 'valid', lang: 'en' },
      { promptId: 'rar-01', text: 'valid', lang: 'fr' },
      { promptId: 'rar-01', text: 'valid', lang: 'en', date: '30-12-2026' },
      { promptId: 123, text: 456, lang: null },
      []
    ];
    for (const body of invalidBodies) {
      r = await postSuggestion(base, body);
      assert.strictEqual(r.status, 400, 'invalid body rejected: ' + JSON.stringify(body));
      const data = await r.json();
      assert.strictEqual(data.error, 'invalid_payload');
      assert.ok(Array.isArray(data.details) && data.details.length > 0, 'details array present');
    }
    // Invalid / empty JSON.
    r = await postSuggestion(base, '{bad json');
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error, 'invalid_payload');
    r = await postSuggestion(base, '');
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error, 'invalid_payload');

    // Oversized body (> 8 KB) → 413 before validation.
    r = await postSuggestion(base, { promptId: 'rar-01', text: 'x'.repeat(9000), lang: 'en' });
    assert.strictEqual(r.status, 413);
    assert.strictEqual((await r.json()).error, 'payload_too_large');

    // Method not allowed.
    r = await fetch(base + '/api/suggestions');
    assert.strictEqual(r.status, 405);
    assert.strictEqual(r.headers.get('allow'), 'POST');
    assert.strictEqual((await r.json()).error, 'method_not_allowed');
  });

  // Rate limit: 2 per window, per IP, Retry-After, resets after the window.
  await withServer({
    env: {},
    logger: silentLogger,
    now: () => clock.t,
    suggestionsRateLimit: { max: 2, windowMs: 60000 }
  }, async (base) => {
    const body = { promptId: 'rar-01', text: 'valid answer', lang: 'en' };
    let r = await postSuggestion(base, body);
    assert.strictEqual(r.status, 202);
    r = await postSuggestion(base, body);
    assert.strictEqual(r.status, 202);
    r = await postSuggestion(base, body);
    assert.strictEqual(r.status, 429);
    assert.strictEqual((await r.json()).error, 'rate_limited');
    const retryAfter = Number(r.headers.get('retry-after'));
    assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1 && retryAfter <= 60, 'Retry-After seconds: ' + retryAfter);
    assert.strictEqual(r.headers.get('cache-control'), 'no-store');

    // Another IP has its own bucket (X-Forwarded-For).
    r = await postSuggestion(base, body, { 'X-Forwarded-For': '203.0.113.9' });
    assert.strictEqual(r.status, 202, 'separate bucket per IP');
    // Window reset after 60 s.
    clock.t += 60001;
    r = await postSuggestion(base, body);
    assert.strictEqual(r.status, 202, 'bucket resets after window');
  });
  console.log('ok /api/suggestions: validation, 8 KB limit, not-configured 202, per-IP rate limit + Retry-After');
}

async function checkSuggestionsConfigured() {
  const supa = await startMock(async (req) => {
    if (req.method === 'GET' && req.url === '/auth/v1/user') {
      if (req.headers.apikey !== 'anon-key-test') return { status: 401, body: { msg: 'bad apikey' } };
      if (req.headers.authorization === 'Bearer good-user-token') {
        return { status: 200, body: { id: 'user-uuid-1', email: 'ada@example.com', aud: 'authenticated' } };
      }
      if (req.headers.authorization === 'Bearer auth-500') {
        return { status: 500, body: { msg: 'auth down' } };
      }
      return { status: 401, body: { msg: 'invalid JWT' } };
    }
    if (req.method === 'POST' && req.url === '/rest/v1/question_suggestions') {
      if (req.headers.apikey !== 'anon-key-test') return { status: 401, body: { message: 'bad apikey' } };
      if (req.body && req.body.suggestion === 'trigger-500') return { status: 500, body: { message: 'db down' } };
      if (req.body && req.body.suggestion === 'no-content-204') return { status: 204, body: '' };
      if (req.headers.prefer !== 'return=minimal') return { status: 400, body: { message: 'missing Prefer' } };
      return { status: 201, body: '' };
    }
    return null;
  });
  const config = { supabaseUrl: supa.url, supabaseAnonKey: 'anon-key-test' };
  const restCalls = () => supa.requests.filter((r) => r.url === '/rest/v1/question_suggestions');
  const userCalls = () => supa.requests.filter((r) => r.url === '/auth/v1/user');
  try {
    await withServer({ config, logger: silentLogger, suggestionsRateLimit: false }, async (base) => {
      // Anonymous suggestion → insert with anon key as bearer, user_id null, trimmed text.
      let r = await postSuggestion(base, { promptId: 'rar-02', text: '  Quetzal  ', lang: 'en', date: '2026-12-30' });
      assert.strictEqual(r.status, 201);
      assert.deepStrictEqual(await r.json(), { ok: true, stored: true });
      assert.strictEqual(userCalls().length, 0, 'no auth check for anonymous request');
      let inserts = restCalls();
      assert.strictEqual(inserts.length, 1);
      let req = inserts[0];
      assert.strictEqual(req.headers.apikey, 'anon-key-test');
      assert.strictEqual(req.headers.authorization, 'Bearer anon-key-test');
      assert.strictEqual(req.headers.prefer, 'return=minimal');
      assert.ok(req.headers['content-type'].startsWith('application/json'));
      assert.deepStrictEqual(req.body, { prompt_id: 'rar-02', suggestion: 'Quetzal', lang: 'en', user_id: null });
      assert.strictEqual(req.raw.includes('"date"'), false, 'date is not sent to the table (not a column)');

      // 204 from PostgREST still maps to 201 stored.
      r = await postSuggestion(base, { promptId: 'rar-02', text: 'no-content-204', lang: 'es' });
      assert.strictEqual(r.status, 201);
      assert.deepStrictEqual(await r.json(), { ok: true, stored: true });

      // Signed-in suggestion → token verified via /auth/v1/user, insert carries user JWT + user_id.
      const before = supa.requests.length;
      r = await postSuggestion(base, { promptId: 'rar-03', text: 'Okapi', lang: 'en' }, { Authorization: 'Bearer good-user-token' });
      assert.strictEqual(r.status, 201);
      assert.deepStrictEqual(await r.json(), { ok: true, stored: true });
      const newReqs = supa.requests.slice(before);
      assert.strictEqual(newReqs.length, 2, 'auth check then insert');
      assert.strictEqual(newReqs[0].method + ' ' + newReqs[0].url, 'GET /auth/v1/user');
      assert.strictEqual(newReqs[0].headers.apikey, 'anon-key-test');
      assert.strictEqual(newReqs[0].headers.authorization, 'Bearer good-user-token');
      assert.strictEqual(newReqs[1].method + ' ' + newReqs[1].url, 'POST /rest/v1/question_suggestions');
      assert.strictEqual(newReqs[1].headers.apikey, 'anon-key-test');
      assert.strictEqual(newReqs[1].headers.authorization, 'Bearer good-user-token', 'RLS sees the user JWT');
      assert.deepStrictEqual(newReqs[1].body, { prompt_id: 'rar-03', suggestion: 'Okapi', lang: 'en', user_id: 'user-uuid-1' });

      // Invalid token → 401 invalid_token and NO insert.
      let countBefore = restCalls().length;
      r = await postSuggestion(base, { promptId: 'rar-03', text: 'Okapi', lang: 'en' }, { Authorization: 'Bearer bad-user-token' });
      assert.strictEqual(r.status, 401);
      assert.deepStrictEqual(await r.json(), { error: 'invalid_token' });
      assert.strictEqual(restCalls().length, countBefore, 'no insert with invalid token');

      // Malformed Authorization header → 401 without upstream call.
      countBefore = userCalls().length;
      r = await postSuggestion(base, { promptId: 'rar-03', text: 'Okapi', lang: 'en' }, { Authorization: 'Token abc' });
      assert.strictEqual(r.status, 401);
      assert.strictEqual((await r.json()).error, 'invalid_token');
      assert.strictEqual(userCalls().length, countBefore);

      // Auth upstream 5xx → 502 upstream_error.
      r = await postSuggestion(base, { promptId: 'rar-03', text: 'Okapi', lang: 'en' }, { Authorization: 'Bearer auth-500' });
      assert.strictEqual(r.status, 502);
      assert.deepStrictEqual(await r.json(), { error: 'upstream_error' });

      // REST insert failure → 502 upstream_error.
      r = await postSuggestion(base, { promptId: 'rar-03', text: 'trigger-500', lang: 'en' });
      assert.strictEqual(r.status, 502);
      assert.deepStrictEqual(await r.json(), { error: 'upstream_error' });

      // Invalid payload never reaches Supabase.
      const total = supa.requests.length;
      r = await postSuggestion(base, { promptId: 'bad id!', text: 'x', lang: 'en' });
      assert.strictEqual(r.status, 400);
      assert.strictEqual(supa.requests.length, total);
    });

    // Network failures + timeout → 502 upstream_error.
    await withServer({
      config,
      logger: silentLogger,
      suggestionsRateLimit: false,
      upstreamTimeoutMs: 60,
      fetchImpl: () => new Promise(() => {}) // never resolves → AbortController timer fires
    }, async (base) => {
      const started = Date.now();
      const body = { promptId: 'rar-01', text: 'Valid guess', lang: 'en' };
      let r = await postSuggestion(base, body);
      assert.strictEqual(r.status, 502);
      assert.deepStrictEqual(await r.json(), { error: 'upstream_error' });
      assert.ok(Date.now() - started < 2000, 'timeout enforced');
      r = await postSuggestion(base, body, { Authorization: 'Bearer some-token' });
      assert.strictEqual(r.status, 502, 'auth verification failure is an upstream error');
    });
    await withServer({
      config: { supabaseUrl: 'http://127.0.0.1:1', supabaseAnonKey: 'anon-key-test' },
      logger: silentLogger,
      suggestionsRateLimit: false
    }, async (base) => {
      const r = await postSuggestion(base, { promptId: 'rar-01', text: 'Valid guess', lang: 'en' });
      assert.strictEqual(r.status, 502);
      assert.deepStrictEqual(await r.json(), { error: 'upstream_error' });
    });
  } finally {
    await supa.close();
  }
  console.log('ok /api/suggestions configured: anon insert, user token verification + RLS bearer, invalid token 401, upstream 502/timeout');
}

async function main() {
  checkSchemaFiles();
  await checkProvisionDryRun();
  await checkProvisionCreateFlow();
  await checkProvisionLimitError();
  await checkProvisionReuseAndShapes();
  await checkProvisionOrgDiscoveryAndTimeout();
  await checkConfigEndpoint();
  await checkSuggestionsValidationAndLimits();
  await checkSuggestionsConfigured();
  console.log('SUPABASE-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
