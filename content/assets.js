
;(() => {
  var assets = args.assets

  if (!assets.enable) {
    return
  }

  if (assets.localonly && location.protocol !== 'file:') {
    console.info('[md] user assets skipped: not a local file')
    return
  }

  var css = assets.css.filter(Boolean)
  var js = assets.js.filter(Boolean)

  if (!css.length && !js.length) {
    return
  }

  // appended to documentElement, after </body>
  // the theme <link> lives inside <body>, so this one wins the cascade
  var styles = () => {
    css.forEach((url) => {
      var link = document.createElement('link')
      link.rel = 'stylesheet'
      link.type = 'text/css'
      link.href = url
      link.onerror = () => console.error(`[md] failed to load ${url}`)
      document.documentElement.appendChild(link)
    })
  }

  // a <script> element created here counts as coming from the extension, and
  // the extension CSP (script-src 'self') blocks the file:// source. the page
  // has no CSP of its own, so the background injects them into that world
  var scripts = () => {
    if (js.length) {
      chrome.runtime.sendMessage({message: 'assets.scripts', urls: js})
    }
  }

  // #_html is re-rendered on every mithril redraw, which drops whatever the
  // user scripts did to the DOM. they are injected once and re-apply
  // themselves on the md:rendered event instead of being injected again
  var notify = (observer, target, options) => {
    var frame = null
    return () => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(() => {
        frame = null
        // user scripts mutate the DOM from within the handler
        observer.disconnect()
        document.dispatchEvent(new CustomEvent('md:rendered'))
        requestAnimationFrame(() => observer.observe(target, options))
      })
    }
  }

  var observe = () => {
    var target = document.querySelector('body')
    var options = {childList: true, subtree: true}
    var observer = new MutationObserver(() => callback())
    var callback = notify(observer, target, options)
    observer.observe(target, options)
  }

  var ready = (done) => {
    if (document.querySelector('#_html, #_markdown')) {
      done()
    }
    else {
      var timeout = setInterval(() => {
        if (document.querySelector('#_html, #_markdown')) {
          clearInterval(timeout)
          done()
        }
      }, 0)
    }
  }

  styles()

  ready(() => {
    observe()
    scripts()
  })

  console.info(`[md] user assets: ${css.length} css, ${js.length} js`)
})()
