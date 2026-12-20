// Build checks for the compressed output.
//
// 1. Weight budget: what the homepage loads before any interaction must stay
//    under budgetKB, with text compressed the way Cloudflare serves it.
// 2. With selectors: a selector in a <style> block inside <body> fails when
//    it names a class that no built page uses and no inline script mentions.
//    Meant for uncompressed output; compressed pages keep harmless leftover
//    rules, and doctored-regress checks compressor correctness.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { parseDocument } = require('htmlparser2');
const { getElementsByTagName, textContent, findAll } = require('domutils');
const postcss = require('postcss');
const selectorParser = require('postcss-selector-parser');

// Cloudflare compresses on the fly at about brotli level 4 (measured against a live response)
const BROTLI_Q = 4;

const TEXT_EXT = new Set(['.html', '.css', '.js', '.mjs', '.svg', '.json', '.xml', '.txt', '.ico', '.webmanifest']);

function br(buf) {
  return zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: BROTLI_Q } }).length;
}

function wireSize(file) {
  const buf = fs.readFileSync(file);
  return TEXT_EXT.has(path.extname(file).toLowerCase()) ? br(buf) : buf.length;
}

function localFile(SITE, url, fromFile) {
  if (!url || url.startsWith('data:') || url.startsWith('#') || url.startsWith('mailto:')) return null;
  if (/^(https?:)?\/\//.test(url)) return { external: url };
  const clean = url.split(/[?#]/)[0];
  if (!clean) return null;
  let p = clean.startsWith('/') ? path.join(SITE, clean) : path.join(path.dirname(fromFile), clean);
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p) && fs.existsSync(p + '.html')) p += '.html';
  return fs.existsSync(p) ? { file: p } : { missing: url };
}

function cssUrls(css) {
  return [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1]);
}

// what a browser fetches for this page before the visitor does anything
function initialRequests(SITE, htmlFile, EXTERNAL_KB) {
  const html = fs.readFileSync(htmlFile, 'utf8');
  const doc = parseDocument(html);
  const urls = [];
  const add = (u, kind) => u && urls.push({ url: u.trim(), kind });

  const inNoscript = (e) => { for (let p = e.parent; p; p = p.parent) if (p.name === 'noscript') return true; return false; };
  for (const el of findAll((e) => e.type === 'tag' && !inNoscript(e), doc.children)) {
    const a = el.attribs || {};
    // loading=lazy images above the fold still load, and the fold is unknown here, so only data-src (hover) and data-near (scroll) count as deferred
    const lazy = 'data-src' in a || 'data-near' in a;
    switch (el.name) {
      case 'link': {
        const rel = (a.rel || '').toLowerCase();
        if (/\b(stylesheet|preload|icon|modulepreload)\b/.test(rel)) add(a.href, rel.includes('icon') ? 'icon' : 'link');
        break;
      }
      case 'script':
        if (a.src) add(a.src, 'script');
        break;
      case 'img':
        if (!lazy) add(a.srcset ? a.srcset.split(',').pop().trim().split(/\s+/)[0] : a.src, 'image');
        break;
      case 'source':
        if (a.srcset && el.parent?.name === 'picture') add(a.srcset.split(',').pop().trim().split(/\s+/)[0], 'image');
        break;
      case 'video':
        if (a.poster && !lazy) add(a.poster, 'image');
        if (a.src && a.preload !== 'none' && !lazy) add(a.src, 'media');
        break;
      case 'use':
      case 'image': {
        const href = a.href || a['xlink:href'];
        if (href && !href.startsWith('#')) add(href, 'image');
        break;
      }
      case 'style':
        for (const u of cssUrls(textContent(el))) add(u, 'css-url');
        break;
    }
    if (a.style) for (const u of cssUrls(a.style)) add(u, 'css-url');
  }
  if (!urls.some((u) => u.kind === 'icon')) add('/favicon.ico', 'icon');

  const seen = new Map();
  const rows = [{ url: path.relative(SITE, htmlFile), kind: 'document', bytes: br(Buffer.from(html)) }];
  for (const { url, kind } of urls) {
    const key = url.split('#')[0];
    if (seen.has(key)) continue;
    seen.set(key, true);
    const loc = localFile(SITE, url, htmlFile);
    if (!loc) continue;
    if (loc.external) rows.push({ url, kind, bytes: EXTERNAL_KB * 1024, external: true });
    else if (loc.missing) rows.push({ url, kind, bytes: 0, missing: true });
    else {
      rows.push({ url, kind, bytes: wireSize(loc.file) });
      if (path.extname(loc.file) === '.css') {
        for (const u of cssUrls(fs.readFileSync(loc.file, 'utf8'))) {
          const sub = localFile(SITE, u, loc.file);
          if (sub?.file && !seen.has(u)) { seen.set(u, true); rows.push({ url: u, kind: 'css-url', bytes: wireSize(sub.file) }); }
        }
      }
    }
  }
  return rows;
}

function classesIn(sel) {
  const out = [];
  try { selectorParser((r) => r.walkClasses((c) => out.push(c.value))).processSync(sel); } catch {}
  return out;
}

function walkHtml(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walkHtml(p, out);
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

function deadSelectors(SITE, files) {
  const used = new Set();
  const scriptWords = new Set();
  const rules = new Map();
  for (const f of files) {
    const doc = parseDocument(fs.readFileSync(f, 'utf8'));
    for (const el of findAll((e) => e.type === 'tag', doc.children)) {
      for (const c of (el.attribs?.class || '').split(/\s+/)) if (c) used.add(c);
    }
    for (const s of getElementsByTagName('script', doc, true)) {
      for (const w of textContent(s).match(/[A-Za-z_][\w-]*/g) || []) scriptWords.add(w);
    }
    const body = getElementsByTagName('body', doc, true, 1)[0];
    if (!body) continue;
    for (const s of getElementsByTagName('style', body, true)) {
      let root;
      try { root = postcss.parse(textContent(s)); } catch { continue; }
      root.walkRules((rule) => {
        if (rule.parent?.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
        for (const sel of rule.selectors) {
          const rec = rules.get(sel) || { pages: 0, example: path.relative(SITE, f) };
          rec.pages++;
          rules.set(sel, rec);
        }
      });
    }
  }
  const dead = [];
  for (const [sel, rec] of rules) {
    const missing = classesIn(sel).filter((c) => !used.has(c) && !scriptWords.has(c));
    if (missing.length) dead.push({ selector: sel, missing, pages: rec.pages, example: rec.example });
  }
  return dead;
}

function check({ siteDir, homepage = 'index.html', budgetKB = 100, externalKB = 3, selectors = false, json = false, warnOnly = false }) {
  const SITE = path.resolve(siteDir);
  const home = path.join(SITE, homepage);
  if (!fs.existsSync(home)) {
    console.log(`budget: no ${homepage} in ${siteDir}, skipped`);
    return 0;
  }
  const rows = initialRequests(SITE, home, externalKB).sort((a, b) => b.bytes - a.bytes);
  const total = rows.reduce((s, r) => s + r.bytes, 0);
  const dead = !selectors ? [] : deadSelectors(SITE, walkHtml(SITE).filter((f) => !f.includes(`${path.sep}assets${path.sep}`)));
  const missing = rows.filter((r) => r.missing);

  if (json) {
    console.log(JSON.stringify({ totalBytes: total, budgetKB, requests: rows, deadSelectors: dead }, null, 2));
  } else {
    const kb = (b) => (b / 1024).toFixed(1).padStart(6);
    console.log(`homepage before interaction: ${kb(total)} KB in ${rows.length} requests (budget ${budgetKB} KB)`);
    for (const r of rows.slice(0, 8)) console.log(`  ${kb(r.bytes)} KB  ${r.kind.padEnd(8)} ${r.url}${r.external ? ' (external, estimated)' : ''}`);
    if (missing.length) for (const r of missing) console.log(`  missing file: ${r.url}`);
    if (dead.length) {
      console.log(`${dead.length} selector(s) match nothing in the built pages:`);
      for (const d of dead.slice(0, 40)) console.log(`  ${d.selector}   (no element has .${d.missing.join(', .')}; in ${d.pages} page${d.pages > 1 ? 's' : ''}, e.g. ${d.example})`);
    } else if (selectors) {
      console.log('selectors: every class named in page styles exists');
    }
  }

  const overBudget = total > budgetKB * 1024;
  if (overBudget) console.error(`over budget by ${((total - budgetKB * 1024) / 1024).toFixed(1)} KB`);
  if (dead.length) console.error('dead selectors found');
  return warnOnly ? 0 : overBudget || dead.length ? 1 : 0;
}

module.exports = { check };
