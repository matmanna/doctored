// builds a tiny site, compresses it, and checks the output still renders the
// same text with shorter markup; also checks every stage tolerates missing inputs
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'doctored-compress.js');
const run = (cwd, args = [], env = {}) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });

const css = `*,:after,:before{--tw-ring-offset-width:0px;--tw-unused:  ;}.flex{display:flex}.items-center{align-items:center}.gap-2{gap:.5rem}.text-primary-700{color:#333}.dark\\:text-primary-300:where(.dark,.dark *){color:#ccc}.md\\:w-\\[88px\\]{width:88px}.ring{box-shadow:0 0 0 var(--tw-ring-offset-width) red}`;
const page = (title) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head><body>
<nav class="flex items-center gap-2"><a class="text-primary-700 dark:text-primary-300" href="/">home</a><a class="text-primary-700 dark:text-primary-300 ring" href="/about/">about</a></nav>
<main class="flex items-center gap-2 md:w-[88px]"><p class="text-primary-700">${title} text stays</p><img src="/assets/a.png"></main>
<script>document.querySelectorAll('.gap-2').forEach(function (el) { el.dataset.seen = 'yes'; });</script>
</body></html>`;

function site(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctored-compress-'));
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, '_site', rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, '_site', rel), body);
  }
  return dir;
}

// full run on a small site
{
  const dir = site({ 'index.html': page('home'), 'about/index.html': page('about'), 'assets/a.png': 'png' });
  const before = fs.readFileSync(path.join(dir, '_site/index.html'), 'utf8');
  const r = run(dir);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /homepage before interaction/);
  const after = fs.readFileSync(path.join(dir, '_site/index.html'), 'utf8');
  assert.ok(after.length < before.length, 'output should be smaller');
  assert.ok(after.includes('home text stays'), 'page text kept');
  assert.ok(!after.includes('items-center'), 'classes renamed');
  assert.match(after, /querySelectorAll\(['"]\.gap-2['"]\)/, 'class named in a script keeps its name');
  assert.match(after, /\/assets\/a\.png\?v=[0-9a-f]{8}/, 'asset hashed');
  assert.ok(fs.existsSync(path.join(dir, '.cache/doctored-compress/class-combos.json')), 'combo cache written');
  fs.rmSync(dir, { recursive: true, force: true });
}

// budget failure, --warn-only, and config from package.json
{
  const dir = site({ 'index.html': page('home') + '<!--' + 'x'.repeat(4096) + '-->' });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ doctoredCompress: { budgetKB: 0.01 } }));
  assert.strictEqual(run(dir, ['--quiet']).status, 1, 'over budget fails');
  assert.strictEqual(run(dir, ['--quiet', '--warn-only']).status, 0, '--warn-only passes');
  assert.strictEqual(run(dir, ['--quiet', '--budget', '500']).status, 0, '--budget overrides config');
  fs.rmSync(dir, { recursive: true, force: true });
}

// missing inputs: no stylesheet, no sprite, no homepage, unparsable css, no classes
{
  const dir = site({ 'notes/index.html': '<html><body><style>.a{color:red</style><p>plain</p></body></html>' });
  const r = run(dir, ['--selectors']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.readFileSync(path.join(dir, '_site/notes/index.html'), 'utf8').includes('<p>plain</p>'));
  fs.rmSync(dir, { recursive: true, force: true });
}

// missing site dir is an error, not a crash
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctored-compress-'));
  const r = run(dir);
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /site directory not found/);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('smoke: ok');
