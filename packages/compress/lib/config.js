const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  siteDir: '_site',
  cacheDir: '.cache/doctored-compress',
  budgetKB: 100,
  externalKB: 3,
  homepage: 'index.html',
  stylesheets: ['assets/css/tailwind.css'],
  iconSprite: 'assets/icons/fa-sprite.svg',
  keepClasses: [],
  keepClassPatterns: ['fa-', 'icon-fa', '^not-'],
  dropFontFace: false,
  dropProseElements: [],
  keepCssPrecision: true,
  hashExtensions: ['webp', 'avif', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'ico', 'mp4', 'webm', 'css', 'js', 'woff', 'woff2'],
  regressThemes: ['light', 'dark'],
};

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// explicit path, then doctored-compress.json, then "doctoredCompress" in package.json
function loadConfig(cwd = process.cwd(), explicit) {
  let user = {};
  let source = null;
  if (explicit) {
    source = path.resolve(cwd, explicit);
    const data = readJSON(source);
    user = path.basename(source) === 'package.json' ? data.doctoredCompress || {} : data;
  } else if (fs.existsSync(path.join(cwd, 'doctored-compress.json'))) {
    source = path.join(cwd, 'doctored-compress.json');
    user = readJSON(source);
  } else if (fs.existsSync(path.join(cwd, 'package.json'))) {
    const pkg = readJSON(path.join(cwd, 'package.json'));
    if (pkg.doctoredCompress) {
      source = path.join(cwd, 'package.json');
      user = pkg.doctoredCompress;
    }
  }
  const unknown = Object.keys(user).filter((k) => !(k in DEFAULTS));
  if (unknown.length) console.warn(`doctored-compress: ignoring unknown config key(s): ${unknown.join(', ')}`);
  return { ...DEFAULTS, ...user, source };
}

module.exports = { DEFAULTS, loadConfig };
