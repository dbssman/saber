#!/usr/bin/env node
/* Saber — source policy & EN/ES parity audit (zero dependencies).
   Reports source domains, authority/diversity gaps, metadata coverage, source
   reuse, duplicate factKeys, expired reviewAfter and EN/ES parity warnings.
   CLI: node scripts/questions/source-audit.js [--strict] [--json]
        [--bank content/bank] [--today YYYY-MM-DD] */
'use strict';

const path = require('path');
const lib = require('./lib');
const validator = require('./validate');

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); }
  catch (err) { return ''; }
}

function auditSources(banks, opts) {
  const options = opts || {};
  const today = options.today || new Date().toISOString().slice(0, 10);
  const report = {
    total: 0,
    byKind: {},
    domains: {},
    domainsByKind: {},
    wikipediaShare: 0,
    wikipediaShareByKind: {},
    distinctDomains: 0,
    metadata: { reviewedBy: 0, reviewedAt: 0, sourceAccessedAt: 0, sourceTitle: 0, factKey: 0, releaseDate: 0, reviewAfter: 0 },
    missing: [],
    reusedUrls: [],
    duplicateFactKeys: [],
    expired: [],
    parityWarnings: [],
    breaches: []
  };
  const urlCounts = new Map();
  const urlItems = new Map();
  const factOwners = new Map();
  const warnings = [];
  for (const kind of lib.KINDS) {
    const items = banks[kind] && Array.isArray(banks[kind].items) ? banks[kind].items : [];
    const pub = items.filter((it) => it && it.status === 'published');
    report.byKind[kind] = pub.length;
    const kindDomains = {};
    for (const item of pub) {
      report.total += 1;
      const host = hostOf(item.source);
      if (!host) report.breaches.push(kind + ' ' + item.id + ': source URL has no valid host');
      else {
        report.domains[host] = (report.domains[host] || 0) + 1;
        kindDomains[host] = (kindDomains[host] || 0) + 1;
      }
      if (item.source) {
        urlCounts.set(item.source, (urlCounts.get(item.source) || 0) + 1);
        if (!urlItems.has(item.source)) urlItems.set(item.source, []);
        urlItems.get(item.source).push({ kind, id: item.id, sharedSource: !!item.sharedSource });
      }
      const required = ['reviewedBy', 'reviewedAt', 'sourceAccessedAt', 'sourceTitle', 'factKey'];
      for (const field of required) {
        const present = field === 'sourceTitle'
          ? !!(item.sourceTitle && item.sourceTitle.en && item.sourceTitle.es)
          : (typeof item[field] === 'string' && item[field].trim().length > 0);
        if (present) report.metadata[field] += 1;
        else report.missing.push({ kind, id: item.id, field });
      }
      if (item.releaseDate) report.metadata.releaseDate += 1;
      if (item.reviewAfter) {
        report.metadata.reviewAfter += 1;
        if (item.reviewAfter < today) report.expired.push({ kind, id: item.id, reviewAfter: item.reviewAfter });
      }
      if (item.factKey && item.factKey.trim()) {
        const fk = item.factKey.trim();
        if (factOwners.has(fk)) {
          report.duplicateFactKeys.push({ factKey: fk, a: factOwners.get(fk), b: kind + ':' + item.id });
        } else {
          factOwners.set(fk, kind + ':' + item.id);
        }
      }
      validator.checkParity(kind, item, warnings);
    }
    report.domainsByKind[kind] = kindDomains;
    const wiki = kindDomains['en.wikipedia.org'] || 0;
    report.wikipediaShareByKind[kind] = pub.length ? Math.round((wiki / pub.length) * 1000) / 1000 : 0;
  }
  const domainRows = Object.keys(report.domains).map((d) => ({ domain: d, count: report.domains[d], share: report.total ? report.domains[d] / report.total : 0 }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
  report.distinctDomains = domainRows.length;
  report.topDomains = domainRows.slice(0, 12);
  const wikiTotal = report.domains['en.wikipedia.org'] || 0;
  report.wikipediaShare = report.total ? Math.round((wikiTotal / report.total) * 1000) / 1000 : 0;
  report.wikipediaShareByKind = Object.fromEntries(Object.keys(report.wikipediaShareByKind).map((k) => [k, report.wikipediaShareByKind[k]]));
  const acknowledgedReuse = [];
  for (const [url, count] of urlCounts.entries()) {
    if (count > 2) {
      const items = urlItems.get(url) || [];
      const allShared = items.length > 0 && items.every((it) => it.sharedSource);
      const row = { url, count };
      if (allShared) acknowledgedReuse.push(row);
      else report.reusedUrls.push(row);
    }
  }
  report.reusedUrls.sort((a, b) => b.count - a.count || a.url.localeCompare(b.url));
  report.acknowledgedReusedUrls = acknowledgedReuse.sort((a, b) => b.count - a.count || a.url.localeCompare(b.url));
  report.parityWarnings = warnings;

  if (report.wikipediaShare > 0.5) report.breaches.push('Wikipedia share ' + Math.round(report.wikipediaShare * 100) + '% exceeds 50% overall target');
  for (const kind of lib.KINDS) {
    if (report.wikipediaShareByKind[kind] > 0.5 && report.byKind[kind] > 0) {
      report.breaches.push(kind + ': Wikipedia share ' + Math.round(report.wikipediaShareByKind[kind] * 100) + '% exceeds 50% target');
    }
  }
  if (report.missing.length) report.breaches.push(report.missing.length + ' published items are missing required source/review metadata');
  if (report.duplicateFactKeys.length) report.breaches.push(report.duplicateFactKeys.length + ' duplicate factKey pairs across kinds');
  if (report.expired.length) report.breaches.push(report.expired.length + ' published items are past reviewAfter (' + today + ')');
  if (warnings.length) report.breaches.push(warnings.length + ' EN/ES parity lint warnings');
  if (report.distinctDomains < 8) report.breaches.push('only ' + report.distinctDomains + ' distinct source domains (target >= 8)');
  if (report.reusedUrls.length) report.breaches.push(report.reusedUrls.length + ' source URLs are reused by more than 2 items');
  return report;
}

function formatReport(report) {
  const lines = [];
  lines.push('Question source policy audit (published items: ' + report.total + ')');
  lines.push('  distinct source domains: ' + report.distinctDomains + ' · Wikipedia share: ' + Math.round(report.wikipediaShare * 100) + '%');
  lines.push('  top domains: ' + report.topDomains.map((d) => d.domain + ' ' + d.count + ' (' + Math.round(d.share * 100) + '%)').join(', '));
  lines.push('  metadata coverage (of ' + report.total + '): ' + Object.keys(report.metadata).map((k) => k + ' ' + report.metadata[k]).join(' · '));
  if (report.missing.length) {
    const byField = {};
    report.missing.forEach((m) => { byField[m.field] = (byField[m.field] || 0) + 1; });
    lines.push('  missing metadata: ' + Object.keys(byField).map((f) => f + ' ' + byField[f]).join(' · '));
  }
  if (report.reusedUrls.length) lines.push('  unacknowledged source URLs reused >2 times: ' + report.reusedUrls.length);
  if (report.acknowledgedReusedUrls && report.acknowledgedReusedUrls.length) lines.push('  acknowledged shared-table URLs reused >2 times: ' + report.acknowledgedReusedUrls.length);
  if (report.duplicateFactKeys.length) lines.push('  duplicate factKey pairs across kinds: ' + report.duplicateFactKeys.length);
  if (report.expired.length) lines.push('  expired reviewAfter: ' + report.expired.length);
  if (report.parityWarnings.length) lines.push('  EN/ES parity warnings: ' + report.parityWarnings.length);
  lines.push('  policy gaps (' + report.breaches.length + '):');
  report.breaches.forEach((b) => lines.push('    ! ' + b));
  lines.push('OK');
  return lines.join('\n');
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/source-audit.js [--strict] [--json] [--bank dir] [--today YYYY-MM-DD]\n');
    return 0;
  }
  const bankDir = path.resolve(args.get('bank', lib.DEFAULT_PATHS.bank));
  const { banks, errors } = lib.readBanks(bankDir);
  if (errors.length) {
    process.stderr.write(errors.join('\n') + '\n');
    return 1;
  }
  const report = auditSources(banks, { today: args.get('today') });
  if (args.has('json')) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else process.stdout.write(formatReport(report) + '\n');
  if (args.has('strict') && report.breaches.length) return 1;
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { auditSources, formatReport, hostOf, main };
