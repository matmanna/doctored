// Minifies every inline <style> block with lightningcss, after class renaming
// and combining. No browser targets are set, so nothing gets prefixed or
// lowered; it only drops whitespace, comments and redundant syntax. Blocks
// lightningcss cannot parse are left as they are.
//
// lightningcss rounds numbers to five decimals, so line-height:1.3333333
// becomes 1.33333 and a 24px heading ends up 31.98px tall. With
// keepCssPrecision, longer numbers go through as var() placeholders and are
// put back afterwards.
const fs = require('fs');
const { pageFiles } = require('./pages');

const PLACEHOLDER = /var\(--doctored-num-(\d+)\)/g;

function minify(transform, css, keepPrecision) {
  const run = (code) => transform({ filename: 'inline.css', code: Buffer.from(code), minify: true, errorRecovery: false }).code.toString();
  if (!keepPrecision) return run(css);
  const nums = [];
  const guarded = css.replace(/(^|[^\w.\\-])(-?\d*\.\d{6,})/g, (m, pre, n) => pre + `var(--doctored-num-${nums.push(n) - 1})`);
  if (!nums.length || guarded.includes('--doctored-num-' + nums.length)) return run(css);
  let seen = 0;
  const out = run(guarded).replace(PLACEHOLDER, (m, i) => (seen++, nums[i]));
  return seen === nums.length ? out : run(css);
}

function run({ siteDir, cfg = {}, log = console.log }) {
  const { transform } = require('lightningcss');
  const keepPrecision = cfg.keepCssPrecision !== false;
  let before = 0;
  let after = 0;
  let failed = 0;
  for (const p of pageFiles(siteDir)) {
    const html = fs.readFileSync(p, 'utf8');
    const out = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, open, css, close) => {
      try {
        const code = minify(transform, css, keepPrecision);
        before += css.length;
        after += code.length;
        return open + code + close;
      } catch {
        failed++;
        return m;
      }
    });
    if (out !== html) fs.writeFileSync(p, out);
  }
  log(`Minified inline CSS: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB${failed ? `, ${failed} block(s) left as-is` : ''}`);
}

module.exports = { run };
