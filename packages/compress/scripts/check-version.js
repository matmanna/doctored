#!/usr/bin/env node
// the npm package and the gem ship together, so their versions must match
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../../..');
const pkg = require('../package.json').version;
const gemspec = fs.readFileSync(path.join(root, 'jekyll-theme-doctored.gemspec'), 'utf8');
const m = gemspec.match(/spec\.version\s*=\s*["']([^"']+)["']/);
if (!m) {
  console.error('check-version: no spec.version in jekyll-theme-doctored.gemspec');
  process.exit(1);
}
if (m[1] !== pkg) {
  console.error(`check-version: doctored-compress is ${pkg} but the gem is ${m[1]}`);
  process.exit(1);
}
console.log(`check-version: ${pkg}`);
