// Per-page passes that run before class combining: Tailwind reset cleanup
// ("palette"), inline script minification ("scripts"), and class and --tw-*
// variable renaming ("rename"), which also rewrites the site's stylesheets.
const fs = require('fs');
const path = require('path');
const { variantTokens } = require('./pages');

function getVarShortName(num) {
  if (num < 26) return '--' + String.fromCharCode(97 + num);
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  num -= 26;
  return '--' + letters[Math.floor(num / 26)] + letters[num % 26];
}

function stripPalette(html, cfg, log) {
  const before = html.length;

  // ::backdrop reset is redundant: it inherits from the *, :after, :before reset
  html = html.replace(/::backdrop\{--tw-[^}]*\}/g, '');

  // --tw-* defaults in the base reset that no rule reads through var()
  const baseResetMatch = html.match(/\*,?:after,:before\{([^}]*)\}/);
  if (baseResetMatch) {
    const block = baseResetMatch[0];
    const decls = baseResetMatch[1].match(/--tw-[a-z0-9-]+:\s*[^;]+;/g) || [];
    const restOfHTML = html.replace(block, '');
    const unused = decls.filter(d => !restOfHTML.includes('var(' + d.split(':')[0].trim() + ')'));
    if (unused.length > 0) {
      let newBlock = block;
      unused.forEach(d => { newBlock = newBlock.replace(d, ''); });
      newBlock = newBlock.replace(/;\s*;/g, ';').replace(/;\}/, '}');
      html = html.replace(block, newBlock);
      log('Stripped ' + unused.length + ' unused --tw-* variables');
    }
  }

  // typography rules for elements the site says it never uses
  cfg.dropProseElements.forEach(el => {
    const regex = new RegExp('\\.prose :where\\([^)]*\\b' + el + '\\b[^)]*\\):not\\(:where\\(\\[class~=not-prose\\],\\[class~=not-prose\\] \\*\\)\\)\\{[^}]*\\}', 'g');
    html = html.replace(regex, '');
  });

  if (cfg.dropFontFace) html = html.replace(/@font-face\{[^}]*src:url\([^)]*\)[^}]*\}/g, '');

  // --tw-prose-* declarations that no remaining prose rule reads
  const proseVarBlock = html.match(/\.prose\{(--tw-prose[^}]*)\}/);
  if (proseVarBlock) {
    const block = proseVarBlock[0];
    const vars = proseVarBlock[1].match(/--[a-z-]+:[^;]+/g) || [];
    const restOfHTML = html.replace(block, '');
    const unused = vars.filter(v => !restOfHTML.includes('var(' + v.split(':')[0] + ')'));
    if (unused.length > 0) {
      let newBlock = block;
      unused.forEach(v => { newBlock = newBlock.replace(v + ';', ''); });
      html = html.replace(block, newBlock);
    }
  }

  if (html.length < before) log('Palette optimized: ' + (before - html.length) + ' bytes');
  return html;
}

// Whitespace-only minification through esbuild. It keeps string and regex
// literals intact (a hand-rolled collapse used to strip the spaces in
// '(hover: hover) and (pointer: fine)') and renames nothing, so globals shared
// between scripts survive.
function minifyInlineScripts(html) {
  const esbuild = require('esbuild');
  return html.replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script>)/gi, (match, open, attrs, content, close) => {
    if (/\bsrc=/i.test(attrs) || content.trim().length < 50) return match;
    const type = (attrs.match(/\btype=["']?([^"'\s>]+)/i) || [])[1];
    if (type && /json/i.test(type)) {
      try { return open + JSON.stringify(JSON.parse(content)) + close; } catch { return match; }
    }
    if (type && !/^(text|application)\/(java|ecma)script$|^module$/i.test(type)) return match;
    try {
      const out = esbuild.transformSync(content, { loader: 'js', minifyWhitespace: true, format: type === 'module' ? 'esm' : undefined, legalComments: 'none' }).code.trim();
      return open + out + close;
    } catch (e) {
      console.warn('doctored-compress: left an inline script unminified: ' + e.message.split('\n')[0]);
      return match;
    }
  });
}

const LOOKAHEAD = '(?=[{:, >.)\\[~+])';
const RESPONSIVE = /^(sm|md|lg|xl|2xl):/;
const escDash = s => s.replace(/-/g, String.raw`\-`);
// the selector as Tailwind writes it (every non-identifier character
// backslash-escaped), as a regex source
const escSelector = s => s.replace(/[^a-zA-Z0-9_-]/g, ch => '\\' + ch).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function createRenamer(cfg) {
  const classMap = {};
  const varMap = {};
  let idx = 0;
  let varIdx = 0;
  const patterns = cfg.keepClassPatterns.map(p => new RegExp(p));
  const keepAlways = new Set(cfg.keepClasses);
  const shouldSkip = c => keepAlways.has(c) || patterns.some(re => re.test(c));

  // renames class selectors inside one chunk of CSS or one script string
  // literal; running it over the whole page also rewrote prose and JS
  function renameSelectors(html, keep) {
    Object.entries(classMap).forEach(([orig, short]) => {
      if (shouldSkip(orig) || keep.has(orig)) return;
      html = html.replace(new RegExp(String.raw`\.` + escDash(orig) + LOOKAHEAD, 'g'), '.' + short);

      if (orig.startsWith('dark:')) {
        html = html.replace(new RegExp(String.raw`\.dark\\:` + escDash(orig.slice(5)) + LOOKAHEAD, 'g'), '.' + short);
      }
      const resp = orig.match(RESPONSIVE);
      if (resp) {
        const baseEscaped = escDash(orig.replace(RESPONSIVE, ''));
        html = html.replace(new RegExp(String.raw`\.` + resp[1] + String.raw`\\:` + baseEscaped + LOOKAHEAD, 'g'), '.' + short);
      }

      // arbitrary values, hover: and other variants, stacked variants
      if (/[^a-zA-Z0-9_-]/.test(orig)) html = html.replace(new RegExp('\\.' + escSelector(orig) + LOOKAHEAD, 'g'), '.' + short);
    });

    // no-* classes also appear as data-no-* attributes and in :not()
    Object.entries(classMap).forEach(([orig, short]) => {
      if (orig.startsWith('no-') && !keep.has(orig)) {
        const escaped = orig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        html = html.replace(new RegExp('\\.' + escaped + '(?=[^a-zA-Z0-9]|$)', 'g'), '.' + short);
        html = html.replace(new RegExp('\\[data-' + escaped + '\\]', 'g'), '[data-' + short + ']');
        html = html.replace(new RegExp('data-' + escaped + '=', 'g'), 'data-' + short + '=');
      }
    });
    return html;
  }

  function processFile(filePath, stages, log) {
    let html = fs.readFileSync(filePath, 'utf8');
    const original = html;

    if (stages.palette) html = stripPalette(html, cfg, log);
    if (stages.scripts) html = minifyInlineScripts(html);
    if (!stages.rename) {
      if (html !== original) fs.writeFileSync(filePath, html);
      return;
    }

    const matches = html.match(/class="[^"]+"/g) || [];

    // classes named anywhere in an inline script keep their names on this
    // page, so querySelector strings and classList calls still match
    const keep = new Set();
    (html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || []).forEach(block => {
      (block.match(/[A-Za-z_][\w-]*/g) || []).forEach(w => keep.add(w));
      variantTokens(block).forEach(w => keep.add(w));
    });

    // --tw-* names come from CSS only, never from prose
    const cssText = (html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('') + (html.match(/\sstyle="[^"]*"/g) || []).join('');
    const scriptVars = new Set((html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || []).join('').match(/--tw-[a-z0-9-]*[a-z0-9]/g) || []);
    (cssText.match(/--tw-[a-z0-9-]*[a-z0-9]/g) || []).filter(v => !scriptVars.has(v)).forEach(v => {
      if (!varMap[v]) varMap[v] = getVarShortName(varIdx++);
    });

    matches.forEach(m => {
      m.slice(7, -1).split(/\s+/).filter(c => c).forEach(c => {
        if (!shouldSkip(c) && !keep.has(c) && !classMap[c]) classMap[c] = 'c' + idx++;
      });
    });

    // dark: and responsive variants never share a token with their base
    // class: the shared token would make an element with the base class match
    // the variant's rule too, and source order would then pick the winner

    matches.forEach(m => {
      const arr = m.slice(7, -1).split(/\s+/).filter(c => c);
      const newArr = arr.map(c => shouldSkip(c) || keep.has(c) ? c : classMap[c]);
      if (newArr.join(' ') !== arr.join(' ')) html = html.replace(m, 'class="' + newArr.join(' ') + '"');
    });

    const renameVars = (css) => css.replace(/--tw-[a-z0-9-]*[a-z0-9](?![a-z0-9-])/g, v => varMap[v] && !scriptVars.has(v) ? varMap[v] : v);
    html = html
      .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, o, css, c) => o + renameVars(css) + c)
      .replace(/(\sstyle=")([^"]*)(")/g, (m, o, css, c) => o + renameVars(css) + c);

    // selectors are renamed only inside <style> blocks and inside string
    // literals of inline scripts (querySelector arguments)
    html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, block => renameSelectors(block, keep));
    html = html.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (m, open, code, close) =>
      open + code.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, lit => renameSelectors(lit, keep)) + close);

    if (html !== original) fs.writeFileSync(filePath, html);
  }

  function updateCSS(filePath) {
    if (!fs.existsSync(filePath)) return false;
    let css = fs.readFileSync(filePath, 'utf8');
    const original = css;

    if (cfg.dropFontFace) css = css.replace(/@font-face\s*\{[\s\S]*?\}\s*/g, '');

    Object.entries(varMap).forEach(([orig, short]) => {
      css = css.replace(new RegExp(orig.replace(/[-]/g, '\\-'), 'g'), short);
    });

    const END = '(?=[^a-zA-Z0-9\\-]|$)';
    Object.entries(classMap).forEach(([orig, short]) => {
      if (shouldSkip(orig)) return;
      css = css.replace(new RegExp('\\.' + escDash(orig) + END, 'g'), '.' + short);
      if (orig.startsWith('dark:')) {
        css = css.replace(new RegExp(String.raw`\.dark\\:` + escDash(orig.slice(5)) + END, 'g'), '.' + short);
      }
      const resp = orig.match(RESPONSIVE);
      if (resp) {
        css = css.replace(new RegExp(String.raw`\.` + resp[1] + String.raw`\\:` + escDash(orig.replace(RESPONSIVE, '')) + END, 'g'), '.' + short);
      }
      if (/[^a-zA-Z0-9_-]/.test(orig)) css = css.replace(new RegExp('\\.' + escSelector(orig) + END, 'g'), '.' + short);
    });

    if (css !== original) fs.writeFileSync(filePath, css);
    return true;
  }

  return { processFile, updateCSS, counts: () => ({ classes: idx, vars: varIdx }) };
}

function htmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) htmlFiles(full, out);
    else if (name.endsWith('.html')) out.push(full);
  }
  return out;
}

function run({ siteDir, cfg, stages, log = console.log }) {
  const renamer = createRenamer(cfg);
  htmlFiles(siteDir).forEach(f => renamer.processFile(f, stages, log));
  if (stages.rename) {
    cfg.stylesheets.forEach(s => renamer.updateCSS(path.join(siteDir, s)));
    const { classes, vars } = renamer.counts();
    log('Minified ' + classes + ' classes, ' + vars + ' CSS variables');
  }
}

module.exports = { run, htmlFiles, stripPalette, minifyInlineScripts };
