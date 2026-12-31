#!/usr/bin/env node
/* Saber — queue a reviewed, published question for a future release date.
   Sets item.releaseDate in content/bank/<kind>.json, appends a queue entry to
   content/rework-log.json and regenerates runtime questions + schedule/calendar.
   CLI: node scripts/questions/queue.js --id <item-id> --release-date YYYY-MM-DD
        [--date YYYY-MM-DD] [--bank dir] [--public dir] [--log file]
        [--config content/schedule-config.json] [--calendar content/release-calendar.json]
        [--no-schedule] [--no-build] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');
const builder = require('./build');
const schedule = require('./schedule');

const DEFAULT_LOG = lib.DEFAULT_PATHS.reworkLog;

function isDateString(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Queue one published item with a release date.
 * options: { id, releaseDate, date, bankDir, publicDir, logFile, configFile,
 *            calendarFile, rebuild, reschedule }
 */
function queueItem(options) {
  const opts = options || {};
  const errors = [];
  const id = opts.id;
  const releaseDate = opts.releaseDate;
  const date = opts.date || today();
  if (!id) errors.push('--id is required');
  if (!isDateString(releaseDate)) errors.push('--release-date must be YYYY-MM-DD');
  if (!isDateString(date)) errors.push('--date must be YYYY-MM-DD');
  if (errors.length) return { ok: false, errors, item: null };

  const bankDir = path.resolve(opts.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(opts.publicDir || lib.DEFAULT_PATHS.public);
  const logFile = path.resolve(opts.logFile || DEFAULT_LOG);
  const { banks, errors: readErrors } = lib.readBanks(bankDir);
  if (readErrors.length) return { ok: false, errors: readErrors, item: null };

  let found = null;
  for (const kind of lib.KINDS) {
    const items = banks[kind] && Array.isArray(banks[kind].items) ? banks[kind].items : [];
    const idx = items.findIndex((it) => it && it.id === id);
    if (idx !== -1) { found = { kind, items, idx, item: items[idx] }; break; }
  }
  if (!found) return { ok: false, errors: ['item not found: ' + id], item: null };
  const item = found.item;
  if (item.status !== 'published') {
    return { ok: false, errors: ['only published (reviewed) items can be queued; ' + id + ' is ' + JSON.stringify(item.status)], item: null };
  }
  if (item.addedAt && releaseDate < item.addedAt) {
    return { ok: false, errors: ['releaseDate ' + releaseDate + ' is before addedAt ' + item.addedAt + ' for ' + id], item: null };
  }
  if (item.retiredAt && releaseDate >= item.retiredAt) {
    return { ok: false, errors: ['releaseDate ' + releaseDate + ' is on/after retiredAt ' + item.retiredAt + ' for ' + id], item: null };
  }

  const previousReleaseDate = item.releaseDate || null;
  item.releaseDate = releaseDate;
  const validation = validator.validateBanks(banks);
  if (!validation.ok) {
    item.releaseDate = previousReleaseDate;
    return { ok: false, errors: validation.errors, warnings: validation.warnings, item: null };
  }

  lib.writeJson(lib.bankFile(bankDir, found.kind), banks[found.kind]);

  let log = { version: 1, entries: [] };
  if (fs.existsSync(logFile)) {
    try {
      const parsed = lib.readJson(logFile);
      if (parsed && Array.isArray(parsed.entries)) log = { version: 1, entries: parsed.entries };
    } catch (err) {
      return { ok: false, errors: ['invalid rework log ' + logFile + ': ' + err.message], item: item };
    }
  }
  log.entries.push({
    action: 'queue',
    date,
    kind: found.kind,
    id,
    releaseDate,
    previousReleaseDate
  });
  lib.writeJson(logFile, log);

  const built = [];
  if (opts.rebuild !== false) {
    const buildRes = builder.build({ bankDir, publicDir });
    if (!buildRes.ok) {
      return { ok: false, errors: ['queued, but questions rebuild failed: ' + buildRes.errors.join('; ')], warnings: validation.warnings, item };
    }
    built.push.apply(built, buildRes.written || []);
  }
  if (opts.reschedule !== false && fs.existsSync(path.join(publicDir, 'schedule.json'))) {
    const schedRes = schedule.buildSchedule({
      bankDir,
      publicDir,
      configFile: opts.configFile || schedule.DEFAULT_CONFIG_FILE,
      calendarFile: opts.calendarFile || schedule.DEFAULT_CALENDAR_FILE
    });
    if (!schedRes.ok) {
      return { ok: false, errors: ['queued, but schedule rebuild failed: ' + schedRes.errors.join('; ')], warnings: validation.warnings, item };
    }
    built.push('schedule.json');
    built.push('schedule.js');
    built.push('content/release-calendar.json');
  }
  return { ok: true, errors: [], warnings: validation.warnings, kind: found.kind, item, previousReleaseDate, releaseDate, built };
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/queue.js --id <item-id> --release-date YYYY-MM-DD ' +
      '[--date YYYY-MM-DD] [--bank dir] [--public dir] [--log file] [--config file] [--calendar file] ' +
      '[--no-schedule] [--no-build]\n');
    return 0;
  }
  const res = queueItem({
    id: args.get('id'),
    releaseDate: args.get('release-date'),
    date: args.get('date'),
    bankDir: args.get('bank', lib.DEFAULT_PATHS.bank),
    publicDir: args.get('public', lib.DEFAULT_PATHS.public),
    logFile: args.get('log', DEFAULT_LOG),
    configFile: args.get('config'),
    calendarFile: args.get('calendar'),
    rebuild: !args.has('no-build'),
    reschedule: !args.has('no-schedule')
  });
  if (!res.ok) {
    process.stderr.write('Queue failed:\n');
    res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    return 1;
  }
  (res.warnings || []).forEach((w) => process.stderr.write('warning: ' + w + '\n'));
  process.stdout.write('ok questions:queue — ' + res.item.id + ' queued for release ' + res.releaseDate +
    ' (was ' + (res.previousReleaseDate || 'auto') + ')\n');
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { queueItem, main };
