const fs = require('fs');
const path = require('path');

// built pages outside the top-level assets/ directory
function pageFiles(siteDir) {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) { if (name !== 'assets') walk(p); continue; }
      if (name.endsWith('.html')) out.push(p);
    }
  };
  walk(siteDir);
  return out;
}

module.exports = { pageFiles };

// variant classes such as dark:text-primary-300 that scripts pass as strings
// (classList.add('dark:x')); plain word matching splits them at the colon
function variantTokens(code) {
  const out = [];
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
    for (const t of (m[1] ?? m[2] ?? m[3]).split(/[\s,]+/)) {
      const c = t.replace(/^\./, '').replace(/\\(.)/g, '$1');
      if (/^[\w-]+(:[\w[\]%./#()-]+)+$/.test(c)) out.push(c);
    }
  }
  return out;
}

module.exports.variantTokens = variantTokens;
