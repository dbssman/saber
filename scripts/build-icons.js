#!/usr/bin/env node
/* Saber — renders the PWA icon set from the source SVGs:
     assets/icon.svg           → public/icons/icon-192.png, icon-512.png, icon-1024.png
     assets/icon-maskable.svg  → public/icons/icon-maskable-512.png
   Needs rsvg-convert (librsvg). Override the binary with RSVG_CONVERT=/path/to/rsvg-convert.
   Validates PNG signature + IHDR dimensions after rendering.

   Usage: npm run icons:build   (see docs/PWA.md) */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'icons');
const PNG_SIGNATURE = '89504e470d0a1a0a';

const TARGETS = [
  { src: path.join(ROOT, 'assets', 'icon.svg'), out: 'icon-192.png', size: 192 },
  { src: path.join(ROOT, 'assets', 'icon.svg'), out: 'icon-512.png', size: 512 },
  { src: path.join(ROOT, 'assets', 'icon.svg'), out: 'icon-1024.png', size: 1024 },
  { src: path.join(ROOT, 'assets', 'icon-maskable.svg'), out: 'icon-maskable-512.png', size: 512 }
];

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

function readPngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 24) throw new Error(file + ' is too small to be a PNG');
  if (buf.slice(0, 8).toString('hex') !== PNG_SIGNATURE) throw new Error(file + ' has no PNG signature');
  if (buf.slice(12, 16).toString('ascii') !== 'IHDR') throw new Error(file + ' is missing the IHDR chunk');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

function main() {
  for (const src of new Set(TARGETS.map((t) => t.src))) {
    if (!fs.existsSync(src)) {
      console.error('build-icons: missing source SVG at ' + src);
      process.exit(1);
    }
  }
  const bin = findRsvg();
  if (!bin) {
    console.error('build-icons: rsvg-convert not found. Install librsvg or set RSVG_CONVERT=/path/to/rsvg-convert.');
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const target of TARGETS) {
    const outPath = path.join(OUT_DIR, target.out);
    const dim = String(target.size);
    const result = spawnSync(bin, ['-w', dim, '-h', dim, '-o', outPath, target.src], { stdio: 'inherit' });
    if (result.error || result.status !== 0) {
      console.error('build-icons: rsvg-convert failed for ' + target.out);
      process.exit(1);
    }
    let info;
    try {
      info = readPngSize(outPath);
    } catch (err) {
      console.error('build-icons: ' + err.message);
      process.exit(1);
    }
    if (info.width !== target.size || info.height !== target.size) {
      console.error('build-icons: ' + target.out + ' is ' + info.width + '×' + info.height + ', expected ' + target.size + '×' + target.size);
      process.exit(1);
    }
    console.log('icons: wrote public/icons/' + target.out + ' (' + info.width + '×' + info.height + ', ' + Math.round(info.bytes / 1024) + ' KB)');
  }
}

main();
