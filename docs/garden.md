# garden layout

_a sidebar layout for digital gardens, built on design tokens_

## layouts

- `garden`: the shell. top bar, sidebar, main column, footer.
- `garden-home`: page content, then featured cards and a log of everything.
- `garden-list`: one collection as a dated list. set `list: posts` (or `projects`, `notes`) in front matter.
- `garden-entry`: a post, project or page. title, description, date, tags, links, content, prev/next.
- `note`: a garden note. `garden-entry` plus backlinks and the tended date.

Point content at them with front matter defaults:

```yaml
defaults:
  - scope: { path: "", type: posts }
    values: { layout: garden-entry }
  - scope: { path: "index.md" }
    values: { layout: garden-home }
```

## overriding pieces

- every part lives in `_includes/garden/`: `bar`, `sidebar`, `identity`, `now`, `elsewhere`, `featured`, `log`, `list`, `row`, `entry-header`, `entry-foot`, `foot`, `styles`, `tokens`.
- copy one file to the same path in your site to replace it. the rest keep coming from the theme.

## site config

```yaml
garden:
  name: My Garden            # defaults to title
  tagline: notes and things  # defaults to description
  avatar: /assets/me.webp    # optional
  theme: system              # system, light, dark or mocha
  now:                       # sidebar list, markdown allowed
    - reading about compost
  elsewhere:                 # defaults to _data/foot.yml socials
    - { title: github, url: "https://github.com/you" }
  log: posts,projects,notes  # collections in the home log
  wikilinks_in: [notes, posts]
  features: {}               # see below
```

- documents with `featured: true` show as cards on the home page.
- lists sort by `start_date` when set (projects), else `tended` (notes), else `date`.

## tokens

- `_data/tokens.yml` holds `shared` tokens (fonts, widths, radius, motion) and `presets` (light, dark, mocha) of color tokens.
- a number is a step of the color ramp picked by `color:` (any of the 22 classic scheme names: slate, gray, zinc, neutral, stone, red, orange, amber, yellow, lime, green, emerald, teal, cyan, sky, blue, indigo, violet, purple, fuchsia, pink, rose). `mix 400 500` blends two steps. anything else is used as written.
- override in `_config.yml`:

```yaml
color: teal
tokens:
  radius: 2px            # a shared token
  ink: "#111"            # a color token, every preset
  dark: { ground: "#000" } # one preset
```

- tokens become CSS variables (`--ink`, `--ground`, ...) usable in your own CSS.

## features

Each is off unless switched on, and adds no bytes when off.

| switch | what it adds | script |
| --- | --- | --- |
| `theme_toggle: true` | a button in the bar cycling system, light, dark, mocha, invert; remembers the choice | yes, about 1 KB |
| `popovers: true` | log rows with an image show it next to the cursor on hover (mouse only) | yes, under 1 KB |
| `transitions: true` | cross-document view transitions; titles morph between list and entry | no, CSS only |
| `corner: { image:, href:, label: }` | a slowly rotating badge in the bottom right corner | no, CSS only |
| `heatmap: { src:, href:, alt:, width:, height: }` | an activity image (for example a contribution chart) above the featured cards | no |

Without `theme_toggle`, the page follows `garden.theme` (system uses `prefers-color-scheme`) with no script.

## notes

- add a `notes` collection (`output: true`, `permalink: /notes/:slug/`) and list the plugin:

```yaml
plugins:
  - jekyll-theme-doctored
```

- `[[Note title]]`, `[[note-slug]]`, `[[note-slug|label]]` and `[[note-slug#heading]]` become links. a missing target renders as text with a `?` marker.
- each note lists the notes and posts that link to it.
- tended date: front matter `tended:`, else `last_modified_at`, else the last git commit touching the file, else the file time.
- all of it happens at build time; notes add no script.
