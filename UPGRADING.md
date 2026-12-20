# upgrading to 0.4

Nothing a 0.3 site sets has changed meaning. Existing layouts (`default`, `page`, `post`, `project`, `tag_page`) render as before; 0.4 adds the garden layouts next to them.

## config keys

- unchanged: `color`, `related_from`, `related_by`, `related_template`, `related_limit`, `tag_page_layout`, `tag_page_dir`, `tag_feed_layout`, `tag_feed_dir`, `analytics`, `github`.
- removed: none.
- new, all optional:
  - `garden.*`: name, tagline, avatar, theme, now, elsewhere, log, featured_title, log_title, favicon, wikilinks_in, features. see `docs/garden.md`.
  - `tokens.*`: overrides for `_data/tokens.yml`.
  - `plugins: [jekyll-theme-doctored]`: only needed for notes and for `garden_date` sorting in the garden layouts.

## color schemes

- `color:` still picks the classic palette for the classic layouts.
- the same name picks the ramp the garden token presets resolve against, so a `color: teal` site gets teal greys in garden too.

## moving a page to garden

1. add `layout: garden-entry` (or a front matter default, see `docs/garden.md`).
2. move any Tailwind-classed markup out of the page body; garden ships plain CSS and has no utility classes.
3. for home and list pages use `garden-home` and `garden-list` instead of hand-written card loops.

## compressor

- the post-build compressor and weight budget now ship as the npm package `doctored-compress` in `packages/compress/`, versioned with the gem.
