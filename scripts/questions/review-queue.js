#!/usr/bin/env node
/* Saber — human review queue for uncertain sourced facts.
   Uncertain facts (failed/missing cross-checks) are written by the sourced
   pipeline to content/review-queue/queue.json and are NEVER published until a
   human records a decision here.

   CLI:
     node scripts/questions/review-queue.js --list [--json]
     node scripts/questions/review-queue.js --approve <id> --reviewer "Name" [--note "..."]
     node scripts/questions/review-queue.js --reject <id> --reviewer "Name" --note "reason"
     node scripts/questions/review-queue.js --reset <id> --reviewer "Name"
   Options: [--date YYYY-MM-DD] [--queue content/review-queue/queue.json] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const core = require('./pipeline/core');
const runner = require('./pipeline/run');

const DEFAULT_QUEUE = path.join(lib.ROOT, 'content', 'review-queue', 'queue.json');

function today() { return new Date().toISOString().slice(0, 10); }
function readQueue(file) {
  const target = path.resolve(file || DEFAULT_QUEUE);
  if (!fs.existsSync(target)) return { file: target, queue: { version: 1, generatedAt: today(), entries: [] } };
  return { file: target, queue: lib.readJson(target) };
}
function writeQueue(file, queue) {
  lib.writeJson(file, queue);
  const dir = path.dirname(file);
  fs.writeFileSync(path.join(dir, 'REVIEW.md'), runner.renderQueueMarkdown(queue.entries || [], queue.generatedAt || today()));
}
function normalizeText(v) { return typeof v === 'string' ? v.trim() : ''; }

/** Record a human decision on one queued fact. */
function decideQueue(opts) {
  const o = opts || {};
  const errors = [];
  const id = normalizeText(o.id);
  const reviewer = normalizeText(o.reviewer);
  const date = o.date || today();
  const status = o.status;
  const validStatuses = ['approved', 'rejected', 'pending'];
  if (!id) errors.push('--id is required');
  if (!validStatuses.includes(status)) errors.push('status must be approved, rejected or pending');
  if (!reviewer) errors.push('--reviewer is required');
  if (status === 'rejected' && !normalizeText(o.note)) errors.push('--note (reason) is required when rejecting');
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('--date must be YYYY-MM-DD');
  if (errors.length) return { ok: false, errors };
  const { file, queue } = readQueue(o.queueFile);
  if (!Array.isArray(queue.entries)) queue.entries = [];
  const entry = queue.entries.find((e) => e && e.id === id);
  if (!entry) return { ok: false, errors: ['queue entry not found: ' + id] };
  entry.status = status;
  entry.reviewedBy = reviewer;
  entry.reviewedAt = date;
  entry.reviewNote = normalizeText(o.note) || (status === 'approved' ? 'Verified against cited source' : status === 'pending' ? 'Re-opened for review' : '');
  entry.decidedAt = date;
  queue.generatedAt = queue.generatedAt || date;
  writeQueue(file, queue);
  return { ok: true, errors: [], entry, file };
}

function summarize(queue) {
  const entries = (queue && queue.entries) || [];
  const counts = { pending: 0, approved: 0, rejected: 0 };
  entries.forEach((e) => { if (counts[e.status] === undefined) counts[e.status] = 0; counts[e.status] += 1; });
  return { total: entries.length, counts };
}

function formatList(queue) {
  const s = summarize(queue);
  const lines = [];
  lines.push('Human review queue — ' + s.total + ' entries (pending ' + s.counts.pending + ' · approved ' + s.counts.approved + ' · rejected ' + s.counts.rejected + ')');
  const byDataset = {};
  ((queue && queue.entries) || []).filter((e) => e.status === 'pending').forEach((e) => {
    (byDataset[e.dataset] = byDataset[e.dataset] || []).push(e);
  });
  for (const ds of Object.keys(byDataset).sort()) {
    lines.push('  ' + ds + ' (' + byDataset[ds].length + ' pending)');
    byDataset[ds].slice(0, 20).forEach((e) => {
      lines.push('    - ' + e.id + ' — ' + e.reason + (e.detail ? ' · ' + e.detail : '') + (e.source ? ' · ' + e.source : ''));
    });
    if (byDataset[ds].length > 20) lines.push('    … ' + (byDataset[ds].length - 20) + ' more');
  }
  const decided = ((queue && queue.entries) || []).filter((e) => e.status !== 'pending');
  if (decided.length) {
    lines.push('  decided:');
    decided.slice(0, 20).forEach((e) => lines.push('    - ' + e.id + ' → ' + e.status + ' by ' + e.reviewedBy + ' (' + e.reviewedAt + ')' + (e.reviewNote ? ' — ' + e.reviewNote : '')));
  }
  return lines.join('\n');
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/review-queue.js --list [--json] [--queue file]\n' +
      '       node scripts/questions/review-queue.js --approve|--reject|--reset <id> --reviewer "Name" [--note "text"] [--date YYYY-MM-DD] [--queue file]\n');
    return 0;
  }
  const queueFile = args.get('queue', DEFAULT_QUEUE);
  if (args.has('list')) {
    const { queue } = readQueue(queueFile);
    if (args.has('json')) process.stdout.write(JSON.stringify(queue, null, 2) + '\n');
    else process.stdout.write(formatList(queue) + '\n');
    return 0;
  }
  let status = null;
  let id = null;
  if (args.has('approve')) { status = 'approved'; id = args.get('approve'); }
  else if (args.has('reject')) { status = 'rejected'; id = args.get('reject'); }
  else if (args.has('reset')) { status = 'pending'; id = args.get('reset'); }
  if (!status) {
    process.stderr.write('Nothing to do. Use --list, --approve, --reject or --reset (see --help).\n');
    return 1;
  }
  const res = decideQueue({
    id, status,
    reviewer: args.get('reviewer'),
    note: args.get('note'),
    date: args.get('date', today()),
    queueFile
  });
  if (!res.ok) {
    res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    return 1;
  }
  process.stdout.write('ok review-queue — ' + res.entry.id + ' marked ' + res.entry.status + ' by ' + res.entry.reviewedBy + ' (' + res.entry.reviewedAt + ')\n');
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { DEFAULT_QUEUE, readQueue, writeQueue, decideQueue, summarize, formatList, main };
