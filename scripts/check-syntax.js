#!/usr/bin/env node
/* Saber — zero-dependency syntax check.
   Runs `node --check` over every .js file in src/, public/, scripts/ and tests/.
   Run: node scripts/check-syntax.js */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIRS = ['src', 'public', 'scripts', 'tests'];

function collectJsFiles(dir, out) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectJsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
}

const files = [];
for (const dir of DIRS) collectJsFiles(path.join(ROOT, dir), files);
files.sort();

let failed = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed++;
    process.stderr.write('Syntax check failed: ' + rel + '\n');
    if (err.stderr && err.stderr.length) process.stderr.write(String(err.stderr));
    else if (err.message) process.stderr.write(err.message + '\n');
  }
}

if (failed > 0) {
  process.stderr.write('Syntax check failed for ' + failed + ' of ' + files.length + ' file(s)\n');
  process.exit(1);
}
console.log('ok syntax: ' + files.length + ' JS files');
