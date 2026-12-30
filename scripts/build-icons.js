#!/usr/bin/env node
/* Saber — renders the full favicon + PWA icon set from the VectorCraft logo SVGs:
     assets/icon.svg           → public/favicon.svg (copy), public/favicon-16.png,
                                 favicon-32.png, favicon-48.png,
                                 public/icons/icon-192.png, icon-512.png, icon-1024.png
     assets/icon-maskable.svg  → public/apple-touch-icon.png (full-bleed opaque),
                                 public/icons/icon-maskable-192.png, icon-maskable-512.png
     public/favicon-*.png      → public/favicon.ico (16 + 32 + 48 PNG entries)
   Needs rsvg-convert (librsvg) for the PNG renders. Override the binary with
   RSVG_CONVERT=/path/to/rsvg-convert. Validates PNG signature + IHDR dimensions
   after rendering.

   Source of truth: assets/icon.svg + assets/icon-maskable.svg, designed in
   VectorCraft and exported from assets/logo/saber-logo.vectorcraft.
   Usage: npm run icons:build   (see docs/PWA.md) */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const OUT_DIR = path.join(PUBLIC_DIR, 'icons');
const PNG_SIGNATURE = '89504e470d0a1a0a';
const ICON_SVG = path.join(ROOT, 'assets', 'icon.svg');
const MASKABLE_SVG = path.join(ROOT, 'assets', 'icon-maskable.svg');

const TARGETS = [
  { src: ICON_SVG, out: 'favicon-16.png', size: 16, dir: PUBLIC_DIR },
  { src: ICON_SVG, out: 'favicon-32.png', size: 32, dir: PUBLIC_DIR },
  { src: ICON_SVG, out: 'favicon-48.png', size: 48, dir: PUBLIC_DIR },
  { src: MASKABLE_SVG, out: 'apple-touch-icon.png', size: 180, dir: PUBLIC_DIR },
  { src: ICON_SVG, out: 'icon-192.png', size: 192, dir: OUT_DIR },
  { src: ICON_SVG, out: 'icon-512.png', size: 512, dir: OUT_DIR },
  { src: ICON_SVG, out: 'icon-1024.png', size: 1024, dir: OUT_DIR },
  { src: MASKABLE_SVG, out: 'icon-maskable-192.png', size: 192, dir: OUT_DIR },
  { src: MASKABLE_SVG, out: 'icon-maskable-512.png', size: 512, dir: OUT_DIR }
];

const ICO_SIZES = [16, 32, 48];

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

/** Windows .ico container with embedded PNG images (16/32/48). */
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach((entry, i) => {
    const o = i * 16;
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, o);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, o + 1);
    dir.writeUInt8(0, o + 2); // palette colours
    dir.writeUInt8(0, o + 3); // reserved
    dir.writeUInt16LE(1, o + 4); // colour planes
    dir.writeUInt16LE(32, o + 6); // bits per pixel
    dir.writeUInt32LE(entry.buf.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += entry.buf.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.buf)]);
}

function main() {
  for (const src of [ICON_SVG, MASKABLE_SVG]) {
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
    const outPath = path.join(target.dir, target.out);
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
    const rel = path.relative(PUBLIC_DIR, outPath);
    console.log('icons: wrote public/' + rel + ' (' + info.width + '×' + info.height + ', ' + Math.round(info.bytes / 1024) + ' KB)');
  }

  // SVG favicon mirrors the main VectorCraft source mark.
  fs.copyFileSync(ICON_SVG, path.join(PUBLIC_DIR, 'favicon.svg'));
  console.log('icons: wrote public/favicon.svg (from assets/icon.svg)');

  // Multi-size favicon.ico built from the rendered PNG favicons.
  const icoEntries = ICO_SIZES.map((size) => ({
    size,
    buf: fs.readFileSync(path.join(PUBLIC_DIR, 'favicon-' + size + '.png'))
  }));
  const icoPath = path.join(PUBLIC_DIR, 'favicon.ico');
  const ico = buildIco(icoEntries);
  fs.writeFileSync(icoPath, ico);
  console.log('icons: wrote public/favicon.ico (' + ICO_SIZES.join('+') + ' PNG entries, ' + Math.round(ico.length / 1024) + ' KB)');
}

main();
