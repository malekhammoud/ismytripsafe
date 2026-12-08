require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const { initAnalytics } = require('../lib/analytics.ts')
const {
  isHydrationComplete,
  onHydrationComplete,
  markHydrationComplete,
} = require('../lib/third-party-loader.ts')

// React #418 "HTML" on /iran/tehran came from analytics, not just the Drive
// loader: a reader who scrolled before hydration finished started posthog-js,
// whose remote-config/web-vitals loader appends a <script> to <head> — an
// unexpected sibling in React's walk of the document. PostHog must therefore
// share the same hydration gate as lib/third-party-loader.ts, and the tracking
// installers (which mutate <html>'s dataset) must wait for it too.
//
// This test pins the gate: before hydration nothing may start analytics or touch
// the document; the pre-hydration scroll/tap is only recorded as intent.

function addListener(map, type, listener) {
  const list = map.get(type) ?? []
  list.push(listener)
  map.set(type, list)
}

function fakeBrowser() {
  const head = {
    children: [],
    appendChild(node) {
      this.children.push(node)
    },
  }
  const body = {
    children: [],
    appendChild(node) {
      this.children.push(node)
    },
    querySelectorAll() {
      return []
    },
  }
  const windowListeners = new Map()
  const documentListeners = new Map()
  const idleCallbacks = []

  const documentElement = { dataset: {}, scrollHeight: 4000 }
  const doc = {
    readyState: 'loading',
    head,
    body,
    documentElement,
    addEventListener(type, listener) {
      addListener(documentListeners, type, listener)
    },
    createElement(tag) {
      const attributes = {}
      return {
        tagName: tag,
        attributes,
        id: '',
        src: '',
        async: false,
        setAttribute(name, value) {
          attributes[name] = value
        },
      }
    },
    getElementById() {
      return null
    },
  }

  const win = {
    location: { origin: 'https://ismytripsafe.com', pathname: '/iran/tehran' },
    innerHeight: 800,
    scrollY: 0,
    addEventListener(type, listener) {
      addListener(windowListeners, type, listener)
    },
    requestAnimationFrame(callback) {
      callback(0)
      return 1
    },
    requestIdleCallback(callback) {
      idleCallbacks.push(callback)
      return idleCallbacks.length
    },
    setTimeout(callback) {
      idleCallbacks.push(callback)
      return idleCallbacks.length
    },
  }

  return {
    doc,
    win,
    head,
    documentElement,
    fire(type) {
      for (const listener of windowListeners.get(type) ?? []) listener({ type })
    },
    count(type) {
      return (windowListeners.get(type) ?? []).length
    },
  }
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve))
    .then(() => new Promise((resolve) => setImmediate(resolve)))
    .then(() => new Promise((resolve) => setImmediate(resolve)))
}

function stubPosthog(inits) {
  const originalLoad = Module._load
  Module._load = function load(request, parent, isMain) {
    if (request === 'posthog-js') {
      return {
        __esModule: true,
        default: {
          init(key, config) {
            inits.push({ key, config })
          },
          register() {},
          capture() {},
        },
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  return originalLoad
}

test('analytics is inert until hydration completes, then starts exactly once', async () => {
  const browser = fakeBrowser()
  const inits = []
  const gate = []
  const savedWindow = globalThis.window
  const savedDocument = globalThis.document
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const restoreLoad = stubPosthog(inits)

  globalThis.window = browser.win
  globalThis.document = browser.doc
  // Older Node releases have no global `navigator`; start() reads DNT from it.
  if (savedNavigator === undefined) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { doNotTrack: null },
      configurable: true,
      writable: true,
    })
  }

  try {
    onHydrationComplete(() => gate.push('opened'))
    assert.equal(isHydrationComplete(), false, 'hydration starts closed')

    initAnalytics()
    assert.equal(browser.count('scroll') >= 1, true, 'interaction listeners are armed')

    // The reader scrolls and taps while React is still walking the tree.
    browser.fire('scroll')
    browser.fire('pointerdown')
    browser.fire('keydown')
    await flush()

    assert.equal(inits.length, 0, 'no posthog-js start before hydration')
    assert.equal(browser.head.children.length, 0, 'nothing appended to <head> before hydration')
    assert.equal(browser.doc.body.children.length, 0, 'nothing appended to <body> before hydration')
    assert.deepEqual(browser.documentElement.dataset, {}, 'tracking installers wait for hydration')
    assert.deepEqual(gate, [], 'the shared gate has not opened')

    markHydrationComplete()
    await flush()

    assert.equal(isHydrationComplete(), true)
    assert.deepEqual(gate, ['opened'], 'every registered waiter sees the same gate')
    assert.equal(inits.length, 1, 'the early scroll starts analytics once hydration lands')
    assert.equal(typeof inits[0].key, 'string')
    assert.equal(
      inits[0].config.external_scripts_inject_target,
      'body',
      'posthog remote-config scripts stay out of <head> as belt and braces',
    )
    assert.equal(browser.documentElement.dataset.ithAnalyticsClick, '1')
    assert.equal(browser.documentElement.dataset.ithAnalyticsScroll, '1')

    // A waiter that registers after hydration fires immediately, and repeated
    // hydration/interaction signals can never start a second client.
    const late = []
    onHydrationComplete(() => late.push('late'))
    markHydrationComplete()
    browser.fire('scroll')
    await flush()

    assert.deepEqual(late, ['late'])
    assert.equal(inits.length, 1, 'startup is one-shot')
  } finally {
    Module._load = restoreLoad
    if (savedWindow === undefined) delete globalThis.window
    else globalThis.window = savedWindow
    if (savedDocument === undefined) delete globalThis.document
    else globalThis.document = savedDocument
    if (savedNavigator === undefined) delete globalThis.navigator
  }
})
