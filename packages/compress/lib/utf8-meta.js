// Guarantees a <meta charset="utf-8"> within the first 1024 bytes of every
// page. jekyll-gfm-admonitions prepends <head><style>...</style></head> before
// the doctype when the compress layout has stripped all <head> tags; left
// there, it pushes the real charset meta past the browser's encoding sniff
// window and UTF-8 punctuation renders as mojibake. The style moves into the
// real head, and pages still without a charset get one early.
const fs = require('fs');
const { htmlFiles } = require('./rename');

function run({ siteDir }) {
  for (const f of htmlFiles(siteDir)) {
    const b = fs.readFileSync(f);
    const hasCharset = /charset\s*=/.test(b.subarray(0, 1024).toString('latin1'));
    const original = b.toString('utf8');
    let out = original;

    const preDoctype = out.match(/^<head>(<style>[\s\S]*?<\/style>)<\/head>(?=\s*<!DOCTYPE)/);
    let extraStyle = '';
    if (preDoctype) {
      extraStyle = preDoctype[1];
      out = out.slice(preDoctype[0].length);
    }

    if (!hasCharset && out.indexOf('<meta charset') === -1) {
      const meta = '<meta charset="utf-8">';
      const anchor = out.match(/<head[\s>]/) || out.match(/<html[^>]*>/);
      if (anchor) {
        const close = out.indexOf('>', anchor.index);
        out = out.slice(0, close + 1) + meta + out.slice(close + 1);
      } else {
        out = meta + out;
      }
    }

    if (extraStyle) out = out.replace(/<meta charset[^>]*>/, m => m + extraStyle);
    if (out !== original) fs.writeFileSync(f, out);
  }
}

module.exports = { run };
