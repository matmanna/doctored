#!/usr/bin/env node
const { compress, loadConfig, STAGES } = require('../lib');

const USAGE = `usage: doctored-compress [siteDir] [options]

  --no-minify        only fix charset meta, inline icons and hash assets (POSTBUILD_NO_MINIFY=1)
  --skip a,b         skip stages: ${STAGES.join(', ')} (POSTBUILD_SKIP)
  --budget <KB>      homepage weight budget, default 100 (WEIGHT_BUDGET_KB)
  --warn-only        report the budget without failing (SITE_CHECK_WARN_ONLY=1)
  --selectors        also fail on selectors that match no built page
  --config <file>    config file, default doctored-compress.json or package.json "doctoredCompress"
  --quiet            print only the budget report`;

const args = process.argv.slice(2);
const opts = { skip: [] };
let siteDir;
let configPath;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const val = () => {
    if (i + 1 >= args.length) { console.error(`${a} needs a value\n\n${USAGE}`); process.exit(2); }
    return args[++i];
  };
  if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
  else if (a === '--no-minify') opts.minify = false;
  else if (a === '--skip') opts.skip.push(...val().split(','));
  else if (a === '--budget') opts.budgetKB = Number(val());
  else if (a === '--warn-only') opts.warnOnly = true;
  else if (a === '--selectors') opts.selectors = true;
  else if (a === '--config') configPath = val();
  else if (a === '--quiet') opts.quiet = true;
  else if (a.startsWith('-')) { console.error(`unknown option ${a}\n\n${USAGE}`); process.exit(2); }
  else siteDir = a;
}

const env = process.env;
if (env.POSTBUILD_NO_MINIFY) opts.minify = false;
if (env.POSTBUILD_SKIP) opts.skip.push(...env.POSTBUILD_SKIP.split(',').filter(Boolean));
if (env.SITE_CHECK_WARN_ONLY) opts.warnOnly = true;
if (opts.budgetKB === undefined && env.WEIGHT_BUDGET_KB) opts.budgetKB = Number(env.WEIGHT_BUDGET_KB);
if (opts.budgetKB !== undefined && !(opts.budgetKB > 0)) { console.error('--budget needs a positive number of KB'); process.exit(2); }

const unknown = opts.skip.filter((s) => !STAGES.includes(s));
if (unknown.length) { console.error(`unknown stage(s) in --skip: ${unknown.join(', ')}`); process.exit(2); }

try {
  const config = loadConfig(process.cwd(), configPath);
  opts.config = config;
  opts.siteDir = siteDir || config.siteDir;
  process.exit(compress(opts));
} catch (e) {
  console.error(`doctored-compress: ${e.message}`);
  process.exit(2);
}
