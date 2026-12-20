# doctored-compress

_post-build compressor and weight budget check for doctored sites_

Runs over a built Jekyll site (`_site`) and shrinks every page: shorter class names, merged class combinations, minified inline CSS and scripts, per-page icon sprites. Then it checks that the homepage stays under a weight budget. It is versioned with the `jekyll-theme-doctored` gem, so a site on gem 0.4.0 uses `doctored-compress` 0.4.0.

## what it does

Stages run in this order. Each one does nothing when its inputs are missing.

- `palette`: drops Tailwind reset leftovers from inline `<style>` blocks
  - unused `--tw-*` defaults in the `*, :after, :before` reset and the redundant `::backdrop` copy
  - unused `--tw-prose-*` variables
  - optional: typography rules for elements the site never uses (`dropProseElements`) and embedded `@font-face` rules (`dropFontFace`)
- `scripts`: whitespace-only minification of inline scripts with esbuild; JSON script blocks are re-serialized
- `rename`: renames classes to `c0`, `c1`, ... and `--tw-*` variables to `--a`, `--b`, ...
  - rewrites class attributes, inline `<style>` blocks, style attributes, and selector strings inside inline scripts
  - also rewrites the stylesheets listed in `stylesheets`
  - classes named in an inline script keep their names on that page, so `querySelector` and `classList` calls still match
- `utf8`: makes sure every page has `<meta charset="utf-8">` in its first 1024 bytes
- `combine`: replaces sets of classes that appear together with one short class, and drops selectors that match nothing on the page
  - results are cached in `<cacheDir>/class-combos.json`; a later build only re-analyses pages whose classes or CSS changed
- `cssmin`: minifies inline `<style>` blocks with lightningcss, without adding prefixes or lowering syntax
- `icons`: replaces `<use href=".../fa-sprite.svg#id">` with a hidden per-page `<svg>` holding only the symbols that page uses
- `hash`: appends `?v=<content hash>` to local asset URLs so long-cached assets refresh when they change
- `check`: the weight budget
  - adds up what the homepage loads before any interaction, with text brotli-compressed at level 4 (about what Cloudflare serves)
  - requests to other hosts count as `externalKB` each
  - exits 1 when the total is over budget
  - with `--selectors`, also fails when a page style names a class that no page uses (meant for uncompressed output)

## install

- `npm i -D doctored-compress`
- until it is on npm, install from a checkout of this repo:
  - `npm i -D ../doctored/packages/compress` (path dependency)
  - or `npm pack` in `packages/compress`, then `npm i -D ./doctored-compress-0.4.0.tgz`
- Node 18 or newer; `doctored-regress` needs Node 22 or newer

## run it

- `npx doctored-compress` compresses `_site` in place, then runs the budget check
- `npx doctored-compress path/to/site` for another directory
- in `package.json`: `"build": "bundle exec jekyll build && doctored-compress"`

| flag | env | effect |
| --- | --- | --- |
| `--no-minify` | `POSTBUILD_NO_MINIFY=1` | run only `utf8`, `icons` and `hash` |
| `--skip a,b` | `POSTBUILD_SKIP=a,b` | skip stages by name, for bisecting a regression |
| `--budget <KB>` | `WEIGHT_BUDGET_KB` | budget in KB, default 100 |
| `--warn-only` | `SITE_CHECK_WARN_ONLY=1` | report the budget without failing |
| `--selectors` | | also check for selectors that match nothing |
| `--config <file>` | | read config from this file |
| `--quiet` | | print only the budget report |

## config

Optional. Read from `doctored-compress.json` in the working directory, or from a `"doctoredCompress"` key in `package.json`.

```json
{
  "budgetKB": 120,
  "keepClasses": ["is-open"],
  "dropProseElements": ["table", "kbd"]
}
```

- `siteDir`: built site, default `_site`
- `cacheDir`: default `.cache/doctored-compress`
- `budgetKB`: default `100`
- `externalKB`: estimated size of each request to another host, default `3`
- `homepage`: page the budget measures, default `index.html`
- `stylesheets`: stylesheet files the `rename` stage also rewrites, default `["assets/css/tailwind.css"]`
- `iconSprite`: default `assets/icons/fa-sprite.svg`
- `keepClasses`: class names that are never renamed or merged, for classes added by external scripts
- `keepClassPatterns`: regexes for the same, default `["fa-", "icon-fa", "^not-"]`
- `dropFontFace`: remove `@font-face` rules from inline styles and stylesheets, default `false`
- `dropProseElements`: element names whose `.prose` typography rules are removed, default `[]`
- `keepCssPrecision`: keep numbers with more than five decimals intact through lightningcss, default `true`
- `hashExtensions`: file extensions the `hash` stage versions
- `regressThemes`: `localStorage.theme` values `doctored-regress` tests, default `["light", "dark"]`

## regression harness

`doctored-regress` checks that compression changes nothing visible. It copies an uncompressed build twice, compresses one copy with `--no-minify` (the baseline) and the other with every stage, then loads every page of both in headless Chrome in each theme. Every element's computed style, box and event listeners must match, and the compressed copy must not throw new script errors.

- needs Chrome: `CHROME=/path/to/chrome` when `google-chrome-stable` is not on `PATH`
- `npx doctored-regress _site` compares an existing uncompressed build
- `npx doctored-regress --build "bundle exec jekyll build" _site` builds first
- `--work <dir>`: where the two copies go, default `<cacheDir>/regress`
- `--reuse`: compare the copies already in `--work`
- `--only /index.html,/about/index.html` and `--themes light,dark`
- exits 1 when any page differs

## tests

- `npm test` checks that this package's version matches `spec.version` in `jekyll-theme-doctored.gemspec`, then runs a smoke test on a generated site
