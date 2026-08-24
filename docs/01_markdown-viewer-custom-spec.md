---
title: markdown-viewer カスタムビルド 開発仕様
subtitle: simov/markdown-viewer をベースに Styler 相当のローカル CSS/JS 注入を統合する
version: 1.0
date: 2026-08-24
audience: AI coding agent
status: 調査完了 / 実装未着手
---

# markdown-viewer カスタムビルド 開発仕様

## 0. この文書について

### 0.1 目的

AI エージェントが生成した日本語 Markdown ファイルを Google Chrome で快適に閲覧するため、
[simov/markdown-viewer](https://github.com/simov/markdown-viewer) をフォークし、
[simov/styler](https://github.com/simov/styler) 相当の「ローカルファイルの CSS / JS を注入する機能」を統合する。

### 0.2 この文書の使い方（エージェント向け指示）

- **セクション 1（調査済み事実）は検証済みの前提として扱うこと。** 再調査は不要。
- **セクション 5（未検証事項）は実装前に必ず自分で検証すること。** 推測で実装を進めてはならない。
- セクション 3 のコードは動作確認の取れた参照実装であり、そのまま流用してよい。
- 仕様上の判断に迷った場合はセクション 2.4「やらないこと」を優先し、スコープを広げないこと。

### 0.3 最終的な達成目標

| # | 要件 | 現状の障害 |
|---|---|---|
| R1 | GitHub 風のレンダリングを維持する | 達成済み（GITHUB テーマ） |
| R2 | 任意サイズのローカル CSS を適用する | カスタムテーマは最小化後 8KB 上限 |
| R3 | 任意のローカル JS でレンダリング後 DOM を加工する | 本体に機能なし |
| R4 | Markdown ファイル自体は一切変更しない | `<link>` 埋め込み方式だとファイルを汚す |
| R5 | CSS / JS は Git 管理下に置き、拡張ディレクトリから独立させる | - |
| R6 | 日本語の可読性（行間・字間・行長）を確保する | 全テーマが欧文前提 |

---

## 1. 調査済み事実

### 1.1 simov/markdown-viewer

| 項目 | 内容 |
|---|---|
| リポジトリ | `https://github.com/simov/markdown-viewer` |
| ライセンス | MIT（フォーク・改変自由） |
| Manifest | v3 |
| 最新リリース | 5.3（2024-04-30） |
| ディレクトリ | `background/` `build/` `content/` `icons/` `options/` `popup/` |
| ビルド | `sh build/package.sh chrome`（`firefox` も可） |
| 言語構成 | JavaScript 65.7% / CSS 22.6% / Shell 8.8% / HTML 2.6% |

**パーサ**: markdown-it, marked, remark を切り替え可能。

**テーマ**: cleanrmd 由来の 30 種 + github-markdown-css。

```
almond, awsm.css, axist, bamboo, bullframe, holiday, kacit, latex.css,
markdown-splendor, markdown-retro, markdown-air, markdown-modest, marx,
minicss, new.css, no-class, picocss, sakura, sakura-vader, semantic,
simplecss, style-sans, style-serif, stylize, superstylin, tacit, vanilla,
water, water-dark, writ
+ github, github-dark
```

**幅オプション**（全テーマ共通）:

| 値 | 幅 |
|---|---|
| `auto` | 画面サイズに応じて自動。`github` / `github-dark` では GitHub の README と同一の固定幅＋枠線 |
| `full` | 100% |
| `wide` | 1400px |
| `large` | 1200px |
| `medium` | 992px |
| `small` | 768px |
| `tiny` | 576px |

**カスタムテーマ**:
- Advanced Options → Settings → Content Theme に `CUSTOM` を選択してアップロード
- **アップロード時に自動で最小化され、上限は 8KB**
- `CUSTOM` は既存テーマを**置換**する（重ねがけではない）
- 開発時は md 文書に `<link rel="stylesheet" type="text/css" href="file:///home/me/custom-theme.css">` を書く方法が公式に案内されている

**Compiler オプション**（`html` と `linkify` 以外はすべて既定 `false`）:

| オプション | 既定 | 説明 |
|---|---|---|
| `abbr` | false | 略語 `*[word]: Text` → `<abbr>` |
| `attr` | false | 波括弧 `{}` によるカスタム属性 |
| `breaks` | false | 段落内の `\n` を `<br>` に変換 |
| **`cjk`** | false | **東アジア文字間の改行を抑制** |
| `deflist` | false | 定義リスト `<dl>` |
| `footnote` | false | 脚注 `[^1]` |
| `html` | **true** | ソース内の HTML タグを有効化 |
| `ins` | false | `++a++` → `<ins>` |
| `linkify` | **true** | URL 風テキストの自動リンク化 |
| `mark` | false | `==a==` → `<mark>` |
| `sub` / `sup` | false | 下付き / 上付き |
| `tasklists` | false | `- [x]` |
| `typographer` | false | 言語中立な記号置換と引用符の整形 |
| `xhtmlOut` | false | 単一タグを `/` で閉じる |

**Content オプション**:

| オプション | 既定 | 説明 |
|---|---|---|
| `autoreload` | false | ファイル変更時の自動リロード |
| `emoji` | false | `:shortname:` → EmojiOne 画像 |
| `mathjax` | false | MathJax 数式 |
| `mermaid` | false | Mermaid 図（`mmd` / `mermaid` フェンス） |
| `syntax` | **true** | Prism によるコードハイライト |
| `toc` | false | 見出しからの目次生成 |

**autoreload の挙動**: 有効時、`file:///` URL および localhost（IPv4 `127.0.0.1` / IPv6 `::1`）に解決されるホスト上の md ファイルに対し、**1 秒ごとに GET リクエスト**を送る。

**パスマッチング既定正規表現**:
```
\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)(?:#.*|\?.*)?$
```

**オリジンの優先順位**（具体的なものから順にマッチ）:
```
1. https://raw.githubusercontent.com
2. https://*.githubusercontent.com
3. *://raw.githubusercontent.com
4. *://*.githubusercontent.com
5. *://*
```

**重要**: 手動インストール（`.crx` / `.zip` / `Load unpacked`）した場合、**自動更新は行われない**。フォーク運用では upstream の追従を自分で行う必要がある。

### 1.2 simov/styler

markdown-viewer と同一作者による、CSS / JS 注入専用の拡張。

**manifest.json（全文）**:
```json
{
  "manifest_version": 3,
  "name": "Styler",
  "version": "2.0",
  "description": "Inject styles and scripts into pages",
  "background": { "service_worker": "background/index.js" },
  "icons": { "16": "images/icon16.png", "48": "images/icon48.png", "128": "images/icon128.png" },
  "permissions": ["scripting"],
  "host_permissions": ["<all_urls>"]
}
```

**設定項目**（`sites/config.json`）:

| オプション | 既定 | 説明 |
|---|---|---|
| `enable` | false | この設定ブロックの有効/無効 |
| `domain` | [] | マッチするドメインのリスト。`["*"]` で全ドメイン |
| `ignore` | [] | 除外するドメインのリスト |
| `inject` | [] | 注入するファイルのリスト |
| `folder` | '' | ファイルの場所。省略時は `sites` |

**ディレクトリ構成**:
```
sites/
├── config.json
├── global-font.css
├── github/
│   ├── fixes.css
│   └── dark-theme.css
└── youtube/
    ├── ads.js
    └── youtube.css
```

- 設定のデータ構造を変更するたびに `chrome://extensions` から拡張のリロードが必要
- **注入ファイルは拡張ディレクトリ配下に置く必要がある**（任意のパスは指定できない）
- **マッチングはドメインベース。`file:///` で発火するかは未検証**（→ 5.1）

### 1.3 Chrome 拡張の制約（実装に直結する重要事項）

これらは回避不能な制約であり、設計はこれらを前提にすること。

1. **拡張はディスク上の任意パスを直接読めない。**
   `fs.readFile()` 相当の API は存在せず、MV3 の `fetch()` は `file:` スキームに非対応。
   → ローカルファイルを使う手段は次の 2 つのみ:
   - **(a)** 拡張ディレクトリ配下に置く（実体は symlink で外部に逃がす）
   - **(b)** `file://` ページに `<link>` / `<script>` を注入し、**ページ自身に読ませる**

2. **`file://` へのアクセスには拡張ごとの明示的な許可が必要。**
   `host_permissions: ["<all_urls>"]` では不十分で、`chrome://extensions` の
   「ファイルの URL へのアクセスを許可する」トグルを拡張ごとに ON にする必要がある。

3. **`file://` ページから `file://` サブリソース（stylesheet / script）は読み込める。**
   制限されるのは `fetch` / XHR であり、`<link>` / `<script>` によるサブリソース読み込みは通る。
   これが上記 (b) が成立する根拠。

4. **`https://` ページから `file://` は読み込めない。**
   → リモートの md ファイルにローカル CSS を適用することは原理的に不可能。

5. **Chrome Web Store はユーザー提供コードの実行を制限している。**
   CSS はデータ扱いで可、JS はコード扱いで不可。
   → JS 注入機能を持つ本ビルドは **Web Store 配布不可**。開発者モードでの運用が前提。

6. **カスケード順**: 拡張が注入したスタイル同士は、同一詳細度なら後から入ったほうが勝つ。
   `document_start` で注入すると、後からテーマ CSS を差し込む content script に負ける。
   → 対策は `html body` の前置による詳細度上げ、`run_at: document_idle`、または `!important`。

### 1.4 日本語可読性の要件

全テーマが欧文前提の設計であり、日本語では以下の調整が必須。**テーマ選択よりこちらの影響が支配的**。

| プロパティ | 推奨値 | 理由 |
|---|---|---|
| `line-height` | 1.85 〜 1.9 | 欧文基準の 1.5 前後では詰まって見える |
| `letter-spacing` | 0.03 〜 0.05em | 0.06em を超えると語のまとまりが崩れ逆効果 |
| `font-feature-settings` | `"palt" 1` | 約物のツメ |
| `line-break` | `strict` | 禁則処理 |
| 行長 | 全角 40〜45 字（`46em` 相当 / 幅 `small`〜`medium`） | 視線の戻り先を見失わないため |
| `overflow-wrap` | `anywhere` | 長い URL の突き抜け防止 |

**フォントスタック**: 欧文専用フォントを名指ししないこと。GitHub のシステムフォントスタックは
Windows で游ゴシック/メイリオ、macOS でヒラギノに素直に落ちるため和欧混植が破綻しない。

**避けるべきテーマ**（本文にセリフ体・等幅を指定しており、日本語が明朝/Courier 代替に落ちる）:
`latex.css`, `markdown-retro`, `markdown-splendor`, `writ`, `style-serif`, `no-class`

**推奨ベーステーマ**: `github` / `github-dark`
理由は (1) フォントフォールバックが日本語に強い、(2) 表・コードブロック・引用・タスクリストが
すべて組まれている、(3) 見慣れており認知負荷が低い。

**スコープ上の注意**: GitHub.com 自身が `.markdown-body` クラスを使用している。
全ドメインに CSS を注入する設計にすると GitHub の README の見た目まで変わる。
→ 注入対象は `file://` かつ md 拡張子に限定すること。

---

## 2. 実装方針

### 2.1 アーキテクチャ選択肢の評価

| 案 | 内容 | CSS | JS | md 無改変 | 保守性 | 判定 |
|---|---|---|---|---|---|---|
| A | Stylus | ○ | × | ○ | ○ | UI が煩雑。JS 不可 |
| B | 独立した最小拡張（15行） | ○ | ○ | ○ | ◎ | 有力な代替案 |
| C | styler をそのまま利用 | ○ | ○ | ○ | ○ | `file://` 対応が未検証 |
| D | markdown-viewer にフォーク統合 | ○ | ○ | ○ | △ | **採用**（設定が 1 箇所に集約） |

**採用理由**: 設定 UI・テーマ・注入設定が 1 つの拡張に集約され、md 閲覧という単一目的に対して
拡張を 2 つ入れる必要がなくなる。
**受容するコスト**: upstream 追従を自分で行う必要がある（自動更新が止まる）。

### 2.2 推奨実装

**基本方針: 拡張はファイルを読まない。パスを注入するだけにする。**

これにより (a) 8KB 制限を回避、(b) CSS/JS の実体を Git 管理下に置ける、
(c) ブラウザキャッシュ規則が効くため `Ctrl+Shift+R` で即反映、という 3 つの利点が同時に得られる。

**設定 UI（Advanced Options に「User Assets」セクションを追加）**:

```
User Assets
  [x] Enable
  CSS paths (改行区切り)
    file:///C:/Users/xxx/dotfiles/md/md.css
  JS paths (改行区切り)
    file:///C:/Users/xxx/dotfiles/md/md.js
  [x] Local files only (file:// のみで有効)
```

- 保存先は `chrome.storage.sync`（既存の設定同期の仕組みに乗せる）
- パスのバリデーションは行うが、存在確認は不要（拡張から読めないため）

**注入ロジック**:

```
1. content script がテーマ CSS の適用とレンダリングを完了する
2. その「後」で <link> / <script> を document に append する
3. 順序を保証することでカスケードで確実に勝つ（!important 不要）
4. location.protocol !== 'file:' の場合は注入をスキップし、
   options 画面に「リモートではローカルアセットを適用できません」と表示
```

**autoreload との共存**: autoreload は 1 秒ごとに GET し、変更検知時に再レンダリングする。
再レンダリング後に注入した `<link>` / `<script>` が失われないか、
失われる場合は再注入されるかを必ず確認すること（→ 5.4）。

### 2.3 実装タスク

- [ ] T1. fork / clone し、`sh build/package.sh chrome` でビルドが通ることを確認
- [ ] T2. `content/` を読み、テーマ CSS の適用箇所と DOM 構造（ラッパークラス名）を特定
- [ ] T3. Shadow DOM を使用していないことを確認（→ 5.2）
- [ ] T4. `options/` に User Assets セクションの UI を追加
- [ ] T5. `chrome.storage.sync` への保存・読み出しを既存パターンに合わせて実装
- [ ] T6. content script に注入ロジックを追加（テーマ適用後に append）
- [ ] T7. カスケード順を DevTools の Styles ペインで検証（打ち消し線が出ないこと）
- [ ] T8. autoreload 有効時の再注入を検証
- [ ] T9. `file://` 以外での無効化とフォールバック表示
- [ ] T10. 日本語デフォルト CSS を同梱テーマとして追加するか判断（セクション 3.1 を流用）
- [ ] T11. README にセットアップ手順（ファイル URL 許可トグルを含む）を記載

### 2.4 やらないこと（スコープ外）

- **Chrome Web Store への公開** — JS 注入があるため審査を通らない前提
- **Shadow DOM 化** — 外部からの CSS 注入が不可能になる
- **リモート md へのローカル CSS 適用** — 原理的に不可能（1.3-4）
- **markdown-it プラグインの追加** — レンダリング後 DOM 加工で足りる範囲は JS 側で行う
- **CSS/JS のエディタ内蔵** — 外部エディタで編集する前提。パス参照のみ
- **複数プロファイル / サイトごとの出し分け** — styler の `domain` 相当は不要。用途は md 閲覧のみ

---

## 3. 参照実装（検証済みコード）

### 3.1 日本語向け CSS（`md.css`）

GITHUB テーマを土台に、日本語で不足する部分のみを補う。

```css
/* ---- 本文タイポグラフィ ---- */
html body .markdown-body {
  font-family: "BIZ UDPGothic", "Yu Gothic UI", "Hiragino Sans",
               "Noto Sans JP", sans-serif !important;
  line-height: 1.9 !important;
  letter-spacing: .04em;
  font-feature-settings: "palt" 1;
  line-break: strict;
  overflow-wrap: anywhere;
}

/* ---- 見出し ---- */
.markdown-body h1,
.markdown-body h2,
.markdown-body h3 {
  line-height: 1.45 !important;
  letter-spacing: .02em;
}
.markdown-body h2 { margin-top: 2.6em; padding-bottom: .4em; }
.markdown-body h3 { margin-top: 2em; }

/* ---- リスト・表 ---- */
.markdown-body li { margin-block: .4em; }
.markdown-body li > ul,
.markdown-body li > ol { margin-block: .4em; }
.markdown-body table { font-size: .92em; }
.markdown-body th,
.markdown-body td { padding: .55em .9em; }

/* ---- コード ---- */
.markdown-body pre { line-height: 1.6 !important; }
.markdown-body pre code {
  font-family: "Cascadia Code", "BIZ UDGothic", Consolas, monospace;
  letter-spacing: 0;
}
.markdown-body :not(pre) > code { font-size: .9em; }

/* ---- ダークモード ---- */
@media (prefers-color-scheme: dark) {
  .markdown-body { letter-spacing: .05em; }
}
```

**注**: `!important` は本文の 3 プロパティにのみ付与している。
統合実装で注入順序を制御できれば、これらは不要になるはず。

### 3.2 ブートストラップ JS（統合前の暫定版 `boot.js`）

styler / 独立拡張から注入する場合のスコープ制御。
**統合実装ではこのガードは拡張側の設定（Local files only）で行うため不要になる。**

```js
if (location.protocol === 'file:' &&
    /\.(md|markdown|mdown|mkd)$/i.test(decodeURIComponent(location.pathname))) {

  const CSS = 'file:///C:/Users/you/dotfiles/md/md.css';

  const link = document.createElement('link');
  link.rel  = 'stylesheet';
  link.href = CSS;
  document.documentElement.appendChild(link);

  console.log('[md] loaded');
}
```

### 3.3 句点での改行（`md.js`）

**仕様上の注意**: 全ての「。」で改行するとレイアウトが短冊状になり、
行末が不揃いになって**かえって読みにくくなる可能性がある**。
`p` のみに限定して試行し、`li` には適用しないこと。

```js
const SEL = '.markdown-body p';
const SKIP = new Set(['CODE', 'PRE', 'KBD', 'SAMP']);
// 「。」の直後が閉じ括弧類なら改行しない
const RE = /。(?![」』）\)”】〉》。、])/g;

function insertBreaks(root) {
  root.querySelectorAll(SEL).forEach(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        for (let p = n.parentElement; p && p !== el; p = p.parentElement) {
          if (SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
      RE.lastIndex = 0;
      if (!RE.test(node.data)) return;
      RE.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m;
      while ((m = RE.exec(node.data))) {
        frag.append(node.data.slice(last, m.index + 1),
                    document.createElement('br'));
        last = m.index + 1;
      }
      frag.append(node.data.slice(last));
      node.replaceWith(frag);
    });
  });
}

const target = document.querySelector('.markdown-body');
if (target) {
  insertBreaks(document);
} else {
  const ob = new MutationObserver((_, o) => {
    if (document.querySelector('.markdown-body')) {
      o.disconnect();
      insertBreaks(document);
    }
  });
  ob.observe(document.documentElement, { childList: true, subtree: true });
}
```

末尾の余分な改行を潰す CSS:
```css
.markdown-body p > br:last-child { display: none; }
```

**代替案（推奨）**: `<br>` の代わりに `class="ku"` を付けた空の `<span>` を挿入し、
`.ku { display: inline-block; width: .5em; }` とする。
文の切れ目は視認できてレイアウトは崩れない。

### 3.4 独立拡張版（案 B のフォールバック実装）

統合が難航した場合、この 15 行で同等の結果が得られる。

```json
{
  "manifest_version": 3,
  "name": "md-custom",
  "version": "1.0",
  "content_scripts": [{
    "matches": ["file:///*"],
    "include_globs": ["*.md", "*.markdown"],
    "css": ["md.css"],
    "js":  ["md.js"],
    "run_at": "document_idle"
  }]
}
```

`md.css` / `md.js` の実体は symlink で Git 管理下のディレクトリに逃がす。

---

## 4. 検証手順

### 4.1 動作確認チェックリスト

1. `chrome://extensions` で対象拡張の「ファイルの URL へのアクセスを許可する」が ON
2. 見出し・表・コードブロック・箇条書き・引用が一通り入った `.md` を開く
3. DevTools Console に注入ログが出る
4. Network タブで `md.css` / `md.js` が 200 で読まれている
5. Styles ペインで注入した規則に打ち消し線が出ていない
6. `md.css` を編集 → `Ctrl+Shift+R` で反映される
7. GitHub.com の README を開いて**見た目が変わっていない**こと（スコープ確認）
8. `https://` 上の md を開いて、エラーではなく通常表示にフォールバックすること

### 4.2 効かないときの切り分け

| 症状 | 原因 | 対処 |
|---|---|---|
| Console に何も出ない | ファイル URL 許可が OFF / マッチング不発 | トグル確認、URL パターン確認 |
| ログは出るが見た目が変わらない | パス誤り | Network タブで 404 を確認 |
| CSS は読まれているが効かない | カスケード負け | Styles ペインの打ち消し線を確認。詳細度を上げる |
| セレクタが Styles ペインに出ない | クラス名が違う | DevTools で実際のラッパー構造を確認 |
| GitHub.com の表示が変わった | スコープ漏れ | `file:` プロトコル判定を追加 |

---

## 5. 未検証事項（実装前に必ず検証すること）

### 5.1 styler の `domain` マッチングは `file:///` を通すか

`background/index.js` を読むこと。URL からホスト名を抽出して照合している場合、
`file://` URL のホスト名は空文字列になるため素通りする可能性が高い。
**統合実装ではこの部分を流用せず、プロトコル判定を独自に実装すること。**

### 5.2 markdown-viewer は Shadow DOM を使っているか

README がテーマ開発時の `<link>` 埋め込みを案内していることから light DOM と推測されるが、
実物で `#shadow-root` が挟まっていないことを DevTools で確認すること。
Shadow DOM だった場合、外部注入は不可能となり設計の全面見直しが必要。

### 5.3 テーマ CSS の注入タイミングと詳細度

`content/` を読み、テーマ CSS がどの段階でどう注入されるか（`<link>` か `<style>` か、
`document_start` か `document_idle` か）を特定すること。
これが分かれば `!important` を使わずに注入順序だけで解決できる。

### 5.4 autoreload 有効時の再注入

autoreload は 1 秒ごとに GET し、変更を検知すると再レンダリングする。
再レンダリング時に注入した `<link>` / `<script>` が除去されるかを確認し、
除去される場合は再注入フックを実装すること。

### 5.5 `cjk` と `breaks` の同時挙動

`cjk` は東アジア文字間の改行を抑制し、`breaks` は改行を `<br>` に変換する。
**両立しない可能性が高い**（`cjk` が改行を消すため `breaks` が働かない）。
エージェントに「一文一行」で出力させる運用を採る場合はこの検証が必須。

### 5.6 拡張リソースのキャッシュ挙動

案 B（独立拡張）方式で `md.css` を content_scripts に直接指定した場合、
編集後にページリロードだけで反映されるか、拡張のリロードが必要かを確認すること。
`<link href="file:///">` 注入方式ならこの問題は発生しない。

---

## 6. 参考リンク

| 対象 | URL |
|---|---|
| markdown-viewer | https://github.com/simov/markdown-viewer |
| styler | https://github.com/simov/styler |
| github-markdown-css | https://github.com/sindresorhus/github-markdown-css |
| cleanrmd（テーマ元） | https://github.com/gadenbuie/cleanrmd |
| classless CSS 一覧 | https://github.com/dbohdan/classless-css |
| markdown-it | https://github.com/markdown-it/markdown-it |
| Prism 対応言語 | https://prismjs.com/#supported-languages |
| chrome.scripting API | https://developer.chrome.com/docs/extensions/reference/api/scripting |

### 検討したが採用しなかった代替手段（記録用）

| 手段 | 不採用の理由 |
|---|---|
| Stylus | UI が煩雑。JS 不可 |
| Markdown Preview Plus | カスタム CSS パス指定は可能だがレンダリング安定性に難あり。脚注未対応 |
| Obsidian | 別 Vault 運用が必要。ブラウザで読むワークフローから外れる |
| Docsify / MkDocs Material | `localhost` 配信で制約は消えるが、閲覧のたびにサーバ起動が必要 |
| VS Code + MPE | エディタ用途としては最適だが、閲覧専用ワークフローには過剰 |
