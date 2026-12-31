#!/usr/bin/env node
/* Saber — sourced question pipeline orchestrator.
   Pipeline: registered snapshots → per-dataset fact extraction → automated
   cross-checking → multi-kind/multi-category bilingual generation → balanced
   selection → strict validation → bank + fact ledger + human review queue.

   CLI: node scripts/questions/pipeline/run.js [--only a,b] [--refresh] [--dry-run]
        [--bank content/bank] [--public public] [--date YYYY-MM-DD] [--verbose] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('../lib');
const validator = require('../validate');
const builder = require('../build');
const core = require('./core');
const fetch = require('./fetch');

const ADAPTERS = {
  countries: require('./adapters/countries'),
  elements: require('./adapters/elements'),
  space: require('./adapters/space'),
  species: require('./adapters/species'),
  heritage: require('./adapters/heritage'),
  film: require('./adapters/film'),
  sport: require('./adapters/sport'),
  music: require('./adapters/music'),
  history: require('./adapters/history'),
  spain: require('./adapters/spain'),
  time: require('./adapters/time'),
  everyday: require('./adapters/everyday')
};
const ADAPTER_ORDER = ['countries', 'elements', 'space', 'species', 'heritage', 'film', 'sport', 'music', 'history', 'spain', 'time', 'everyday'];
const MAX_CATEGORY_SHARE = 0.34; // policy limit is 0.40; keep a safety margin

function today() { return new Date().toISOString().slice(0, 10); }
function promptOf(kind, item) { return kind === 'rarity' ? item.prompt : item.question; }
function promptTokens(kind, item) {
  const p = promptOf(kind, item);
  if (!p || typeof p !== 'object') return [[], []];
  return [lib.contentTokens(p.en || ''), lib.contentTokens(p.es || '')];
}
function isNearDup(a, b) {
  return lib.jaccard(a[0], b[0]) >= validator.NEAR_DUP_THRESHOLD || lib.jaccard(a[1], b[1]) >= validator.NEAR_DUP_THRESHOLD;
}
function normalizePrompt(p) {
  if (!p || typeof p !== 'object') return ['', ''];
  return [lib.normalizeText(p.en || ''), lib.normalizeText(p.es || '')];
}
function stableRank(seed) {
  return (x) => lib.hash8(seed + ':' + x.id + ':' + (x.factKey || ''));
}

function hashRankKey(seed, cat) { return lib.hash8(seed + ':cat:' + cat); }

async function runPipeline(options) {
  const o = options || {};
  const date = o.date || today();
  const bankDir = path.resolve(o.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(o.publicDir || lib.DEFAULT_PATHS.public);
  const factsDir = path.resolve(o.factsDir || path.join(lib.ROOT, 'content', 'facts'));
  const queueDir = path.resolve(o.queueDir || path.join(lib.ROOT, 'content', 'review-queue'));
  const snapshotDir = path.resolve(o.snapshotDir || fetch.SNAPSHOT_DIR);
  const only = o.only && o.only.length ? o.only : ADAPTER_ORDER;
  for (const name of only) {
    if (!ADAPTERS[name]) throw new Error('unknown adapter "' + name + '" (available: ' + ADAPTER_ORDER.join(', ') + ')');
  }

  // Existing bank.
  const { banks, errors: bankErrors } = lib.readBanks(bankDir);
  if (bankErrors.length) throw new Error(bankErrors.join('; '));
  const existingPublished = {};
  const existingCounts = {};
  const existingFactKeys = new Set();
  const existingIds = new Set();
  const existingSourceCounts = new Map();
  const existingPromptTokens = {};
  const existingCrossPrompts = new Set();
  const existingNumericSigs = new Set();
  function numericSig(item) {
    if (typeof item.answer !== 'number' || !item.unit) return null;
    return [item.category, item.answer, lib.normalizeText(item.unit.en || '')].join('|');
  }
  for (const kind of lib.KINDS) {
    existingPublished[kind] = [];
    existingCounts[kind] = {};
    existingPromptTokens[kind] = [];
    for (const item of (banks[kind].items || [])) {
      if (item && item.id) existingIds.add(item.id);
      if (item && item.factKey) existingFactKeys.add(String(item.factKey).trim());
      if (!item || item.status !== 'published') continue;
      existingPublished[kind].push(item);
      if (item.category) existingCounts[kind][item.category] = (existingCounts[kind][item.category] || 0) + 1;
      if (item.source) existingSourceCounts.set(item.source, (existingSourceCounts.get(item.source) || 0) + 1);
      existingPromptTokens[kind].push({ id: item.id, tokens: promptTokens(kind, item) });
      const np = normalizePrompt(promptOf(kind, item));
      if (np[0]) existingCrossPrompts.add('en:' + np[0]);
      if (np[1]) existingCrossPrompts.add('es:' + np[1]);
      if (kind === 'numeric' || kind === 'magnitude') {
        const sig = numericSig(item);
        if (sig) existingNumericSigs.add(sig);
      }
    }
  }

  const ctx = {
    snapshotDir, refresh: !!o.refresh, date,
    fetchImpl: o.fetchImpl, curatedFile: o.curatedFile
  };
  const buildCtx = Object.assign({}, ctx, { only });

  const datasetResults = {};
  const allFacts = [];
  const allCandidates = [];
  const allUncertain = [];
  for (const name of only) {
    const adapter = ADAPTERS[name];
    const started = Date.now();
    const res = await adapter.build(buildCtx);
    datasetResults[name] = {
      facts: res.facts.length,
      candidates: res.candidates.length,
      uncertain: res.uncertain.length,
      ms: Date.now() - started
    };
    allFacts.push.apply(allFacts, res.facts);
    allCandidates.push.apply(allCandidates, res.candidates.map((c) => Object.assign({}, c, { _dataset: name })));
    allUncertain.push.apply(allUncertain, res.uncertain);
  }

  // Candidate validation + dedupe (pre-selection).
  const newFactKeys = new Set();
  const newIds = new Set();
  const newNumericSigs = new Set();
  const validByKind = {};
  for (const kind of lib.KINDS) validByKind[kind] = [];
  const dropped = { invalid: 0, nearDup: 0, duplicate: 0, reasons: {} };
  function drop(reason) { dropped.reasons[reason] = (dropped.reasons[reason] || 0) + 1; }
  for (const item of allCandidates) {
    const itemKind = kindFromId(item.id);
    if (!itemKind) { dropped.invalid += 1; drop('unknown-id-prefix'); continue; }
    const errs = [], warns = [];
    validator.validateItem(itemKind, item, errs, warns);
    validator.checkParity(itemKind, item, warns);
    if (errs.length || warns.length) {
      dropped.invalid += 1;
      const reason = (errs[0] || warns[0] || '').replace(/\s+/g, ' ').slice(0, 140);
      drop(reason);
      continue;
    }
    if (existingIds.has(item.id) || newIds.has(item.id)) { dropped.duplicate += 1; drop('duplicate-id'); continue; }
    const fk = String(item.factKey || '').trim();
    if (!fk || existingFactKeys.has(fk) || newFactKeys.has(fk)) { dropped.duplicate += 1; drop('duplicate-factKey'); continue; }
    if (itemKind === 'numeric' || itemKind === 'magnitude') {
      const sig = numericSig(item);
      if (sig && (existingNumericSigs.has(sig) || newNumericSigs.has(sig))) {
        dropped.duplicate += 1; drop('duplicate-numeric-fact-signature'); continue;
      }
    }
    const p = promptOf(itemKind, item);
    const np = normalizePrompt(p);
    const toks = promptTokens(itemKind, item);
    let near = false;
    for (const ex of existingPromptTokens[itemKind]) {
      if (isNearDup(toks, ex.tokens)) { near = true; break; }
    }
    if (!near) {
      for (const sel of validByKind[itemKind]) {
        if (isNearDup(toks, sel._tokens)) { near = true; break; }
      }
    }
    if (near) { dropped.nearDup += 1; drop('near-duplicate'); continue; }
    // Source URL reuse guard (exempt shared authoritative tables with explicit note).
    const srcCount = existingSourceCounts.get(item.source) || 0;
    if (!item.sharedSource && srcCount >= 2) { dropped.duplicate += 1; drop('source-url-reuse-cap'); continue; }
    newIds.add(item.id);
    newFactKeys.add(fk);
    if (itemKind === 'numeric' || itemKind === 'magnitude') {
      const sig = numericSig(item);
      if (sig) newNumericSigs.add(sig);
    }
    validByKind[itemKind].push(Object.assign({}, item, { _tokens: toks, _np: np }));
  }

  // Balanced selection per kind, capping any category at MAX_CATEGORY_SHARE.
  const selected = [];
  const selectedCounts = {};
  const selectedCrossPrompts = new Set(existingCrossPrompts);
  const globalSourceCounts = new Map(existingSourceCounts);
  for (const kind of lib.KINDS) {
    const pools = new Map();
    for (const item of validByKind[kind]) {
      if (!pools.has(item.category)) pools.set(item.category, []);
      pools.get(item.category).push(item);
    }
    const rankFn = stableRank('sourced-selection:' + kind);
    for (const [cat, arr] of pools.entries()) {
      arr.sort((a, b) => rankFn(a).localeCompare(rankFn(b)));
    }
    const counts = Object.assign({}, existingCounts[kind]);
    let total = Object.values(counts).reduce((a, b) => a + b, 0);
    const chosen = [];
    const chosenTokens = [];
    // Source counts and cross-kind prompts updated globally as we select.
    const localSourceCounts = globalSourceCounts;
    while (true) {
      const eligible = [];
      for (const [cat, pool] of pools.entries()) {
        if (!pool.length) continue;
        const nc = (counts[cat] || 0) + 1;
        if (nc <= Math.max(1, MAX_CATEGORY_SHARE * (total + 1))) eligible.push(cat);
      }
      if (!eligible.length) break;
      eligible.sort((a, b) => (counts[a] || 0) - (counts[b] || 0) || hashRankKey('cat-order:' + kind, a).localeCompare(hashRankKey('cat-order:' + kind, b)));
      let picked = null;
      for (const cat of eligible) {
        const pool = pools.get(cat);
        while (pool.length) {
          const cand = pool.shift();
          const srcCount = localSourceCounts.get(cand.source) || 0;
          if (!cand.sharedSource && srcCount >= 2) continue;
          const np = cand._np || ['', ''];
          if ((np[0] && selectedCrossPrompts.has('en:' + np[0])) || (np[1] && selectedCrossPrompts.has('es:' + np[1]))) continue;
          let near = false;
          for (const t of chosenTokens) { if (isNearDup(cand._tokens, t)) { near = true; break; } }
          if (near) continue;
          picked = { cat, cand };
          break;
        }
        if (picked) break;
      }
      if (!picked) break;
      const clean = Object.assign({}, picked.cand);
      delete clean._tokens;
      delete clean._dataset;
      delete clean._np;
      chosen.push(clean);
      chosenTokens.push(picked.cand._tokens);
      ["en", "es"].forEach((lang, idx) => {
        const n = picked.cand._np && picked.cand._np[idx];
        if (n) selectedCrossPrompts.add(lang + ':' + n);
      });
      counts[picked.cat] = (counts[picked.cat] || 0) + 1;
      total += 1;
      localSourceCounts.set(clean.source, (localSourceCounts.get(clean.source) || 0) + 1);
    }
    selectedCounts[kind] = chosen.length;
    selected.push.apply(selected, chosen);
  }

  // Merge into banks and strict-validate before writing anything.
  const merged = lib.clone(banks);
  for (const item of selected) {
    const kind = kindFromId(item.id);
    merged[kind].items.push(item);
  }
  const validation = validator.validateBanks(merged, { strict: true });
  const report = {
    version: 1,
    generatedAt: date,
    pipelineVersion: core.PIPELINE_VERSION,
    datasets: datasetResults,
    facts: allFacts.length,
    candidatesGenerated: allCandidates.length,
    candidatesValid: Object.values(validByKind).reduce((a, b) => a + b.length, 0),
    selected: selected.length,
    selectedByKind: selectedCounts,
    selectedByKindCategory: {},
    dropped,
    validation: { ok: validation.ok, errors: validation.errors.slice(0, 50), warnings: validation.warnings.length }
  };
  for (const kind of lib.KINDS) report.selectedByKindCategory[kind] = {};
  for (const item of selected) {
    const kind = kindFromId(item.id);
    report.selectedByKindCategory[kind][item.category] = (report.selectedByKindCategory[kind][item.category] || 0) + 1;
  }
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, report, selected, merged, facts: allFacts, uncertain: allUncertain, dropped };
  }

  if (!o.dryRun) {
    // Write bank files.
    for (const kind of lib.KINDS) {
      lib.writeJson(lib.bankFile(bankDir, kind), merged[kind]);
    }
    // Facts ledger.
    fs.mkdirSync(factsDir, { recursive: true });
    const byDatasetFacts = {};
    for (const f of allFacts) {
      const ds = f.dataset || 'unknown';
      (byDatasetFacts[ds] = byDatasetFacts[ds] || []).push(f);
    }
    lib.writeJson(path.join(factsDir, 'ledger.json'), {
      version: 1,
      generatedAt: date,
      pipelineVersion: core.PIPELINE_VERSION,
      totalFacts: allFacts.length,
      datasets: datasetResults,
      facts: allFacts
    });
    for (const ds of Object.keys(byDatasetFacts).sort()) {
      lib.writeJson(path.join(factsDir, ds + '.json'), {
        version: 1, dataset: ds, generatedAt: date, facts: byDatasetFacts[ds]
      });
    }
    lib.writeJson(path.join(factsDir, 'pipeline-report.json'), report);
    // Human-review queue: preserve prior decisions, add new uncertain entries as pending.
    fs.mkdirSync(queueDir, { recursive: true });
    const queueFile = path.join(queueDir, 'queue.json');
    let existingQueue = { version: 1, entries: [] };
    if (fs.existsSync(queueFile)) {
      try { existingQueue = JSON.parse(fs.readFileSync(queueFile, 'utf8')); } catch (err) { existingQueue = { version: 1, entries: [] }; }
    }
    const qById = new Map((existingQueue.entries || []).map((e) => [e.id, e]));
    for (const u of allUncertain) {
      if (!u || !u.id) continue;
      if (qById.has(u.id)) {
        const prev = qById.get(u.id);
        if (prev.status === 'pending') {
          prev.dataset = u.dataset || prev.dataset;
          prev.category = u.category || prev.category;
          prev.reason = u.reason || prev.reason;
          prev.detail = u.detail || prev.detail;
          prev.source = u.source || prev.source;
          prev.lastSeenAt = date;
        }
      } else {
        qById.set(u.id, {
          id: u.id, dataset: u.dataset || 'unknown', category: u.category || 'unknown',
          reason: u.reason || 'uncertain fact', detail: u.detail || '', source: u.source || '',
          status: 'pending', queuedAt: date, lastSeenAt: date
        });
      }
    }
    const entries = Array.from(qById.values()).sort((a, b) => String(a.dataset).localeCompare(String(b.dataset)) || String(a.id).localeCompare(String(b.id)));
    lib.writeJson(queueFile, { version: 1, generatedAt: date, entries });
    fs.writeFileSync(path.join(queueDir, 'REVIEW.md'), renderQueueMarkdown(entries, date));
    // Rebuild runtime bundles.
    const buildRes = builder.build({ bankDir, publicDir });
    if (!buildRes.ok) {
      return { ok: false, errors: buildRes.errors, report, selected, merged, facts: allFacts, uncertain: allUncertain, dropped };
    }
  }
  return { ok: true, errors: [], report, selected, merged, facts: allFacts, uncertain: allUncertain, dropped };
}

function renderQueueMarkdown(entries, date) {
  const pending = entries.filter((e) => e.status === 'pending');
  const decided = entries.filter((e) => e.status !== 'pending');
  const lines = [];
  lines.push('# Human review queue — uncertain sourced facts');
  lines.push('');
  lines.push('Generated: ' + date + '. Facts land here whenever automated cross-checking fails, conflicts or lacks independent corroboration.');
  lines.push('Nothing in this queue is published. Review each entry against the cited source, then use:');
  lines.push('');
  lines.push('```bash');
  lines.push('npm run questions:review-queue -- --list');
  lines.push('npm run questions:review-queue -- --approve <id> --reviewer "Name" --note "verified"');
  lines.push('npm run questions:review-queue -- --reject <id> --reviewer "Name" --note "reason"');
  lines.push('```');
  lines.push('');
  lines.push('## Pending (' + pending.length + ')');
  lines.push('');
  const byDataset = {};
  pending.forEach((e) => { (byDataset[e.dataset] = byDataset[e.dataset] || []).push(e); });
  for (const ds of Object.keys(byDataset).sort()) {
    lines.push('### ' + ds + ' (' + byDataset[ds].length + ')');
    lines.push('');
    for (const e of byDataset[ds].slice(0, 80)) {
      lines.push('- `' + e.id + '` — ' + e.reason + (e.detail ? ' · ' + e.detail : '') + (e.source ? ' · ' + e.source : ''));
    }
    if (byDataset[ds].length > 80) lines.push('- … and ' + (byDataset[ds].length - 80) + ' more (see queue.json)');
    lines.push('');
  }
  lines.push('## Decided (' + decided.length + ')');
  lines.push('');
  if (!decided.length) lines.push('_No decisions recorded yet._');
  decided.forEach((e) => {
    lines.push('- `' + e.id + '` — **' + e.status + '** by ' + (e.reviewedBy || '?') + ' on ' + (e.reviewedAt || '?') + (e.reviewNote ? ' — ' + e.reviewNote : ''));
  });
  lines.push('');
  return lines.join('\n');
}

function kindFromId(id) {
  const p = String(id).split('-')[0];
  return { mc: 'mc', mul: 'multi', num: 'numeric', mag: 'magnitude', siz: 'sizing', rar: 'rarity' }[p] || null;
}

function formatSummary(report) {
  const lines = [];
  lines.push('Sourced question pipeline — ' + report.generatedAt);
  lines.push('  datasets: ' + Object.entries(report.datasets).map(([k, v]) => k + ' ' + v.facts + ' facts/' + v.candidates + ' candidates/' + v.uncertain + ' uncertain').join(' · '));
  lines.push('  facts: ' + report.facts + ' · candidates: ' + report.candidatesGenerated + ' · valid: ' + report.candidatesValid + ' · selected & published: ' + report.selected);
  lines.push('  selected by kind: ' + Object.entries(report.selectedByKind).map(([k, v]) => k + ' ' + v).join(' · '));
  lines.push('  dropped: ' + Object.entries(report.dropped.reasons).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([r, n]) => n + '× ' + r).join(' · '));
  lines.push('  validation: ' + (report.validation.ok ? 'strict OK' : 'FAILED (' + report.validation.errors.length + ' errors)'));
  return lines.join('\n');
}

async function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/pipeline/run.js [--only countries,elements,...] [--refresh] [--dry-run] ' +
      '[--bank content/bank] [--public public] [--date YYYY-MM-DD] [--verbose]\n');
    return 0;
  }
  if (args.has('list-adapters')) {
    process.stdout.write(ADAPTER_ORDER.join('\n') + '\n');
    return 0;
  }
  const onlyRaw = args.get('only');
  const only = onlyRaw ? String(onlyRaw).split(',').map((s) => s.trim()).filter(Boolean) : [];
  const result = await runPipeline({
    only,
    refresh: args.has('refresh'),
    dryRun: args.has('dry-run'),
    bankDir: args.get('bank', lib.DEFAULT_PATHS.bank),
    publicDir: args.get('public', lib.DEFAULT_PATHS.public),
    factsDir: args.get('facts-dir'),
    queueDir: args.get('queue-dir'),
    snapshotDir: args.get('snapshots'),
    date: args.get('date', today()),
    curatedFile: args.get('curated')
  });
  process.stdout.write(formatSummary(result.report) + '\n');
  if (!result.ok) {
    process.stderr.write('Pipeline failed strict validation; nothing was written.\n');
    result.errors.slice(0, 30).forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    return 1;
  }
  if (args.has('verbose')) {
    process.stdout.write(JSON.stringify(result.report, null, 2) + '\n');
  }
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((err) => {
    process.stderr.write('pipeline error: ' + (err && err.stack ? err.stack : err) + '\n');
    process.exitCode = 1;
  });
}

module.exports = {
  ADAPTERS,
  ADAPTER_ORDER,
  MAX_CATEGORY_SHARE,
  runPipeline,
  formatSummary,
  renderQueueMarkdown,
  kindFromId,
  promptTokens,
  isNearDup
};
