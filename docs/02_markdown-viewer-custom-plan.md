---
title: markdown-viewer カスタムビルド 開発計画書
subtitle: docs/01_markdown-viewer-custom-spec.md v1.0 に対する実装計画
version: 1.0
date: 2026-08-24
base: DaikiSuganuma/markdown-viewer (fork of simov/markdown-viewer 5.3)
status: 承認済 / 実装完了・F4-3 検証済 / ブラウザでの回帰確認のみ未
branch: feature/user-assets
---

# markdown-viewer カスタムビルド 開発計画書

## 0. この計画書について

### 0.1 位置づけ

`docs/01_markdown-viewer-custom-spec.md`（以下「仕様書」）が **何を作るか** を定めた文書であるのに対し、
本書は **どの順序で、どのファイルを、どう変更するか** を定める実装計画である。

仕様書との関係:

| 仕様書のセクション | 本書での扱い |
|---|---|
| §1 調査済み事実 | 前提として踏襲。再調査しない |
| §2.1 案 D（フォーク統合）採用 | 踏襲。変更なし |
| §2.2 推奨実装 | **§2 で具体化**（挿入先・スキーマ・API を確定） |
| §2.3 実装タスク T1–T11 | **§3 のフェーズに再編**（対応表は §3.7） |
| §2.4 やらないこと | 踏襲 + 追加（§6） |
| §3 参照実装 | F4 で流用。ただし `md.js` はイベント駆動に書き換え（§1.3） |
| §4 検証手順 | **§4 で拡張**（回帰確認を追加） |
| §5 未検証事項 | **§1 で全 6 件を解消**（5 件は実装前、`cjk` × `breaks` は F4-3 で） |

### 0.2 前提

- リポジトリ: `D:\Projects\GitHub\markdown-viewer`（origin: `git@github.com:DaikiSuganuma/markdown-viewer.git`）
- upstream 5.3 相当。`themes/` `vendor/` `manifest.json` は未生成（ビルド成果物、gitignore 対象）
- 対象ブラウザ: **Chrome のみ**。Firefox 対応はスコープ外（§6）
- 配布: 開発者モードでの Load unpacked 運用。Web Store 公開はしない（仕様書 1.3-5）

---

## 1. 事前検証の結果 — 仕様書 §5 の解消

コードリーディングにより 6 件中 5 件を実装前に解消し、残る 1 件も F4-3 で解消した。結論を先に示す。

| # | 項目 | 結論 | 状態 |
|---|---|---|---|
| 5.1 | styler の `domain` は `file:///` を通すか | 流用しないため検証不要 | 解消（不要と判断） |
| 5.2 | Shadow DOM を使っているか | **使っていない**（light DOM） | 解消 |
| 5.3 | テーマ CSS の注入タイミングと詳細度 | 2 系統。挿入先を `documentElement` にすれば `!important` 不要 | 解消 |
| 5.4 | autoreload 有効時の再注入 | `<link>` は生存。**JS の DOM 変更は消える** | 解消（要対策） |
| 5.5 | `cjk` と `breaks` の同時挙動 | **`cjk` が `breaks` を打ち消す**。推奨は cjk ON / breaks OFF | 解消（F4-3 完了） |
| 5.6 | 拡張リソースのキャッシュ挙動 | `<link href="file:///">` 方式では該当なし | 解消（該当なし） |

### 1.1 (5.2) Shadow DOM は使用していない【解消】

`content/index.js` は Mithril を `document.body` に直接 mount しており、Shadow DOM は一切登場しない。

- `content/index.js:139` `m.mount($('body'), {...})`
- `content/index.js:176-186` 本文は `m('#_html', {class: theme}, m.trust(state.html))`

レンダリング後の DOM 構造:

```
html
└ body._theme-github._color-light[._toc-left]
  ├ link#_theme    → chrome-extension://<id>/themes/github.css
  ├ link#_prism    → chrome-extension://<id>/vendor/prism.min.css（syntax 有効時）
  ├ div#_html.markdown-body        ← 本文（レンダリング表示）
  │   または div#_markdown / pre#_markdown ← 本文（raw 表示）
  ├ div#_toc.tex2jax-ignore        ← 目次（content.toc 有効時）
  └ style                          ← テーマ = custom のときのみ
```

**注入は可能。設計の全面見直しは不要。**

ただしラッパーのクラス名は固定ではない（`content/index.js:174-175`）:

| 条件 | クラス |
|---|---|
| テーマが `github` / `github-dark` | `markdown-body` |
| それ以外のテーマ | `markdown-theme` |
| 幅が `auto` 以外 | 上記 + `_width-<値>` |

→ **セレクタは `.markdown-body` 決め打ちにせず `#_html` を基点にする。**
仕様書 §3.1 の CSS は `github` テーマ前提なら動くが、`#_html` に置換したほうが堅い。

### 1.2 (5.3) テーマ CSS は 2 系統で注入される【解消】

| 系統 | 内容 | 注入者 |
|---|---|---|
| A | `/content/index.css`, `/content/themes.css` | `background/inject.js:22-28` の `chrome.scripting.insertCSS` |
| B | `<link id="_theme">`, `<link id="_prism">` | `content/index.js` の view（**body の子として生成される**） |
| C | `<style>`（カスタムテーマ本体） | 同上、vdom 配列の最後 |

**結論: 注入先は `document.documentElement`（`</body>` の後）とする。**

理由:

1. body 内の `link#_theme` より後ろになる → 同一詳細度なら後勝ち。**`!important` が不要になる**
2. `<head>` に入れると body 内の link より前になり、カスケードで**負ける**
3. `<body>` に append すると Mithril の子要素差分更新と競合しうる

これは仕様書 §3.2 の参照実装（`document.documentElement.appendChild(link)`）と一致する。

**例外 — 幅**: `content/index.css:90-120` の `._width-*` は `width: ... !important` を持つ。
`#_html` は popup の Content Width が `auto` 以外のとき `_width-<値>` クラスを持つため、
ID セレクタ + `!important` で上書きすると**拡張側の幅設定が効かなくなる**（B.2-6 参照）。
日本語の行長（全角 40〜45 字 ≒ `46em`）に絞るなら `auto` のときだけに限定する:
`html body #_html:not([class*="_width-"]) { max-width: 46em; }`

### 1.3 (5.4) 再描画で JS の DOM 変更は失われる【解消・要対策】

再描画には 3 経路あり、影響が異なる。

| 経路 | きっかけ | 起きること | 注入 CSS | 注入 JS の DOM 変更 |
|---|---|---|---|---|
| 完全リロード | popup の設定変更 → `notifyContent({message:'reload'})` → `content/index.js:57` `location.reload(true)` | ページごと再読み込み。`inject.js` が再度走る | 再注入される | 再実行される |
| Mithril 再描画 | `content/autoreload.js` が 1 秒毎に取得し差分検知 → `render(md)` → `m.redraw()` | `#_html` の中身が `m.trust` で丸ごと置換 | **生存**（documentElement 配下のため無関係） | **消える** |
| テーマ切替 | message `theme` / `themes` → `m.redraw()` | `link#_theme` の href が変わる。本文 HTML は同一文字列なら差分なし | 生存 | 消える可能性あり |

**対策（設計に組み込む）**: 拡張側が `#_html` を `MutationObserver` で監視し、変化のたびに
`md:rendered` CustomEvent を `document` に発火する。ユーザー JS はこのイベントを購読して再適用する。

- スクリプト自体は**再注入しない** → 二重定義・二重実行・グローバル汚染を防ぐ
- 仕様書 §3.3 の `md.js` は、末尾の `MutationObserver` 自前実装を捨てて
  `document.addEventListener('md:rendered', () => insertBreaks(document))` に書き換える

### 1.4 (5.1) styler の domain マッチング【調査不要と判断】

仕様書 §5.1 自身が「統合実装ではこの部分を流用せず、プロトコル判定を独自に実装すること」と指示している。
styler のコードは本リポジトリに存在せず、流用もしないため、検証タスクから削除する。
プロトコル判定は `location.protocol === 'file:'` の 1 行で足りる。

### 1.5 (5.6) キャッシュ挙動【該当なし】

採用方式は `<link href="file:///...">` / `<script src="file:///...">` であり、拡張同梱リソースではない。
通常のブラウザキャッシュ規則が適用され、`Ctrl+Shift+R` で確実に再取得される。
仕様書 §5.6 が懸念していたのは案 B（独立拡張が `content_scripts` に CSS を直接指定する場合）であり、
案 D を採る本計画では発生しない。

### 1.6 (5.5) `cjk` と `breaks` の同時挙動【解消 / F4-3 完了】

`background/compilers/markdown-it.js:53` で `markdown-it-cjk-breaks` を条件付き `use` している。
ビルド後の `vendor/markdown-it.min.js` を Node 上で読み込み、`compile()` と同じパイプラインを
再現して 4 通りの組み合わせを比較した（実機のブラウザは不要だった）。

**結論: `cjk` が `breaks` を打ち消す。ただし打ち消すのは CJK 同士が隣接する改行だけ。**

入力 `これは一文目です。\nこれは二文目です。`（一文一行）:

| cjk | breaks | 出力 |
|:-:|:-:|---|
| OFF | OFF | `<p>これは一文目です。\nこれは二文目です。</p>`（改行は空白として描画される） |
| OFF | ON | `<p>これは一文目です。<br>\nこれは二文目です。</p>` |
| ON | OFF | `<p>これは一文目です。これは二文目です。</p>` |
| **ON** | **ON** | `<p>これは一文目です。これは二文目です。</p>` ← **`breaks` が効いていない** |

入力 `これは日本語。\nEnglish sentence follows.`（CJK と ASCII の境界）:

| cjk | breaks | 出力 |
|:-:|:-:|---|
| ON | ON | `<p>これは日本語。<br>\nEnglish sentence follows.</p>` ← **ここでは `breaks` が効く** |

つまり `cjk` は「改行の両側が CJK のとき」だけ softbreak を削除する。
`breaks` を併用しても、消された softbreak は `<br>` にならない。

**推奨構成: `cjk` = ON / `breaks` = OFF + `examples/sentence-line-breaks.js`**

理由:

- `cjk` を OFF にすると、ソースの折り返し改行が**全角文字の間の半角空白**として描画され、
  日本語では不自然な隙間になる（上表 1 行目）。`cjk` は ON が望ましい
- `breaks` を ON にすると「一文を読みやすさのために複数行で書いた」だけの改行まで
  `<br>` になり、短冊状になる（仕様書 §3.3 が懸念していた状態そのもの）
- 句点での改行は `sentence-line-breaks.js` に任せたほうが制御が効く。
  括弧の中を除外する、ブロック末尾では改行しない、といった判断は
  markdown-it の `breaks` にはできない

この構成なら、ソース側は「一文一行」でも「途中で折り返し」でもよく、
表示は常に「句点で改行」に揃う。エージェントの出力形式に依存しない。

### 1.7 追加で判明した実装上の要点（仕様書に記載なし）

| # | 事実 | 計画への影響 |
|---|---|---|
| A | 設定は `chrome.storage.sync` の単一 state。`md.storage.defaults`（`background/storage.js:36`）と `md.storage.migrations`（同 :88）の**両方**に追加が必要 | migrations 漏れ = 既存ユーザーの環境で `state.assets` が `undefined` になりクラッシュ。F1 の DoD に含める |
| B | manifest が 2 つあり手動同期。`background/` にファイルを追加すると `manifest.firefox.json` の `scripts` 配列にも追記が必要 | **background に新規ファイルを作らない設計**にして manifest 差分をゼロにする |
| C | content script は manifest に載っていない（`background/inject.js:30-42` が programmatic に注入） | `content/assets.js` の追加は inject.js の配列 1 行のみ。manifest 変更不要 |
| D | `#_html` は `visibility: hidden` で始まり（`content/index.css:16`）、`content/scroll.js:135` が読み込み完了後に `visible` にする | 注入 CSS による FOUC は起きにくい。CSS は早期注入してよい |
| E | options ページのナビは `document.querySelector('.m-settings')` で**最初の 1 件だけ**を開閉する（`options/index.js:19-27`） | 新 UI は既存の `.m-settings` row の**内側**に置くこと。外に置くと開閉されない |
| F | Settings ペインの実体は `popup/index.js` の `options()`（:308-406）。`Settings()` / `Custom()` は同ファイル末尾（:422-423）の else 分岐で生成される | `Assets()` も同じ場所に追加する。popup 文脈では生成されないので popup 側は壊れない |
| G | 既存の custom テーマは 8KB 制限（`QUOTA_BYTES_PER_ITEM`）付きでテーマを**置換**する機構 | User Assets は置換ではなく**上乗せ**。両者は独立に共存させる（custom テーマ機構は温存） |
| H | `themes/` `vendor/` `manifest.json` が未生成 | 初回に必ず `sh build/package.sh chrome` が必要（node/npm/git/zip、ネットワーク要） |

---

## 2. 設計

### 2.1 全体像

```
[options ページ]
  options/assets.js  ── assets.get / assets.set ──▶ background/messages.js
   （パス入力 UI）                                        │
                                                          ▼
                                              background/storage.js
                                              state.assets を sync に保存
                                                          │
[md ファイルを開く]                                        │
  background/detect.js ─▶ background/inject.js ◀───────────┘
                             │ args に assets を載せる
                             │ scripts 配列に content/assets.js を追加
                             ▼
                        [content 世界]
                        content/index.js  … Mithril で本文を描画
                        content/assets.js … documentElement に
                                            <link>/<script> を append
                                            #_html を監視し md:rendered を発火
                             │
                             ▼
                  file:///.../md.css  file:///.../md.js
                  （Git 管理下の実ファイル。拡張は読まない）
```

**核心は仕様書 §2.2 のとおり「拡張はファイルを読まない。パスを注入するだけ」。**

### 2.2 設定スキーマ

`chrome.storage.sync` のトップレベルに `assets` キーを追加する。

```js
assets: {
  enable: false,      // 機能全体の ON/OFF
  css: [],            // file:/// で始まる URL の配列
  js: [],             // 同上
  localonly: true,    // true なら location.protocol === 'file:' のときだけ注入
}
```

- キー名は既存の命名（`autoreload`, `tasklists`, `xhtmlOut` など全小文字 1 語）に合わせて `localonly`
- パスは配列で保持。UI 上は改行区切りの textarea として見せる
- 保存サイズはパス数十本でも 1KB 未満。`QUOTA_BYTES_PER_ITEM`（8KB）に当たらない

`background/storage.js` の 2 箇所に追記する:

```js
// md.storage.defaults() の defaults に追加
assets: {enable: false, css: [], js: [], localonly: true},

// md.storage.migrations() の末尾に追加（v5.3 -> custom）
if (state.assets === undefined) {
  state.assets = {enable: false, css: [], js: [], localonly: true}
}
```

### 2.3 メッセージ API

`background/messages.js` に 2 件追加する。既存の `custom.get` / `custom.set` と同形。

| message | 送信元 | 引数 | 応答 |
|---|---|---|---|
| `assets.get` | options | — | `state.assets` |
| `assets.set` | options | `{assets}` | 保存後に空応答。エラー時 `{error}` |

保存は `set({assets: req.assets})` のみ。`notifyContent()` は呼ばない
（options ページ自身がアクティブタブのため、`notifyContent` の `chrome.tabs.query({active: true})`
が options タブを拾ってしまい意味がない）。**反映には md タブのリロードが必要**である旨を UI に注記する。

### 2.4 注入アルゴリズム（`content/assets.js`）

```
1. state.assets.enable が false → 何もしない
     （そもそも inject.js が注入しないので通常ここには来ない）

2. state.assets.localonly && location.protocol !== 'file:'
     → console.info('[md] user assets skipped: not a local file')
       注入せず終了（エラーにはしない。通常表示にフォールバック）

3. CSS: state.assets.css の各パスについて
     <link rel="stylesheet" href="<path>"> を document.documentElement に append
     → 即時実行してよい（#_html は visibility:hidden 開始のため FOUC しない）

4. JS: #_html の出現を待ってから
     <script src="<path>"> を document.documentElement に append
     → 各パス 1 回のみ。再描画時に再注入はしない

5. 再描画フック:
     new MutationObserver(...) で #_html の childList / subtree を監視
     変化したら document.dispatchEvent(new CustomEvent('md:rendered'))
     → 連続発火を防ぐため 1 フレーム（requestAnimationFrame）で束ねる
```

ユーザー JS 側の受け口:

```js
const apply = () => { /* DOM 加工 */ }
apply()
document.addEventListener('md:rendered', apply)
```

**パスのバリデーション**（options 側で実施、保存前）:

- `file:///` または `http://localhost` / `http://127.0.0.1` で始まること
- 拡張子が `.css` / `.js` であること
- Windows のネイティブパス（`C:\Users\...`）を貼られたら `file:///C:/Users/...` に自動正規化する
- **存在確認はしない**（拡張からは読めないため。仕様書 §2.2 の方針どおり）

### 2.5 変更ファイル一覧

| 区分 | ファイル | 内容 | 目安 |
|---|---|---|---|
| 改修 | `background/storage.js` | `defaults` に `assets`、`migrations` に v5.3→ の 1 ブロック | +8 行 |
| 改修 | `background/messages.js` | `assets.get` / `assets.set` ハンドラ | +12 行 |
| 改修 | `background/inject.js` | `args` に `assets` を追加。scripts 配列に `content/assets.js` | +2 行 |
| **新規** | `content/assets.js` | 注入本体 + `md:rendered` 発火 | 約 70 行 |
| **新規** | `options/assets.js` | `var Assets = () => {...}`（Mithril コンポーネント） | 約 120 行 |
| 改修 | `options/index.html` | `<script src="/options/assets.js">` を popup/index.js より前に追加 | +1 行 |
| 改修 | `popup/index.js` | 末尾 else 分岐に `var assets = Assets()`、`options()` の `.m-settings` row 内に `m('.col-12', assets.render())` | +4 行 |
| 改修 | `options/index.css` | textarea 用の最小限のスタイル | +15 行 |
| **新規** | `assets/md.css`（任意） | 日本語向け既定 CSS のサンプル（配布用。実運用は各自の Git 管理下） | 約 40 行 |
| **新規** | `assets/md.js`（任意） | 句点改行のサンプル | 約 40 行 |
| 改修 | `README.md` | セットアップ手順（ファイル URL 許可トグル含む） | +30 行 |
| 改修 | `CLAUDE.md` | User Assets の設計メモを追記 | +10 行 |

**manifest.chrome.json / manifest.firefox.json は変更しない**（§1.7-B, C）。
`background/` に新規ファイルを作らず、content script は programmatic 注入で足りるため。

---

## 3. 実装フェーズ

各フェーズは独立してコミット可能な単位とし、DoD（完了条件）を満たすまで次に進まない。

### F0. ビルド環境の確立

| # | タスク | DoD |
|---|---|---|
| F0-1 | `sh build/package.sh chrome` を Git Bash から実行 | `themes/` `vendor/` `manifest.json` が生成され、エラーなく終了する |
| F0-2 | `chrome://extensions` で Load unpacked（リポジトリルート） | 拡張が読み込まれ、エラーバッジが出ない |
| F0-3 | 「ファイルの URL へのアクセスを許可する」を ON | トグルが ON |
| F0-4 | 検証用 md を用意（見出し・表・コードブロック・箇条書き・引用・長い日本語段落を含む） | ローカルの `.md` を開いて GITHUB テーマでレンダリングされる |

> 注: `build/*/build.sh` は各々 `npm i` してから `node_modules/` を消す。ネットワークが必要で、
> 全体で数分かかる。以降は拡張コードを直接編集して `chrome://extensions` の再読み込みだけでよい。

### F1. 設定の永続化（UI なし）

| # | タスク | DoD |
|---|---|---|
| F1-1 | `background/storage.js` の `defaults` に `assets` を追加 | — |
| F1-2 | `md.storage.migrations()` に `state.assets === undefined` ブロックを追加 | **既存プロファイル**（既に設定を持つ状態）で拡張を再読み込みしても `state.assets` が埋まる |
| F1-3 | `background/messages.js` に `assets.get` / `assets.set` を追加 | service worker のコンソールから `chrome.runtime.sendMessage({message:'assets.get'})` が既定値を返す |
| F1-4 | `assets.set` → `assets.get` の往復確認 | 保存値が読み戻せ、拡張再読み込み後も保持される |

### F2. options UI

| # | タスク | DoD |
|---|---|---|
| F2-1 | `options/assets.js` に `Assets()` コンポーネントを作成（Enable スイッチ / CSS textarea / JS textarea / Local files only スイッチ） | — |
| F2-2 | `options/index.html` に script タグを追加（`popup/index.js` より**前**） | — |
| F2-3 | `popup/index.js` 末尾で `Assets()` を生成し、`options()` の `.m-settings` row 内の末尾に `m('.col-12', assets.render())` として差し込む | Settings タブに User Assets セクションが表示され、Origins タブでは隠れる（§1.7-E） |
| F2-4 | パスのバリデーションと Windows パス正規化 | 不正パスに赤字エラー、`C:\x\y.css` が `file:///C:/x/y.css` に変換される |
| F2-5 | 「変更を反映するには md タブをリロードしてください」の注記を表示 | — |
| F2-6 | popup（拡張アイコン）を開いて既存 UI が壊れていないこと | popup が従来どおり動作（`Assets` 未定義エラーが出ない） |

### F3. 注入の実装

| # | タスク | DoD |
|---|---|---|
| F3-1 | `background/inject.js` の `args` に `assets` を追加 | — |
| F3-2 | 同 scripts 配列に `state.assets.enable && '/content/assets.js'` を追加（`content/index.js` `content/scroll.js` より**後ろ**） | 無効時はファイルが注入されない |
| F3-3 | `content/assets.js`: CSS の `<link>` を `documentElement` に append | DevTools Network に CSS が 200 で出る |
| F3-4 | 同: `#_html` 出現後に JS の `<script>` を append | Console に注入ログが出る |
| F3-5 | 同: `localonly` && 非 `file:` のスキップとフォールバック | `https://` の md を開いても通常表示。Console に info が 1 行 |
| F3-6 | 同: `MutationObserver` で `md:rendered` を発火（rAF で束ねる） | autoreload 有効時、md を保存し直すとイベントが 1 回発火する |
| F3-7 | カスケード検証 | Styles ペインで注入規則に打ち消し線が出ない（`!important` なしで勝つ） |

### F4. 日本語向けアセットと未解決事項の検証

| # | タスク | DoD |
|---|---|---|
| F4-1 | 仕様書 §3.1 の CSS を `.markdown-body` → `#_html` 基点に書き換えて適用 | 行間 1.9 / 字間 .04em / `palt` / `line-break: strict` が効く |
| F4-2 | 行長の調整（`#_html { max-width: 46em !important }`）と popup の Width 設定との整合 | 全角 40〜45 字。`_width-*` に負けない（§1.2 の例外） |
| F4-3 | **`cjk` × `breaks` の実機検証（仕様書 §5.5 の残件）** | 両者の組合せ 4 通りの出力を記録し、採用する組合せを決定する |
| F4-4 | 仕様書 §3.3 の句点改行 JS を `md:rendered` 購読型に書き換え。`<br>` 版ではなく `span.ku` 版を採用 | 段落だけに適用され、`li` / `code` / `pre` は無変化。autoreload 後も再適用される |
| F4-5 | 同梱サンプルとして `assets/` に置くか、リポジトリ外の dotfiles に置くかを決定（仕様書 T10） | 判断と理由を README に記載 |

### F5. ドキュメントと仕上げ

| # | タスク | DoD |
|---|---|---|
| F5-1 | README に User Assets の節を追加（ファイル URL 許可トグル、パス書式、リモートでは効かない旨） | 仕様書 T11 充足 |
| F5-2 | `CLAUDE.md` に User Assets の設計メモ（挿入先が documentElement である理由、`md:rendered` 契約）を追記 | — |
| F5-3 | 本計画書の各タスクにチェックを入れ、実測と差異があれば追記 | — |
| F5-4 | upstream 追従方針の記録（§7） | — |

### 3.6 依存関係

```
F0 ──▶ F1 ──▶ F2
        └────▶ F3 ──▶ F4 ──▶ F5
```

F2（UI）と F3（注入）は F1 完了後に並行可能。F3 は F2 を待たずに
service worker コンソールから設定を直接書き込めば単体で検証できる。

### 3.7 仕様書 §2.3 タスクとの対応

| 仕様書 | 本計画 | 備考 |
|---|---|---|
| T1 ビルド確認 | F0-1〜F0-2 | |
| T2 `content/` 読解 | **完了**（§1.1〜1.3） | 実施済み |
| T3 Shadow DOM 確認 | **完了**（§1.1） | 未使用と確定 |
| T4 options UI | F2-1〜F2-5 | |
| T5 storage 保存 | F1-1〜F1-4 | **migrations 対応を追加**（仕様書に記載なし） |
| T6 注入ロジック | F3-1〜F3-6 | |
| T7 カスケード検証 | F3-7 | |
| T8 autoreload 検証 | F3-6 + F4-4 | `md:rendered` 方式で解決 |
| T9 `file://` 以外の無効化 | F3-5 | |
| T10 日本語 CSS の同梱判断 | F4-5 | |
| T11 README | F5-1 | |
| — | F4-3 | **新規**（仕様書 §5.5 の残件をタスク化） |
| — | F2-6 | **新規**（popup 回帰確認） |

---

## 4. 検証計画

### 4.1 機能チェックリスト（仕様書 §4.1 を踏襲・拡張）

1. `chrome://extensions` で「ファイルの URL へのアクセスを許可する」が ON
2. 検証用 `.md`（見出し・表・コードブロック・箇条書き・引用・長い日本語段落）を開く
3. DevTools Console に注入ログが出る
4. Network タブで指定した CSS / JS が 200 で読まれている
5. Styles ペインで注入規則に打ち消し線が出ていない
6. CSS を編集 → `Ctrl+Shift+R` で反映される
7. GitHub.com の README を開いて**見た目が変わっていない**
8. `https://` 上の md を開いてエラーではなく通常表示にフォールバックする
9. **（追加）** autoreload を ON にして md を保存 → 再レンダリング後も JS の加工が残る
10. **（追加）** popup からテーマを切り替えても注入 CSS が生き残る
11. **（追加）** User Assets を Disable にして md を開き、`content/assets.js` が注入されていない
12. **（追加）** 存在しないパスを指定 → Network に 404 が出るがページは壊れない

### 4.2 回帰確認（既存機能を壊していないこと）

`content/` と `background/` の共有 state に触れるため、以下を毎フェーズ末に確認する。

| 対象 | 確認内容 |
|---|---|
| popup | 拡張アイコンから開き、テーマ / 幅 / Compiler / Content の各操作が従来どおり効く |
| Origins タブ | オリジンの追加・削除・RegExp 編集が動く |
| Custom テーマ | 既存の 8KB カスタムテーマ機構が従来どおり動く（User Assets と独立） |
| 既存プロファイル | 設定を持った状態で拡張を再読み込みしても例外が出ない（migrations の検証） |
| Content 各機能 | toc / mermaid / mathjax / syntax / emoji / raw 表示が動く |
| スクロール位置 | 再訪時のスクロール位置復元、アンカーリンク遷移 |

### 4.3 切り分け

仕様書 §4.2 の表をそのまま用いる。追加で:

| 症状 | 原因 | 対処 |
|---|---|---|
| autoreload 後に JS 加工が消える | `md:rendered` を購読していない | ユーザー JS 側を購読型に書き換える |
| `md:rendered` が連打される | rAF での束ねが効いていない | `content/assets.js` の debounce を確認 |
| options で保存しても反映しない | md タブをリロードしていない | 仕様。UI 注記のとおり |
| 幅の指定が効かない | `._width-*` の `!important` に負けている | `#_html` + `!important` にする（§1.2） |

---

## 5. リスクと対応

| # | リスク | 影響 | 対応 |
|---|---|---|---|
| R1 | `build/package.sh` が upstream の依存取得に失敗する（ネットワーク / パッケージ消失） | 着手できない | F0 を最初に実施して早期に判明させる。失敗時は仕様書 §3.4 の案 B（独立拡張 15 行）に退避 |
| R2 | Mithril の再描画が注入ノードと干渉する | 表示崩れ | 挿入先を `documentElement` に限定（§1.2）。body には触らない |
| R3 | `cjk` × `breaks` が両立せず「一文一行」運用が成立しない | 執筆ワークフローの見直し | F4-3 で早期検証。代替は句点改行 JS（§1.6） |
| R4 | upstream が更新され追従コストが発生 | 保守負荷 | 変更を 3 ファイル + 新規 2 ファイルに閉じ込め、manifest を変更しない設計にしてコンフリクト面を最小化（§7） |
| R5 | `file:///` パスをユーザーが誤入力しても拡張側で検知できない | 「効かない」の原因究明が困難 | Network 404 を切り分け表に明記。Console にログを出す |
| R6 | JS 注入を持つため Web Store 配布不可 | 自動更新なし | 想定済み（仕様書 1.3-5）。手動更新手順を README に記載 |

---

## 6. スコープ外

仕様書 §2.4 を踏襲する:

- Chrome Web Store への公開
- Shadow DOM 化
- リモート md へのローカル CSS 適用（原理的に不可能）
- markdown-it プラグインの追加
- CSS/JS のエディタ内蔵
- 複数プロファイル / サイトごとの出し分け

本計画で追加する除外:

- **Firefox 対応** — `manifest.firefox.json` は変更しない。Firefox は `file:///` の扱いが Chrome と異なり
  （`firefox.md` 参照）、そもそも md を `text/plain` で配信する回避策が必要。用途は Chrome での閲覧に限る
- **リモートの `http(s)://` からのアセット読み込み** — `localonly: false` でも動作はするが、
  推奨も検証もしない。`localhost` 配信は検証対象に含めない
- **アセットの順序制御 UI** — 配列の並び順＝注入順とし、並べ替え UI は作らない

---

## 7. upstream 追従方針

自動更新が止まるため（仕様書 §1.1）、追従は手動で行う。コンフリクトを最小化する設計上の約束:

1. **manifest を変更しない** — バージョン以外は upstream のまま
2. **`background/` に新規ファイルを作らない** — 2 つの manifest の同期作業を発生させない
3. 既存ファイルへの変更は**追記のみ**に留める（既存行の書き換えを避ける）
   - `storage.js`: `defaults` に 1 キー、`migrations` に 1 ブロック
   - `messages.js`: else-if を 2 本、末尾付近に
   - `inject.js`: 配列に 1 要素、`args` に 1 キー
   - `popup/index.js`: 末尾 else に 1 行、`options()` の row 末尾に 1 要素
4. **新規ロジックは新規ファイルに置く** — `content/assets.js`, `options/assets.js`
5. 追従手順: upstream を fetch → `git rebase` または `merge` → §4.2 の回帰確認を実行 → ビルドし直す

---

## 付録 A. 参照した実装箇所

| 事実 | 参照 |
|---|---|
| Mithril を body に mount / Shadow DOM 不使用 | `content/index.js:139` |
| 本文ラッパーのクラス決定 | `content/index.js:174-186` |
| テーマ link を body の子として生成 | `content/index.js:160-165` |
| `insertCSS` によるベース CSS 注入 | `background/inject.js:22-28` |
| content script の注入配列 | `background/inject.js:30-42` |
| `reload` メッセージで完全リロード | `content/index.js:57` |
| autoreload の 1 秒ポーリング | `content/autoreload.js` |
| `#_html` の visibility 制御 | `content/index.css:16`, `content/scroll.js:135` |
| `._width-*` の `!important` | `content/index.css:90-120` |
| 設定の既定値 | `background/storage.js:36-74` |
| マイグレーション | `background/storage.js:88-196` |
| `custom.get` / `custom.set` の実装パターン | `background/messages.js:148-158` |
| Settings ペインの構造 | `popup/index.js:308-406` |
| `Settings()` / `Custom()` の生成箇所 | `popup/index.js:415-424` |
| ナビの `.m-settings` 開閉 | `options/index.js:12-31` |
| `markdown-it-cjk-breaks` の条件付き適用 | `background/compilers/markdown-it.js:53` |

---

## 付録 B. 実装記録（`feature/user-assets`）

### B.1 タスクの進捗

| タスク | 状態 | 備考 |
|---|---|---|
| F0-1 ビルド | ✅ | `themes/`（30 件）・`vendor/`・`manifest.json` 生成済。ただし B.2-1, B.2-2 の問題あり |
| F0-2〜F0-4 拡張の読み込みと検証 md | ⏳ **未** | `chrome://extensions` の操作が必要（自動化不可） |
| F1 設定の永続化 | ✅ | `storage.js`（defaults + migrations）、`messages.js`（`assets.get` / `assets.set`） |
| F2 options UI | ✅ | `options/assets.js` 新規、`index.html` / `popup/index.js` / `index.css` に接続 |
| F3 注入 | ✅ | `content/assets.js` 新規、`inject.js` に 2 行 |
| F4-1, F4-2, F4-4 日本語アセット | ✅ | `examples/japanese-typography.css`, `examples/sentence-line-breaks.js` |
| F4-3 `cjk` × `breaks` 検証 | ✅ | §1.6 に結果。`vendor/markdown-it.min.js` を Node で読み、compile() を再現して比較 |
| F4-5 同梱場所の判断 | ✅ | B.2-3 |
| F5-1 README | ✅ | User Assets 節を追加 |
| F5-2 CLAUDE.md | ✅ | 設計上の 2 つの不変条件を記載 |
| §4.1 機能チェック / §4.2 回帰確認 | ⏳ **未** | 実機検証が必要 |

構文チェック（`node --check`）は変更した全 JS で通過済み。

### B.2 計画からの逸脱

1. **`build/mdc` を node-sass から dart-sass に変更**（計画外の修正）
   `node-sass@9.0.0` は libsass をネイティブビルドするため、Node 24 かつ Visual C++ ビルドツール未導入の環境では
   `npm i` ごと失敗する。しかも `build/mdc/build.sh` は `set -e` を持たないため**エラーにならず**、
   `vendor/mdc.min.js` が **0 バイト**で生成されていた（= popup と options ページの MDC が完全に死ぬ）。
   `build/mdc/package.json` の依存を `sass 1.77.8` に、`build.sh` を `npx sass --load-path=node_modules/` に変更。
   これで `mdc.min.js`（55KB）と `mdc.min.css`（47KB）が正常に生成される。
   本機能とは無関係な upstream 側の環境問題だが、F2 の検証がこれに依存するため先に修正した。

2. **`markdown-viewer.zip` は生成されない** — `zip` コマンドが PATH にない。
   Load unpacked での動作には不要（`manifest.json` のコピーは zip 手順より前に完了している）。
   配布物が必要になった時点で `zip` を導入する。

3. **サンプルの置き場所を `assets/` から `examples/` に変更**（§2.5 からの変更）
   機能名（User Assets）とディレクトリ名が同じだと、拡張が読み込む場所だと誤解される。
   実際にはユーザーが自分の Git 管理下にコピーして使う参考実装であり、`build/package.sh` の
   パッケージ対象にも含まれない。

4. **句点の後は `span.ku`（半角アキ）ではなく `<br>`（改行）にした**（§2.4 / F4-4 からの変更・利用者の指示）
   仕様書 §3.3 が懸念していた「短冊状になって読みにくい」問題は、以下の抑制ルールで回避している。

   | ルール | 実装 |
   |---|---|
   | 対象は段落・リスト項目・表のセル（`p` / `li` / `td` / `th`） | `BLOCKS` |
   | 入れ子のブロックは内側の番で処理する（`li > p` を二重に歩かない） | `accept()` が `BLOCKS` も REJECT |
   | `code` / `pre` / `kbd` / `samp` の中は対象外 | `SKIP` |
   | **括弧の中では改行しない**（`「」『』（）()【】〈〉《》〔〕［］`、入れ子も可） | `depths()` で深さを数え、深さ 0 の句点のみ改行 |
   | 「。」の直後が閉じ括弧類・読点なら改行しない | `RE` の否定先読み |
   | ブロック末尾の「。」では改行しない | `redundant()` |
   | 直後に既に `<br>` や block 要素がある場合は改行しない | `redundant()` + `BREAKS` |

   末尾判定は挿入後に実 DOM の隣接ノードを見て行う（`following` / `redundant`）。
   `<strong>` などインライン要素の内側でブロック末に来るケースを拾うため、親をたどって後続を探している。
   括弧の深さはインライン要素をまたぐ（`「<strong>文。</strong>」`）ため、ブロック単位で
   テキストノードを連結してから数えている。

5. **MutationObserver の監視対象を `#_html` ではなく `body` にした**（§2.4 からの変更）
   raw 表示に切り替えると `#_html` が `#_markdown` に差し替わり、`#_html` を直接監視していると
   監視対象が DOM から外れて二度と発火しなくなる。`body` の `childList` + `subtree` なら両方を拾える。
   併せて、ユーザー JS 自身の DOM 変更で再発火する無限ループを避けるため、
   **イベント発火中は observer を disconnect する**（`content/assets.js` の `notify`）。
   サンプル `examples/sentence-line-breaks.js` 側も `dataset.ku` で冪等にしてある。

6. **サンプル CSS の `max-width` を `auto` 時限定にした**（§1.2 / F4-2 の修正）
   当初は `html body #_html { max-width: 46em !important }` としていたが、これだと
   **popup の Content Width（auto / full / wide / ...）を変えても幅が変わらない**。
   `._width-*` は `width: ... !important` を持つものの、`max-width` が `!important` 付きで
   後から当たるため常にこちらが勝ってしまうため。

   `html body #_html:not([class*="_width-"]) { max-width: 46em; }` に変更した。
   `_width-*` クラスが付くのは Content Width が `auto` 以外のときだけなので、
   - `auto`  → このルールが効き、日本語向けの行長（全角 40〜45 字）に絞られる
   - それ以外 → ルール自体が当たらず、拡張側の幅設定がそのまま効く
   となり、両者が競合しなくなる。`!important` も不要になった。

7. **サンプルのファイル名を用途が分かる名前に変更**（利用者の指示）
   `examples/md.css` → `examples/japanese-typography.css`
   `examples/md.js` → `examples/sentence-line-breaks.js`
   併せて両ファイルのコメントを日本語の詳細な解説に書き換えた（利用者が読んで編集する
   前提のサンプルのため。拡張本体のコードは従来どおり英語コメントのまま）。

### B.2.5 実機検証で判明した仕様書の誤り（重要）

**仕様書 §1.3-3「`file://` ページから `file://` サブリソース（stylesheet / script）は読み込める」は
script については誤り。**

実機で以下が出た:

```
Loading the script 'file:///D:/.../examples/sentence-line-breaks.js' violates the following Content Security Policy
directive: "script-src 'self' 'wasm-unsafe-eval' 'inline-speculation-rules'
http://localhost:* http://127.0.0.1:* chrome-extension://<id>/"
```

これは MV3 拡張の既定 CSP（`extension_pages`）そのものであり、**content script の isolated world から
生成した `<script>` 要素は「拡張由来」と見なされて拡張の CSP が適用される**ことを意味する。
ページ（`file://`）自体には CSP がないにもかかわらずブロックされる。
`<link>`（stylesheet）はこの制限を受けず、CSS 側は問題なく適用されていた。

**対処**: スクリプトの挿入をページ world に移した。

- `content/assets.js` は `#_html` 出現後に `{message: 'assets.scripts', urls}` を送るだけにする
- `background/messages.js` が `chrome.scripting.executeScript({world: 'MAIN', args, func})` で
  ページ world に `<script src="file:///...">` を append する。ページ world ではページの CSP（= なし）が
  適用されるため通る
- これは既存の `prism` / `mathjax` ハンドラ（同じく `executeScript` で追加リソースを注入する）と同じ形

**副作用**: ユーザー JS はページ world で動くため `chrome.*` を使えない。
DOM 加工が用途なので実害はなく、styler の挙動とも一致する。
`md:rendered` は `document` 上の DOM イベントなので world をまたいで届く（検証済みの前提）。

> 参考: 仕様書 §1.3-1「MV3 の `fetch()` は `file:` スキームに非対応」も正確ではない。
> `background/xhr.js` は autoreload で `file://` を `fetch()` しており、
> `host_permissions: file:///*` があれば service worker から読める。
> 本計画は「拡張はファイルを読まない」方針を維持するため、この事実は利用していない。

### B.3 実機検証の手順（次にやること）

1. `chrome://extensions` → デベロッパーモード ON → 「パッケージ化されていない拡張機能を読み込む」で
   `D:\Projects\GitHub\markdown-viewer` を指定
2. 同ページで **「ファイルの URL へのアクセスを許可する」を ON**
3. 拡張アイコン → Advanced Options → Settings → User Assets
   - Enable を ON
   - CSS paths に `D:\Projects\GitHub\markdown-viewer\examples\japanese-typography.css`
     （Windows パスのまま貼って正規化を確認）
   - JS paths に `D:\Projects\GitHub\markdown-viewer\examples\sentence-line-breaks.js`
4. 日本語の `.md` を開いてリロードし、§4.1 のチェックリスト 1〜12 を実施
5. §4.2 の回帰確認を実施
6. popup の Compiler タブで `cjk` を ON、`breaks` を OFF にする（§1.6 の推奨構成）
