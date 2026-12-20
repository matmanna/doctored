// Appends ?v=<content hash> to local asset URLs in built pages. Assets served
// with long immutable caching would otherwise stay stale after a change.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pageFiles } = require('./pages');

function run({ siteDir, cfg, log = console.log }) {
  if (!cfg.hashExtensions || !cfg.hashExtensions.length) return;
  const all = cfg.hashExtensions.map((e) => e.replace(/^\./, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const ATTR_RE = new RegExp(`(\\s(?:src|href|data-src|data-near|poster)=")(\\/[^"?#]+\\.(?:${all}))(?:\\?[^"#]*)?(#[^"]*)?"`, 'g');
  const SRCSET_RE = /(\ssrcset=")([^"]+)"/g;
  const urlExts = cfg.hashExtensions.filter((e) => !/^(css|js|mp4|webm|ico)$/.test(e)).join('|');
  const URL_RE = urlExts ? new RegExp(`url\\(\\s*(['"]?)(\\/[^'")?#]+\\.(?:${urlExts}))(?:\\?[^'")#]*)?\\1\\s*\\)`, 'g') : null;

  const cache = new Map();
  const hashOf = (url) => {
    if (cache.has(url)) return cache.get(url);
    let file;
    try { file = path.join(siteDir, decodeURI(url)); } catch { file = null; }
    let h = null;
    if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
      h = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
    }
    cache.set(url, h);
    return h;
  };
  const withHash = (url) => {
    const h = hashOf(url);
    return h ? `${url}?v=${h}` : url;
  };

  let pages = 0;
  for (const p of pageFiles(siteDir)) {
    const html = fs.readFileSync(p, 'utf8');
    let out = html
      .replace(ATTR_RE, (m, pre, url, frag) => `${pre}${withHash(url)}${frag || ''}"`)
      .replace(SRCSET_RE, (m, pre, list) => `${pre}${list.replace(/(^|,\s*)(\/[^\s?,]+)(\?[^\s,]*)?/g, (x, sep, url) => sep + withHash(url))}"`);
    if (URL_RE) out = out.replace(URL_RE, (m, q, url) => `url(${q}${withHash(url)}${q})`);
    if (out !== html) { fs.writeFileSync(p, out); pages++; }
  }
  log(`Hashed asset URLs on ${pages} pages`);
}

module.exports = { run };
