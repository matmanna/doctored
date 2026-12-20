// Replaces <use href="/<sprite>#id"> with references to a hidden <svg> that
// holds only the symbols the page uses, so pages don't download the whole
// sprite.
const fs = require('fs');
const path = require('path');
const { pageFiles } = require('./pages');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function run({ siteDir, cfg, log = console.log }) {
  if (!cfg.iconSprite) return;
  const spritePath = path.join(siteDir, cfg.iconSprite);
  if (!fs.existsSync(spritePath)) return;
  const sprite = fs.readFileSync(spritePath, 'utf8');
  const symbols = new Map();
  for (const m of sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/symbol>/g)) symbols.set(m[1], m[0]);

  const file = esc(path.basename(cfg.iconSprite));
  const useRe = new RegExp(`(<use\\b[^>]*?\\b(?:xlink:)?href=")[^"#]*${file}[^"#]*#([^"]+)(")`, 'g');
  const templateRe = new RegExp(`${file}[^"'#]*#([\\w-]+)`, 'g');
  let pages = 0;
  for (const p of pageFiles(siteDir)) {
    const html = fs.readFileSync(p, 'utf8');
    const used = new Set();
    let out = html.replace(useRe, (all, pre, id, post) => {
      if (!symbols.has(id)) return all;
      used.add(id);
      return pre + '#' + id + post;
    });
    if (!used.size) continue;
    // templates in inline scripts build icons as strings; they need the symbols too
    for (const m of out.matchAll(templateRe)) if (symbols.has(m[1])) used.add(m[1]);
    const defs = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' + [...used].map((id) => symbols.get(id)).join('') + '</svg>';
    out = out.replace(/<body\b[^>]*>/, (b) => b + defs);
    fs.writeFileSync(p, out);
    pages++;
  }
  log(`Inlined icon symbols on ${pages} pages`);
}

module.exports = { run };
