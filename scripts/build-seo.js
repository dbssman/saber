#!/usr/bin/env node
/* Saber — generates the static fallback crawler files in public/:
     public/robots.txt
     public/sitemap.xml
   The Node server generates both dynamically from runtime SITE_URL (and serves
   those routes before static files). These files keep plain static hosting usable.

   Usage:
     npm run seo:build
     SITE_URL=https://saber.example npm run seo:build
   Without SITE_URL the placeholder origin (https://saber.up.railway.app) is used.
   See docs/SEO.md. */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  PLACEHOLDER_SITE_URL,
  LAST_MOD,
  normalizeSiteUrl,
  buildRobotsTxt,
  buildSitemapXml
} = require('../src/seo');

const PUBLIC_ROOT = path.join(__dirname, '..', 'public');

function main() {
  const envUrl = process.env.SITE_URL;
  const siteUrl = normalizeSiteUrl(envUrl || PLACEHOLDER_SITE_URL, PLACEHOLDER_SITE_URL);
  const robots = buildRobotsTxt(siteUrl);
  const sitemap = buildSitemapXml(siteUrl, LAST_MOD);
  fs.writeFileSync(path.join(PUBLIC_ROOT, 'robots.txt'), robots);
  fs.writeFileSync(path.join(PUBLIC_ROOT, 'sitemap.xml'), sitemap);
  const note = envUrl ? '' : ' (placeholder origin; set SITE_URL to override)';
  console.log('seo: wrote public/robots.txt and public/sitemap.xml for ' + siteUrl + note);
}

main();
