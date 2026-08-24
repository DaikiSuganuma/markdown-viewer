# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Manifest V3 browser extension (Chrome + Firefox) that renders Markdown files in the browser. Fork of
[simov/markdown-viewer](https://github.com/simov/markdown-viewer) (origin: `DaikiSuganuma/markdown-viewer`).

No build tooling at the repo root — no `package.json`, no bundler, no test suite, no linter. The extension
source is plain ES5-ish JavaScript loaded directly by the browser. Each `build/*/` subdirectory has its own
throwaway `package.json` used only to fetch and minify a vendored dependency.

## Build

```bash
sh build/package.sh chrome     # or: firefox
```

On Windows run this from Git Bash (the Bash tool), not PowerShell. Requires node >= 18, npm >= 10, git, zip.

`build/package.sh` does everything:

1. Deletes and regenerates `themes/` and `vendor/` by running each `build/<dep>/build.sh` in turn. Each one
   `npm i`s into its own directory, produces a minified artifact into `vendor/` or `themes/`, then deletes its
   `node_modules/`. Network access is required.
2. Copies `manifest.chrome.json` or `manifest.firefox.json` to `manifest.json` at the repo root — **this is how
   you switch target browsers**, and it is why `manifest.json` is gitignored.
3. Packages `markdown-viewer.zip` (Chrome: zips the containing folder; Firefox: zips the folder contents).

`themes/`, `vendor/`, `manifest.json`, and `*.zip` are all gitignored build output. To iterate on extension code
you only need to run the full build once; after that, edit `background/`, `content/`, `options/`, `popup/`
directly and hit Reload in `chrome://extensions` (Load unpacked → the repo root).

There is no way to build a single dependency through `package.sh`; run e.g. `sh build/mermaid/build.sh` directly.

Two known snags on Windows: the final `zip` step needs `zip` on PATH (only the `.zip` package fails without it —
`themes/`, `vendor/` and `manifest.json` are already written by then), and `build/mdc` was switched from upstream's
`node-sass` to dart-sass because node-sass compiles libsass natively and has no prebuilt binding for current Node.
Its `npm i` failed outright, which left `vendor/mdc.min.js` **empty** rather than erroring — if the popup or options
page renders unstyled, check that file's size first.

## Runtime architecture

Three isolated worlds that talk over `chrome.runtime.sendMessage`:

**Background service worker** (`background/index.js`) — Chrome loads it via `importScripts`; Firefox loads the
same files as a `scripts` array in `manifest.firefox.json`. **Any new background file must be added to both.**
Every module is a factory hung off a global `md` object (`md.storage`, `md.detect`, …) and wired together in the
IIFE at the bottom of `index.js`. There are no ES modules and no imports.

- `storage.js` — the single source of truth. Holds `state` mirrored from `chrome.storage.sync`, plus `defaults`.
  `md.storage.migrations()` mutates loaded state forward through every schema version (v3.6 → current); when you
  add or rename a settings key, add a migration step there or existing users get `undefined`.
- `detect.js` — on `chrome.tabs.onUpdated` (status `loading`), injects a probe script to read `document.contentType`
  and `window.location.href`, then matches the URL against `state.origins` from most to least specific
  (`https://host` → `https://*.domain` → `*://host` → `*://*`). The winning origin's `header` / `path` / `match`
  flags decide whether to render. `window.state` already existing means the page is already rendered (anchor
  navigation) — bail out.
- `inject.js` — hides the raw `<pre>`, sets a global `args` in the page, inserts CSS, then injects the content
  scripts. The script list is built conditionally from `state.content` flags, so a feature that is off never has
  its vendor bundle loaded.
- `messages.js` — one big if/else dispatcher over `req.message`. Message names are namespaced by sender
  (`popup.*`, `origin.*`, `options.*`, `custom.*`, plus content-script messages `markdown`, `autoreload`,
  `prism`, `mathjax`). Handlers that change rendering call `notifyContent()` to push a `reload`/`theme`/`raw`
  message to the active tab. **Compilation happens here, not in the content script** — the page sends raw
  markdown, the worker returns HTML.
- `webrequest.js` — requests/drops the optional `webRequest` permission at runtime as the autoreload setting is
  toggled, and uses `onCompleted.ip` to detect non-localhost responses.

**Content scripts** (`content/`) — injected as classic scripts sharing one global scope, so `state`, `render()`,
`mmd`, `mj`, `scroll` and the `args` set by `inject.js` are plain globals visible across files. Order matters and
is fixed by the array in `inject.js`. Rendering is a Mithril (`m.mount`) app over `document.body`:
`index.js` reads the markdown out of the original `<pre>`, strips YAML/TOML frontmatter (using `title:` as
`document.title`), asks the worker to compile it, then post-processes the HTML in-page (emoji, mermaid class
rewrite, ToC, header anchors) before redrawing. Theme CSS is a `<link>` element Mithril owns; syntax, mermaid and
mathjax rendering are kicked off from `update()` on staggered `setTimeout`s (20/40/60ms) after the DOM lands.

**Popup and options** (`popup/`, `options/`) — Mithril + Material Components (`vendor/mdc`). `popup/index.js`
exports a `Popup()` component that the options page reuses (`options/index.html` loads `popup/index.js` too), so
edits to the popup affect the options page's Settings pane.

## Things that bite

- **Two manifests, kept in sync by hand.** Version, permissions, and web-accessible resources are duplicated in
  `manifest.chrome.json` and `manifest.firefox.json`; the Firefox one additionally lists every background script.
- **Theme lists are duplicated in three places** and must agree: `build/themes/build.sh` (what gets built),
  `state._themes` in `content/index.js` (name → `light`/`dark`/`auto`, drives dark-mode and mermaid theming), and
  `state._themes` in `popup/index.js` (the dropdown).
- **`background/compilers/` contains six compilers but only three ship.** `markdown-it.js`, `marked.js` and
  `remark.js` are loaded by the manifests; `commonmark.js`, `remarkable.js` and `showdown.js` exist for the
  upstream `compilers` branch and are dead code here (their vendor bundles aren't built either). Each compiler
  exposes `{defaults, description, compile}` — `description` strings are what the popup renders as tooltips.
  `markdown-it.js` is also where the global `var md = {compilers: {}}` is first declared, so it must load first.
- **Custom themes are capped at 8KB** by `QUOTA_BYTES_PER_ITEM` on `chrome.storage.sync`; `options/custom.js`
  minifies uploads with csso and `messages.js` translates the quota error into a user-facing message.
- MathJax is handled by tokenizing math spans out of the markdown *before* compiling and substituting them back
  into the HTML afterwards (`background/mathjax.js`), so the compiler never sees the formulas.

## Fork-specific: User Assets

This fork adds **User Assets** — [simov/styler](https://github.com/simov/styler)-style injection of local CSS/JS
files into rendered markdown, so Japanese output can be styled past the 8KB custom-theme limit. Docs are in
`docs/` (numeric prefix = reading order): `01_…-spec.md` is the design spec, `02_…-plan.md` the implementation
plan, including which of the spec's open questions were resolved and how.

The extension never reads the files — it only injects their paths, so the assets live in the user's own version
control and `Ctrl+Shift+R` picks up edits. Two invariants hold the design together:

- **`<link>`/`<script>` are appended to `document.documentElement`, i.e. after `</body>`.** The theme `<link>` is
  a child of `<body>` (Mithril owns it), so this is what wins the cascade without `!important`. `<head>` would
  lose; `<body>` would fight Mithril's diffing. The one thing still needing `!important` is width, because
  `._width-*` in `content/index.css` uses it.
- **User scripts are injected into the page world by the background, not by the content script.** A `<script>`
  element a content script creates is attributed to the extension and inherits its `script-src 'self'` CSP,
  which rejects `file://` sources — so `content/assets.js` messages `assets.scripts` and `messages.js` injects
  them with `world: 'MAIN'`, where the (CSP-less) `file://` page's policy applies. Stylesheets are not subject
  to this and go in directly. A consequence: user scripts have no access to `chrome.*`.
- **`content/assets.js` fires a `md:rendered` CustomEvent on `document`** whenever the rendered DOM changes.
  User scripts are injected once and re-apply themselves on that event — a redraw (autoreload, theme switch)
  rebuilds `#_html` and discards their DOM changes. The observer disconnects while dispatching so a handler's
  own mutations don't retrigger it. `examples/japanese-typography.css` and `examples/sentence-line-breaks.js` are working samples.

Anchor CSS on `#_html`, not `.markdown-body`: the wrapper class is `markdown-body` only on the github themes and
`markdown-theme` on the rest.

## Conventions

`.editorconfig`: 2-space indent, LF, UTF-8, trailing whitespace trimmed, final newline. The existing code uses
`var`, arrow-function factories, comma-expression returns, and no semicolon line endings — match it.
