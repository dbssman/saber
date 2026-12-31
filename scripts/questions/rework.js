#!/usr/bin/env node
/* Saber — question bank audit, rework and resize tooling (zero dependencies).
   Audit:   --check (default) prints counts, category spread, correct-index balance,
            long items and target gaps; --strict turns policy breaches into exit 1.
   Apply:   --apply deterministically balances published mc correct-option positions
            (rotating options, preserving content), retires items via --retire id=reason,
            rewrites bank JSON, appends content/rework-log.json and rebuilds public/.
            Long copy is reported, never silently trimmed.
   Resize:  --resize reports target vs current gaps; --target mc=14,magnitude=12,rarity=7
            configures targets (defaults = current published counts).
   CLI: node scripts/questions/rework.js [--check|--apply] [--strict] [--resize]
        [--target mc=14,magnitude=12,rarity=7] [--retire id=reason]...
        [--date YYYY-MM-DD] [--seed 2026] [--bank dir] [--public dir] [--log file] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');

const KINDS = lib.KINDS;
const LIMITS = validator.LIMITS;
const MAX_CORRECT_INDEX_SHARE = validator.MAX_CORRECT_INDEX_SHARE;
const MAX_CATEGORY_SHARE = 0.40;
const DEFAULT_BALANCE_SEED = '2026';

function isDateString(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function publishedByKind(banks, kind) {
  const bank = banks[kind];
  if (!bank || !Array.isArray(bank.items)) return [];
  return bank.items.filter((it) => it && it.status === 'published');
}

/** Parse `--target mc=14,magnitude=12,rarity=7`; missing kinds default to current published counts. */
function parseTargets(rawList, banks) {
  const errors = [];
  const targets = {};
  for (const kind of KINDS) targets[kind] = publishedByKind(banks, kind).length;
  const specs = [];
  (rawList || []).forEach((raw) => {
    String(raw).split(',').forEach((part) => {
      const s = part.trim();
      if (s) specs.push(s);
    });
  });
  const seen = new Set();
  for (const spec of specs) {
    const eq = spec.indexOf('=');
    if (eq === -1) {
      errors.push('invalid --target entry "' + spec + '" (expected kind=count)');
      continue;
    }
    const kind = spec.slice(0, eq).trim();
    const valRaw = spec.slice(eq + 1).trim();
    if (!KINDS.includes(kind)) {
      errors.push('unknown --target kind "' + kind + '" (expected ' + KINDS.join(', ') + ')');
      continue;
    }
    if (!/^\d+$/.test(valRaw)) {
      errors.push('invalid --target count for ' + kind + ': "' + valRaw + '"');
      continue;
    }
    if (seen.has(kind)) {
      errors.push('duplicate --target for ' + kind);
      continue;
    }
    seen.add(kind);
    targets[kind] = Number(valRaw);
  }
  return { targets, errors };
}

function parseRetireSpecs(rawList) {
  const errors = [];
  const out = [];
  (rawList || []).forEach((raw) => {
    const s = String(raw);
    const eq = s.indexOf('=');
    if (eq === -1) {
      errors.push('invalid --retire "' + s + '" (expected id=reason)');
      return;
    }
    const id = s.slice(0, eq).trim();
    const reason = s.slice(eq + 1).trim();
    if (!id) errors.push('invalid --retire "' + s + '" (missing id)');
    if (!reason) errors.push('invalid --retire "' + s + '" (missing reason)');
    if (id && reason) out.push({ id, reason });
  });
  return { specs: out, errors };
}

function findLongItems(banks) {
  const issues = [];
  function checkText(kind, id, field, val, max) {
    if (!val || typeof val !== 'object') return;
    for (const lang of ['en', 'es']) {
      const s = val[lang];
      if (typeof s === 'string' && s.length > max) {
        issues.push({ kind, id, field: field + '.' + lang, length: s.length, limit: max });
      }
    }
  }
  for (const kind of KINDS) {
    publishedByKind(banks, kind).forEach((item) => {
      if (kind === 'mc' || kind === 'multi') {
        checkText(kind, item.id, 'question', item.question, LIMITS.question);
        checkText(kind, item.id, 'explain', item.explain, LIMITS.explain);
        (item.options || []).forEach((o, i) => checkText(kind, item.id, 'option[' + i + ']', o, LIMITS.option));
      } else if (kind === 'magnitude' || kind === 'numeric' || kind === 'sizing') {
        checkText(kind, item.id, 'question', item.question, LIMITS.question);
        checkText(kind, item.id, 'explain', item.explain, LIMITS.explain);
      } else if (kind === 'rarity') {
        checkText(kind, item.id, 'prompt', item.prompt, LIMITS.question);
        (item.answers || []).forEach((a, i) => {
          checkText(kind, item.id, 'answer[' + i + ']', a, LIMITS.option);
          ['aliases', 'synonyms'].forEach((key) => {
            (Array.isArray(a && a[key]) ? a[key] : []).forEach((nm, ai) => {
              if (typeof nm === 'string' && nm.length > LIMITS.option) {
                issues.push({ kind, id: item.id, field: 'answer[' + i + '].' + key + '[' + ai + ']', length: nm.length, limit: LIMITS.option });
              }
            });
          });
        });
      }
    });
  }
  return issues;
}

/** Audit published banks against targets and editorial policies. Returns structured report + breaches. */
function auditBanks(banks, options) {
  const opts = options || {};
  const { targets, errors: targetErrors } = parseTargets(opts.target, banks);
  const report = {
    targets,
    counts: {},
    categorySpread: {},
    mcCorrect: { counts: [0, 0, 0, 0], total: 0, share: [0, 0, 0, 0] },
    longItems: findLongItems(banks),
    resize: {}
  };
  const breaches = [];
  if (targetErrors.length) targetErrors.forEach((e) => breaches.push(e));

  for (const kind of KINDS) {
    const pub = publishedByKind(banks, kind);
    const all = banks[kind] && Array.isArray(banks[kind].items) ? banks[kind].items : [];
    const cats = {};
    pub.forEach((it) => {
      if (it.category) cats[it.category] = (cats[it.category] || 0) + 1;
    });
    const total = pub.length;
    const catRows = Object.keys(cats).sort((a, b) => cats[b] - cats[a] || a.localeCompare(b))
      .map((name) => ({ category: name, count: cats[name], share: total ? cats[name] / total : 0 }));
    const top = catRows[0] || null;
    report.counts[kind] = {
      published: total,
      retired: all.filter((it) => it && it.status === 'retired').length,
      draft: all.filter((it) => it && it.status === 'draft').length,
      total: all.length,
      target: targets[kind],
      gap: Math.max(0, targets[kind] - total),
      surplus: Math.max(0, total - targets[kind])
    };
    report.categorySpread[kind] = catRows;
    report.resize[kind] = {
      current: total,
      target: targets[kind],
      gap: Math.max(0, targets[kind] - total),
      surplus: Math.max(0, total - targets[kind])
    };
    if (total < targets[kind]) {
      breaches.push(kind + ': ' + total + ' published items, target is ' + targets[kind] + ' (need ' + (targets[kind] - total) + ' more)');
    }
    if (top && top.share > MAX_CATEGORY_SHARE) {
      breaches.push(kind + ': category "' + top.category + '" is ' + Math.round(top.share * 100) + '% of published items (limit ' + Math.round(MAX_CATEGORY_SHARE * 100) + '%)');
    }
  }

  const mcPub = publishedByKind(banks, 'mc');
  mcPub.forEach((it) => {
    if (Number.isInteger(it.correct) && it.correct >= 0 && it.correct < 4) {
      report.mcCorrect.counts[it.correct] += 1;
      report.mcCorrect.total += 1;
    }
  });
  if (report.mcCorrect.total > 0) {
    report.mcCorrect.share = report.mcCorrect.counts.map((n) => n / report.mcCorrect.total);
    for (let i = 0; i < 4; i++) {
      if (report.mcCorrect.share[i] > MAX_CORRECT_INDEX_SHARE) {
        breaches.push('mc: correct-answer index ' + i + ' is used by ' + report.mcCorrect.counts[i] + '/' +
          report.mcCorrect.total + ' items (' + Math.round(report.mcCorrect.share[i] * 100) + '%, limit ' +
          Math.round(MAX_CORRECT_INDEX_SHARE * 100) + '%)');
      }
    }
  }
  report.longItems.forEach((li) => {
    breaches.push(li.kind + ' ' + li.id + ' ' + li.field + ': ' + li.length + ' chars (limit ' + li.limit + ')');
  });

  report.breaches = breaches;
  return report;
}

/**
 * Deterministically assign balanced correct-option slots to published mc items and rotate
 * their options to match. Returns `{ moved, before, after }`; mutates the banks in place.
 */
function balanceMc(banks, seed) {
  const seedValue = seed === undefined ? DEFAULT_BALANCE_SEED : String(seed);
  const pub = publishedByKind(banks, 'mc');
  const before = [0, 0, 0, 0];
  pub.forEach((it) => { if (Number.isInteger(it.correct) && it.correct >= 0 && it.correct < 4) before[it.correct] += 1; });
  const n = pub.length;
  if (!n) return { moved: [], before, after: before.slice() };

  const ids = pub.map((it) => it.id).sort();
  const rng = lib.seededRng('saber:rework:balance:' + seedValue);
  const order = lib.shuffle(ids, rng);
  const byId = new Map(pub.map((it) => [it.id, it]));
  const base = Math.floor(n / 4);
  const rem = n % 4;
  const quotas = [0, 1, 2, 3].map((i) => base + (i < rem ? 1 : 0));
  // Round-robin slots: balanced, deterministic, independent of current option positions.
  const slots = [];
  for (let round = 0; slots.length < n; round++) {
    for (let idx = 0; idx < 4 && slots.length < n; idx++) {
      if (round < quotas[idx]) slots.push(idx);
    }
  }
  const moved = [];
  order.forEach((id, pos) => {
    const item = byId.get(id);
    if (!item || !Array.isArray(item.options) || item.options.length !== 4) return;
    if (!Number.isInteger(item.correct) || item.correct < 0 || item.correct >= 4) return;
    const target = slots[pos];
    if (item.correct === target) return;
    const shift = ((item.correct - target) % 4 + 4) % 4;
    item.options = item.options.slice(shift).concat(item.options.slice(0, shift));
    item.correct = target;
    moved.push(id);
  });
  const after = [0, 0, 0, 0];
  pub.forEach((it) => { if (Number.isInteger(it.correct) && it.correct >= 0 && it.correct < 4) after[it.correct] += 1; });
  return { moved: moved.sort(), before, after };
}

function formatAudit(report, banks) {
  const lines = [];
  lines.push('Question bank rework audit');
  lines.push('  counts vs target (published):');
  for (const kind of KINDS) {
    const c = report.counts[kind];
    const status = c.published >= c.target
      ? 'meets target' + (c.surplus ? ' (+' + c.surplus + ')' : '')
      : 'SHORT by ' + c.gap;
    lines.push('    ' + kind + ': ' + c.published + ' / ' + c.target + ' — ' + status +
      ' · retired ' + c.retired + ' · total ' + c.total);
  }
  lines.push('  category spread (published):');
  for (const kind of KINDS) {
    const rows = report.categorySpread[kind];
    if (!rows.length) {
      lines.push('    ' + kind + ': (none)');
      continue;
    }
    lines.push('    ' + kind + ': ' + rows.map((r) => r.category + ' ' + r.count + ' (' + Math.round(r.share * 100) + '%)').join(', '));
  }
  const mc = report.mcCorrect;
  lines.push('  correct-index balance (published mc): ' + mc.counts.map((n, i) =>
    i + ':' + n + ' (' + (mc.total ? Math.round(mc.share[i] * 100) : 0) + '%)').join(' · ') +
    (mc.total ? ' — max ' + Math.round(Math.max.apply(null, mc.share) * 100) + '% (limit ' + Math.round(MAX_CORRECT_INDEX_SHARE * 100) + '%)' : ''));
  if (report.longItems.length) {
    lines.push('  long items (' + report.longItems.length + ', reported only — copy is never trimmed):');
    report.longItems.forEach((li) => {
      lines.push('    - ' + li.kind + ' ' + li.id + ' ' + li.field + ': ' + li.length + ' chars (limit ' + li.limit + ')');
    });
  } else {
    lines.push('  long items: none');
  }
  lines.push('  policy breaches: ' + (report.breaches.length ? report.breaches.length : 'none'));
  report.breaches.forEach((b) => lines.push('    ! ' + b));
  return lines.join('\n');
}

function formatResize(report) {
  const lines = [];
  lines.push('Resize plan (--resize reports gaps only; author seeds/drafts to add items, retire to shrink):');
  for (const kind of KINDS) {
    const r = report.resize[kind];
    let note;
    if (r.gap > 0) note = 'add ' + r.gap + ' to reach target ' + r.target;
    else if (r.surplus > 0) note = r.surplus + ' above target ' + r.target + ' (optional: raise target or retire)';
    else note = 'at target ' + r.target;
    lines.push('  ' + kind + ': ' + r.current + ' published → target ' + r.target + ' · ' + note);
  }
  return lines.join('\n');
}

/**
 * Rework entry point.
 * options: { apply, check, strict, resize, target: [..], retire: [..], date, seed,
 *            bankDir, publicDir, logFile, rebuild }
 * Returns { ok, mode, errors, warnings, report, actions, validation }.
 */
function rework(options) {
  const opts = options || {};
  const bankDir = path.resolve(opts.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(opts.publicDir || lib.DEFAULT_PATHS.public);
  const logFile = path.resolve(opts.logFile || lib.DEFAULT_PATHS.reworkLog);
  const strict = !!opts.strict;
  const apply = !!opts.apply;
  const resize = !!opts.resize;
  const errors = [];
  const warnings = [];
  const actions = [];

  if (opts.check && apply) errors.push('--check and --apply cannot be combined');
  const retireParsed = parseRetireSpecs(opts.retire || []);
  retireParsed.errors.forEach((e) => errors.push(e));
  if ((opts.retire || []).length && !apply) errors.push('--retire requires --apply');
  const date = opts.date || today();
  if (apply && !isDateString(date)) errors.push('--date must be YYYY-MM-DD');
  const seedValue = opts.seed === undefined ? DEFAULT_BALANCE_SEED : String(opts.seed);
  if (errors.length) return { ok: false, mode: apply ? 'apply' : 'check', errors, warnings, report: null, actions };

  const { banks, errors: readErrors } = lib.readBanks(bankDir);
  if (readErrors.length) return { ok: false, mode: apply ? 'apply' : 'check', errors: readErrors, warnings, report: null, actions };

  const preValidation = validator.validateBanks(banks);
  if (!preValidation.ok) {
    return { ok: false, mode: apply ? 'apply' : 'check', errors: preValidation.errors, warnings: preValidation.warnings, report: null, actions };
  }
  const targetCheck = parseTargets(opts.target || [], banks);
  if (targetCheck.errors.length) {
    return { ok: false, mode: apply ? 'apply' : 'check', errors: targetCheck.errors, warnings: preValidation.warnings, report: null, actions };
  }

  if (!apply) {
    const report = auditBanks(banks, { target: opts.target || [] });
    const ok = !strict || report.breaches.length === 0;
    return { ok, mode: 'check', errors: [], warnings: preValidation.warnings, report, actions, strict, resize };
  }

  // ---- apply mode: retire first, then rebalance published mc items ----
  const next = lib.clone(banks);
  const logEntries = [];

  for (const spec of retireParsed.specs) {
    let found = null;
    for (const kind of KINDS) {
      const items = next[kind].items;
      const idx = items.findIndex((it) => it && it.id === spec.id);
      if (idx !== -1) { found = { kind, items, idx, item: items[idx] }; break; }
    }
    if (!found) {
      errors.push('--retire: id not found: ' + spec.id);
      continue;
    }
    if (found.item.status === 'retired') {
      errors.push('--retire: ' + spec.id + ' is already retired');
      continue;
    }
    found.item.status = 'retired';
    found.item.retiredAt = date;
    found.item.retiredReason = spec.reason;
    actions.push({ action: 'retire', kind: found.kind, id: spec.id, reason: spec.reason, date });
    logEntries.push({ action: 'retire', date, kind: found.kind, id: spec.id, reason: spec.reason });
  }
  if (errors.length) {
    return { ok: false, mode: 'apply', errors, warnings: preValidation.warnings, report: null, actions: [] };
  }

  const balance = balanceMc(next, seedValue);
  if (balance.moved.length) {
    actions.push({ action: 'rebalance-mc', date, seed: seedValue, before: balance.before, after: balance.after, moved: balance.moved });
    logEntries.push({ action: 'rebalance-mc', date, seed: seedValue, before: balance.before, after: balance.after, moved: balance.moved });
  }

  if (logEntries.length) {
    const postValidation = validator.validateBanks(next);
    if (!postValidation.ok) {
      return { ok: false, mode: 'apply', errors: postValidation.errors, warnings: postValidation.warnings, report: null, actions: [] };
    }

    // Persist only bank files that changed.
    for (const kind of KINDS) {
      if (JSON.stringify(next[kind]) !== JSON.stringify(banks[kind])) {
        lib.writeJson(lib.bankFile(bankDir, kind), next[kind]);
      }
    }

    // Append to the rework log (deterministic shape, no absolute paths).
    let log = { version: 1, entries: [] };
    if (fs.existsSync(logFile)) {
      try {
        const parsed = lib.readJson(logFile);
        if (parsed && Array.isArray(parsed.entries)) log = { version: 1, entries: parsed.entries };
      } catch (err) {
        return { ok: false, mode: 'apply', errors: ['invalid rework log ' + logFile + ': ' + err.message], warnings: postValidation.warnings, report: null, actions: [] };
      }
    }
    log.entries.push.apply(log.entries, logEntries);
    lib.writeJson(logFile, log);

    if (opts.rebuild !== false) {
      const buildRes = require('./build').build({ bankDir, publicDir });
      if (!buildRes.ok) {
        return { ok: false, mode: 'apply', errors: buildRes.errors, warnings: buildRes.warnings, report: null, actions };
      }
    }
    Object.keys(next).forEach((kind) => { banks[kind] = next[kind]; });
  }

  const report = auditBanks(banks, { target: opts.target || [] });
  const ok = !strict || report.breaches.length === 0;
  return {
    ok,
    mode: 'apply',
    errors: [],
    warnings: preValidation.warnings,
    report,
    actions,
    strict,
    resize,
    changed: actions.length > 0
  };
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write([
      'Usage: node scripts/questions/rework.js [options]',
      '  --check                     audit only (default); exit 1 under --strict on policy breach',
      '  --apply                     balance mc correct-option positions + apply --retire ops + rebuild',
      '  --strict                    treat policy breaches as failures (exit 1)',
      '  --resize                    report target vs current gaps (report only)',
      '  --target mc=14,magnitude=12,rarity=7',
      '  --retire <id>=<reason>      retire an item (repeatable, requires --apply)',
      '  --date YYYY-MM-DD           date recorded in retire metadata / rework log',
      '  --seed <n>                  seed for deterministic mc option balancing (default 2026)',
      '  --bank <dir> --public <dir> --log <file>',
      ''
    ].join('\n'));
    return 0;
  }
  const res = rework({
    check: args.has('check'),
    apply: args.has('apply'),
    strict: args.has('strict'),
    resize: args.has('resize'),
    target: args.all('target'),
    retire: args.all('retire'),
    date: args.get('date'),
    seed: args.get('seed'),
    bankDir: args.get('bank', lib.DEFAULT_PATHS.bank),
    publicDir: args.get('public', lib.DEFAULT_PATHS.public),
    logFile: args.get('log', lib.DEFAULT_PATHS.reworkLog),
    rebuild: !args.has('no-build')
  });

  if (res.errors && res.errors.length) {
    process.stderr.write('rework failed:\n');
    res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    return 1;
  }
  if (res.report) {
    process.stdout.write(formatAudit(res.report, null) + '\n');
    if (res.resize) process.stdout.write(formatResize(res.report) + '\n');
  }
  if (res.mode === 'apply') {
    if (!res.actions.length) {
      process.stdout.write('apply: no changes (bank already balanced; no retire ops)\n');
    } else {
      res.actions.forEach((a) => {
        if (a.action === 'retire') process.stdout.write('apply: retired ' + a.kind + ' ' + a.id + ' — ' + a.reason + '\n');
        if (a.action === 'rebalance-mc') {
          process.stdout.write('apply: rebalanced mc option positions [' + a.before.join(',') + '] → [' +
            a.after.join(',') + '] (' + a.moved.length + ' rotated: ' + a.moved.join(', ') + ')\n');
        }
      });
    }
  }
  if (!res.ok) {
    if (res.strict && res.report && res.report.breaches.length) {
      process.stderr.write('strict policy breach: ' + res.report.breaches.length + ' issue(s)\n');
    }
    return 1;
  }
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  MAX_CORRECT_INDEX_SHARE,
  MAX_CATEGORY_SHARE,
  DEFAULT_BALANCE_SEED,
  parseTargets,
  parseRetireSpecs,
  findLongItems,
  auditBanks,
  balanceMc,
  formatAudit,
  formatResize,
  rework,
  main
};
