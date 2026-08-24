/*
  ============================================================================
  markdown-viewer / User Assets サンプル - 句点で改行する
  ============================================================================

  日本語の「。」の後ろで改行を入れ、長い文章を読みやすくする。
  Markdown ファイル自体は一切変更しない（表示だけを加工する）。

  【使い方】
  1. このファイルを自分の管理下（dotfiles など）にコピーする
  2. 拡張アイコン -> Advanced Options -> Settings -> User Assets
  3. JS paths にコピー先のパスを入れる
  4. md タブをリロードする

  ---------------------------------------------------------------------------
  【動作対象】

    改行する   : 段落 <p> / リスト項目 <li> / 表のセル <td> <th>
    改行しない : コード（code / pre / kbd / samp）、括弧の中、ブロックの末尾

  ---------------------------------------------------------------------------
  【md:rendered について - このスクリプトで最も重要な点】

  拡張は本文を Mithril で描画しており、再描画のたびに #_html の中身を
  作り直す。つまり autoreload でファイルを保存したときや、テーマを
  切り替えたときに、このスクリプトが挿入した <br> は全部消える。

  そこで拡張は、本文が描き変わったことを md:rendered というイベントで
  知らせてくれる。スクリプトの注入自体は 1 回きりで、以降はこのイベントを
  受けて自分で適用し直す、という約束になっている。

      apply()                                      <- 初回
      document.addEventListener('md:rendered', apply)  <- 再描画のたび

  なお、このスクリプトはページ側の世界で動くため chrome.* は使えない
  （拡張の CSP の都合。詳しくは README の User Assets を参照）。
  ============================================================================
*/

;(() => {

  /*--------------------------------------------------------------------------
    設定
  --------------------------------------------------------------------------*/

  /*
    改行を入れる対象のブロック。

    この配列は 2 つの役割を兼ねている。
      1. 処理対象を選ぶ（下の SEL）
      2. ブロック同士の境界になる（後述の accept()）

    2 が無いと、<li> の中に <p> がある「ゆるいリスト」で、li と p の
    両方が同じテキストを処理してしまう。
    「入れ子のブロックの中身は、その内側のブロックの担当」と決めている。
  */
  var BLOCKS = ['P', 'LI', 'TD', 'TH']

  /*
    上の BLOCKS から作った CSS セレクタ。
    -> '#_html p, #_html li, #_html td, #_html th'
    リストや表の改行が邪魔なら、BLOCKS から 'LI' や 'TD', 'TH' を外す。
  */
  var SEL = BLOCKS.map((tag) => `#_html ${tag.toLowerCase()}`).join(', ')

  /*
    地の文ではないので触らない要素。
    コードの中の「。」で改行されるとコードが壊れて見える。
  */
  var SKIP = ['CODE', 'PRE', 'KBD', 'SAMP']

  /*
    「これが後ろにあるなら、もう改行されている」とみなす要素。
    ここに <br> を足すと空行になってしまうため、挿入を取りやめる。

    BLOCKS を含めているのは、<li>文。<ul>...</ul></li> のように
    次がブロック要素なら、その要素自体が改行を作るため。
  */
  var BREAKS = BLOCKS.concat([
    'BR', 'DIV', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'DL', 'DT', 'DD',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  ])

  /*
    括弧の開きと閉じ。位置を対応させる必要はなく、
    「開き括弧の集合」「閉じ括弧の集合」として使う。
  */
  var OPEN = '「『（(【〈《〔［'
  var CLOSE = '」』）)】〉》〕］'

  /*
    改行を入れる「。」を探す正規表現。

    (?!...) は否定先読み。「。」の直後が次の文字なら改行しない。
      」』）) ”】〉》  閉じ括弧類。改行すると括弧だけが次行に落ちる
      。              「。。」のような連続。二重に改行されるのを防ぐ
      、              「。、」のような並び
  */
  var RE = /。(?![」』）\)”】〉》。、])/g


  /*--------------------------------------------------------------------------
    テキストの収集
  --------------------------------------------------------------------------*/

  /*
    TreeWalker のフィルタ。el（処理中のブロック）から見て、
    そのテキストを処理してよいかを判定する。

    テキストノードから親をたどり、途中に
      - SKIP の要素があれば     -> コードなので対象外
      - BLOCKS の要素があれば   -> 内側のブロックの担当なので対象外
    のどちらかなら弾く。
  */
  var accept = (el) => (node) => {
    for (var parent = node.parentElement; parent && parent !== el; parent = parent.parentElement) {
      if (SKIP.indexOf(parent.tagName) !== -1 || BLOCKS.indexOf(parent.tagName) !== -1) {
        return NodeFilter.FILTER_REJECT
      }
    }
    return NodeFilter.FILTER_ACCEPT
  }

  /*
    ブロックの中の、処理対象となるテキストノードを文書順に集める。

    テキストノードが複数に分かれるのは、途中に <strong> や <a> などの
    インライン要素が挟まる場合。
      <p>これは<strong>太字</strong>です。</p>
      -> 'これは' / '太字' / 'です。' の 3 ノード
  */
  var texts = (el) => {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {acceptNode: accept(el)})
    var nodes = []
    while (walker.nextNode()) {
      nodes.push(walker.currentNode)
    }
    return nodes
  }


  /*--------------------------------------------------------------------------
    括弧の深さ
  --------------------------------------------------------------------------*/

  /*
    文字列の各位置が「括弧の中か」を数える。
    戻り値は文字数と同じ長さの配列で、0 なら括弧の外、1 以上なら中。

      入力  : 彼は「そうです。」と言った。
      深さ  : 0000111111111100000000000000
                      ^ ここの「。」は深さ 1 -> 改行しない
                                        ^ ここは深さ 0 -> 改行する

    閉じ括弧そのものも「中」に数えている（先に result へ入れてから
    depth を減らしている）。こうしないと 「文。」 の 」 が外扱いになる。

    入れ子（「外「内。」外。」）も深さが 2, 1 と増減するので正しく扱える。
  */
  var depths = (text) => {
    var result = []
    var depth = 0

    for (var index = 0; index < text.length; index++) {
      if (OPEN.indexOf(text[index]) !== -1) {
        depth++
      }
      result[index] = depth
      if (CLOSE.indexOf(text[index]) !== -1 && depth > 0) {
        depth--
      }
    }

    return result
  }


  /*--------------------------------------------------------------------------
    無駄な改行の判定
  --------------------------------------------------------------------------*/

  /*
    node の「次に表示されるもの」を返す。無ければ null。

    単に nextSibling を見るだけでは足りない。
      <p>これは<strong>文です。</strong></p>
    この「。」の <br> は <strong> の中に入るので、strong の中では
    次の兄弟が無い。しかし段落としては終わりなので、親をたどって
    「本当に後ろに何かあるか」を確かめる必要がある。

    空白だけのテキストノードは表示上なにも無いのと同じなので読み飛ばす。
  */
  var following = (node, el) => {
    for (var current = node; current && current !== el; current = current.parentNode) {
      for (var next = current.nextSibling; next; next = next.nextSibling) {
        if (next.nodeType === Node.ELEMENT_NODE) {
          return next
        }
        if (next.nodeType === Node.TEXT_NODE && next.data.trim()) {
          return next
        }
      }
    }
    return null
  }

  /*
    この <br> は不要か。次の 2 つの場合に true。

      1. 後ろに何も無い   -> ブロックの末尾。空行ができるだけ
      2. 後ろが BREAKS    -> 既に改行されている
                             （markdown-it の breaks オプションが生む <br> や、
                               入れ子のリストなどのブロック要素）
  */
  var redundant = (br, el) => {
    var next = following(br, el)
    return !next || (next.nodeType === Node.ELEMENT_NODE && BREAKS.indexOf(next.tagName) !== -1)
  }


  /*--------------------------------------------------------------------------
    テキストノードの分割
  --------------------------------------------------------------------------*/

  /*
    1 つのテキストノードを「。」で分割し、間に <br> を挟んだものに置き換える。

    allowed は「この位置の。で改行してよいか」を返す関数（括弧の判定）。

    DocumentFragment に組み立ててから一度に replaceWith するのは、
    1 文字ごとに DOM を触るより速く、途中状態が画面に出ないため。
  */
  var split = (node, el, allowed) => {
    var fragment = document.createDocumentFragment()
    var breaks = []
    var last = 0
    var match

    RE.lastIndex = 0

    while ((match = RE.exec(node.data))) {
      // 括弧の中の「。」はそのまま（分割しない）
      if (!allowed(match.index)) {
        continue
      }
      var br = document.createElement('br')
      // match.index + 1 で「。」自体を手前側に含める
      fragment.append(node.data.slice(last, match.index + 1), br)
      breaks.push(br)
      last = match.index + 1
    }

    // 1 つも改行しないなら DOM に触らない
    if (!breaks.length) {
      return
    }

    var tail = node.data.slice(last)
    if (tail) {
      fragment.append(tail)
    }

    node.replaceWith(fragment)

    /*
      不要な <br> の削除は「DOM に入れた後」に行う。
      文字列を見ている段階では、そのテキストノードの後ろに何があるか
      （別の要素なのか、ブロックの終わりなのか）が分からないため。
    */
    breaks.forEach((br) => {
      if (redundant(br, el)) {
        br.remove()
      }
    })
  }


  /*--------------------------------------------------------------------------
    本体
  --------------------------------------------------------------------------*/

  var apply = () => {
    Array.from(document.querySelectorAll(SEL)).forEach((el) => {
      /*
        二重処理の防止。
        再描画でブロックは作り直されるため、このフラグも一緒に消える。
        つまり「新しく描かれたブロックだけが処理される」ことになる。
      */
      if (el.dataset.ku) {
        return
      }
      el.dataset.ku = '1'

      var nodes = texts(el)

      /*
        括弧の深さは、ブロック内のテキストを全部つないでから数える。
        括弧がインライン要素をまたぐことがあるため。
          「<strong>文。</strong>」
          -> ノード単位だと '文。' だけを見ることになり、
             括弧の中だと判断できない
      */
      var depth = depths(nodes.map((node) => node.data).join(''))
      var offset = 0

      nodes.forEach((node) => {
        // このノードが連結文字列の何文字目から始まるか
        var base = offset
        offset += node.data.length
        split(node, el, (index) => depth[base + index] === 0)
      })
    })
  }

  // 初回
  apply()
  // 以降、本文が描き変わるたびに
  document.addEventListener('md:rendered', apply)
})()
