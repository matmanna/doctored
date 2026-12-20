const fs = require('fs');
const path = require('path');
const { loadConfig, DEFAULTS } = require('./config');

const STAGES = ['palette', 'scripts', 'rename', 'utf8', 'combine', 'cssmin', 'icons', 'hash', 'check'];
// stages that rewrite classes, CSS or scripts; --no-minify turns all of them off
const MINIFY_STAGES = new Set(['palette', 'scripts', 'rename', 'combine', 'cssmin', 'check']);

function compress(options = {}) {
  const cfg = { ...DEFAULTS, ...options.config };
  const siteDir = path.resolve(options.siteDir || cfg.siteDir);
  const skip = new Set(options.skip || []);
  const minify = options.minify !== false;
  const log = options.quiet ? () => {} : console.log;
  const on = (s) => !skip.has(s) && (minify || !MINIFY_STAGES.has(s));

  if (!fs.existsSync(siteDir)) throw new Error(`site directory not found: ${siteDir}`);

  const stages = { palette: on('palette'), scripts: on('scripts'), rename: on('rename') };
  if (stages.palette || stages.scripts || stages.rename) require('./rename').run({ siteDir, cfg, stages, log });

  // before combining: moving the pre-doctype <style> into <head> puts pages
  // in standards mode, where class names are case-sensitive
  if (on('utf8')) require('./utf8-meta').run({ siteDir });

  if (on('combine')) {
    const cachePath = path.resolve(cfg.cacheDir, 'class-combos.json');
    require('./combine-classes').run({ siteDir, cachePath, quiet: options.quiet });
  }
  if (on('cssmin')) require('./minify-css').run({ siteDir, cfg, log });
  if (on('icons')) require('./inline-icons').run({ siteDir, cfg, log });
  if (on('hash')) require('./hash-assets').run({ siteDir, cfg, log });

  if (on('check')) {
    return require('./check-site').check({
      siteDir,
      homepage: cfg.homepage,
      budgetKB: options.budgetKB ?? cfg.budgetKB,
      externalKB: cfg.externalKB,
      selectors: !!options.selectors,
      warnOnly: !!options.warnOnly,
    });
  }
  return 0;
}

module.exports = { compress, loadConfig, STAGES };
