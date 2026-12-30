#!/usr/bin/env node
/* Saber — renders the Open Graph share image from assets/og-image.svg:
     assets/og-image.svg  →  public/og-image.png (1200×630)
   Needs rsvg-convert (librsvg). Override the binary with RSVG_CONVERT=/path/to/rsvg-convert.

   Usage: npm run og:build   (see docs/SEO.md) */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'assets', 'og-image.svg');
const OUT = path.join(ROOT, 'public', 'og-image.png');
const WIDTH = 1200;
const HEIGHT = 630;

function findRsvg() {
  const candidates = [
    process.env.RSVG_CONVERT,
    'rsvg-convert',
    '/opt/homebrew/bin/rsvg-convert',
    '/usr/bin/rsvg-convert'
  ].filter(Boolean);
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], { stdio: 'ignore' });
    if (!probe.error && probe.status === 0) return candidate;
  }
  return null;
}

function main() {
  if (!fs.existsSync(SRC)) {
    console.error('build-og: missing source SVG at ' + SRC);
    process.exit(1);
  }
  const bin = findRsvg();
  if (!bin) {
    console.error('build-og: rsvg-convert not found. Install librsvg or set RSVG_CONVERT=/path/to/rsvg-convert.');
    process.exit(1);
  }
  const result = spawnSync(bin, ['-w', String(WIDTH), '-h', String(HEIGHT), '-o', OUT, SRC], { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    console.error('build-og: rsvg-convert failed');
    process.exit(1);
  }
  const bytes = fs.statSync(OUT).size;
  console.log('og: wrote public/og-image.png (' + WIDTH + '×' + HEIGHT + ', ' + Math.round(bytes / 1024) + ' KB)');
}

main();
