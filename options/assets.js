
var Assets = () => {
  var defaults = {
    // storage
    enable: false,
    css: [],
    js: [],
    localonly: true,
    // UI
    _css: '',
    _js: '',
    timeout: null,
    errors: [],
  }

  var state = Object.assign({}, defaults)

  chrome.runtime.sendMessage({message: 'assets.get'}, (res) => {
    Object.assign(state, res)
    state._css = state.css.join('\n')
    state._js = state.js.join('\n')
    m.redraw()
  })

  // c:\dir\md.css -> file:///c:/dir/md.css
  var normalize = (line) =>
    line.trim().replace(/^([a-z]:[\\/].*)/i, (path) =>
      'file:///' + path.replace(/\\/g, '/'))

  var valid = (url, ext) =>
    /^(?:file:\/\/\/|https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/)/i.test(url) &&
    new RegExp(`\\.${ext}$`, 'i').test(url)

  var parse = (text, ext) =>
    text.split('\n').map(normalize).filter(Boolean)
      .reduce((all, url) => (
        valid(url, ext) ? all.urls.push(url) : all.errors.push(url),
        all
      ), {urls: [], errors: []})

  var save = () => {
    var css = parse(state._css, 'css')
    var js = parse(state._js, 'js')

    state.css = css.urls
    state.js = js.urls
    state.errors = css.errors.concat(js.errors)

    chrome.runtime.sendMessage({
      message: 'assets.set',
      assets: {
        enable: state.enable,
        css: state.css,
        js: state.js,
        localonly: state.localonly,
      },
    }, (res) => {
      if (res && res.error) {
        state.errors = [res.error]
      }
      // save is also called from the debounce, outside of mithril's auto redraw
      m.redraw()
    })
  }

  var events = {
    enable: () => {
      state.enable = !state.enable
      save()
    },

    localonly: () => {
      state.localonly = !state.localonly
      save()
    },

    // saves as you type, without touching the caret
    input: (key) => (e) => {
      state[key] = e.target.value
      clearTimeout(state.timeout)
      state.timeout = setTimeout(save, 750)
    },

    // tidies the paths up once the field is left
    blur: (key, ext) => (e) => {
      clearTimeout(state.timeout)
      state[key] = e.target.value.split('\n').map(normalize).filter(Boolean).join('\n')
      save()
    },
  }

  var onupdate = {
    enable: (vnode) => {
      if (vnode.dom.classList.contains('is-checked') !== state.enable) {
        vnode.dom.classList.toggle('is-checked')
      }
    },
    localonly: (vnode) => {
      if (vnode.dom.classList.contains('is-checked') !== state.localonly) {
        vnode.dom.classList.toggle('is-checked')
      }
    },
  }

  var render = () => [
    m('h3', 'User Assets'),
    m('.bs-callout m-assets',

      m('.row',
        m('.col-sm-12',
          m('.overflow',
            m('label.mdc-switch m-switch', {
              onupdate: onupdate.enable,
              title: 'Inject local CSS and JS files into rendered markdown'
              },
              m('input.mdc-switch__native-control', {
                type: 'checkbox',
                checked: state.enable,
                onchange: events.enable
              }),
              m('.mdc-switch__background', m('.mdc-switch__knob')),
              m('span.mdc-switch-label', 'Enable')
            ),
          )
        )
      ),

      m('.row',
        m('.col-sm-12',
          m('.overflow',
            m('label.mdc-switch m-switch', {
              onupdate: onupdate.localonly,
              title: 'Inject only into file:// pages'
              },
              m('input.mdc-switch__native-control', {
                type: 'checkbox',
                checked: state.localonly,
                onchange: events.localonly
              }),
              m('.mdc-switch__background', m('.mdc-switch__knob')),
              m('span.mdc-switch-label', 'Local files only')
            ),
          )
        )
      ),

      m('.row',
        m('.col-xxl-6.col-xl-6.col-lg-6.col-md-6.col-sm-12',
          m('span.m-label', 'CSS paths'),
          m('textarea.m-textarea', {
            rows: 4,
            spellcheck: false,
            placeholder: 'file:///C:/Users/me/dotfiles/md/md.css',
            value: state._css,
            onkeyup: events.input('_css'),
            onchange: events.blur('_css', 'css'),
          })
        ),
        m('.col-xxl-6.col-xl-6.col-lg-6.col-md-6.col-sm-12',
          m('span.m-label', 'JS paths'),
          m('textarea.m-textarea', {
            rows: 4,
            spellcheck: false,
            placeholder: 'file:///C:/Users/me/dotfiles/md/md.js',
            value: state._js,
            onkeyup: events.input('_js'),
            onchange: events.blur('_js', 'js'),
          })
        ),
      ),

      state.errors.length > 0 &&
      m('.row',
        m('.col-sm-12',
          m('span.m-label.m-error',
            'Ignored, not a local .css or .js path: ',
            state.errors.join(', ')
          )
        )
      ),

      m('.row',
        m('.col-sm-12',
          m('span.m-label.m-note',
            'One path per line. Reload the markdown tab to apply changes. ' +
            'Local assets cannot be applied to remote origins.'
          )
        )
      ),
    )
  ]

  return {state, render}
}
