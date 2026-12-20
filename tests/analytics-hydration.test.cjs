require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const { initAnalytics, pageType, referrerClass, sanitizeProps } = require('../lib/analytics.ts')
const {
  isHydrationComplete,
  onHydrationComplete,
  markHydrationComplete,
  DRIVE_CONTAINER_ID,
} = require('../lib/third-party-loader.ts')

// React #418 "HTML" on /iran/tehran came from analytics, not just the Drive
// loader: a reader who scrolled before hydration finished started posthog-js,
// whose remote-config/web-vitals loader appends a <script> to <head> — an
// unexpected sibling in React's walk of the document. PostHog must therefore
// share the same hydration gate as lib/third-party-loader.ts, and the tracking
// installers (which mutate <html>'s dataset) must wait for it too.
//
// This test pins the gate: before hydration nothing may start analytics or touch
// the document; the pre-hydration scroll/tap is only recorded as intent. It also
// pins the hardening added for /poland: the component effect alone does not open
// the gate — the document must reach `complete` and two animation frames must
// pass, and neither the ad slot nor <head> may be touched before then.

function addListener(map, type, listener) {
  const list = map.get(type) ?? []
  list.push(listener)
  map.set(type, list)
}

function makeNode(id = '') {
  return {
    id,
    children: [],
    appendChild(node) {
      this.children.push(node)
    },
  }
}

function fakeBrowser() {
  const head = makeNode()
  const slot = makeNode(DRIVE_CONTAINER_ID)
  const body = makeNode()
  const roots = [head, slot, body]

  const windowListeners = new Map()
  const documentListeners = new Map()
  const idleCallbacks = []
  const frameCallbacks = []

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
    getElementById(id) {
      for (const root of roots) {
        if (root.id === id) return root
        const child = root.children.find((node) => node.id === id)
        if (child) return child
      }
      return null
    },
  }

  const win = {
    location: { origin: 'https://ismytripsafe.com', pathname: '/poland' },
    innerHeight: 800,
    scrollY: 0,
    addEventListener(type, listener) {
      addListener(windowListeners, type, listener)
    },
    requestAnimationFrame(callback) {
      frameCallbacks.push(callback)
      return frameCallbacks.length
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
    slot,
    body,
    documentElement,
    fire(type) {
      for (const listener of windowListeners.get(type) ?? []) listener({ type })
    },
    count(type) {
      return (windowListeners.get(type) ?? []).length
    },
    // One animation frame: drain only the callbacks queued so far, so a nested
    // requestAnimationFrame lands in the next round.
    runFrame() {
      const due = frameCallbacks.splice(0)
      for (const callback of due) callback(0)
    },
    appended: () => head.children.length + slot.children.length + body.children.length,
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

test('analytics is inert until the hardened hydration gate opens, then starts exactly once', async () => {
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
    assert.equal(browser.appended(), 0, 'nothing appended to the document before hydration')
    assert.deepEqual(browser.documentElement.dataset, {}, 'tracking installers wait for hydration')
    assert.deepEqual(gate, [], 'the shared gate has not opened')

    // The layout effect fires while the document is still loading: a component
    // effect is only a hint, so the gate must stay shut until `load`.
    markHydrationComplete()
    await flush()
    assert.equal(isHydrationComplete(), false, 'the effect alone does not open the gate')
    assert.equal(browser.appended(), 0, 'a mid-hydration effect appends nothing')
    assert.equal(inits.length, 0, 'analytics has not started')

    // `load` lands. The gate still waits two painted frames so a long ISR page
    // can finish hydrating before anything is appended.
    browser.doc.readyState = 'complete'
    browser.fire('load')
    await flush()
    assert.equal(isHydrationComplete(), false, 'the gate waits for animation frames')
    assert.equal(browser.appended(), 0, 'no append in the load task')

    browser.runFrame()
    assert.equal(isHydrationComplete(), false, 'one frame is not enough')
    assert.equal(browser.appended(), 0)

    browser.runFrame()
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
    assert.equal(browser.head.children.length, 0, 'analytics never appends to <head> itself')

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

test('analytics envelope classifies public page types', () => {
  assert.equal(pageType('/'), 'home')
  assert.equal(pageType('/portugal/lisbon'), 'city_report')
  assert.equal(pageType('/portugal'), 'country_hub')
  assert.equal(pageType('/portugal/porto/nightlife'), 'nightlife_report')
  assert.equal(pageType('/how-it-works'), 'how_it_works')
  assert.equal(pageType('/nightlife/testimonials'), 'nightlife_guide')
})

test('analytics envelope separates search, AI, social, and direct referrers', () => {
  const origin = 'https://ismytripsafe.com'
  assert.equal(referrerClass('', origin), 'direct')
  assert.equal(referrerClass('https://www.google.com/search?q=x', origin), 'google')
  assert.equal(referrerClass('https://chatgpt.com/', origin), 'chatgpt')
  assert.equal(referrerClass('https://www.perplexity.ai/search', origin), 'perplexity')
  assert.equal(referrerClass('https://www.reddit.com/r/x', origin), 'social')
  assert.equal(referrerClass('https://ismytripsafe.com/portugal', origin), 'internal')
  assert.equal(referrerClass('https://example.com/article', origin), 'referral')
})

test('analytics sanitizer keeps envelope values and strips URL query strings', () => {
  const savedWindow = globalThis.window
  globalThis.window = { location: { origin: 'https://ismytripsafe.com' } }
  try {
    const cleaned = sanitizeProps({
      page: '/portugal/lisbon?place=private#section',
      page_type: 'city_report',
      page_depth: 2,
      referrer_class: 'google',
      href_kind: 'internal',
      href_host: 'example.com',
      href_path: '/map?token=private',
      $current_url: 'https://ismytripsafe.com/portugal/lisbon?place=private',
      $pathname: '/portugal/lisbon',
      $referrer: 'https://www.google.com/search?q=private',
      $referring_domain: '$direct',
      landing_url: 'https://ismytripsafe.com/portugal?secret=private',
      place_selected: true,
      query: 'private',
    })
    assert.equal(cleaned.page, '/portugal/lisbon')
    assert.equal(cleaned.page_type, 'city_report')
    assert.equal(cleaned.page_depth, 2)
    assert.equal(cleaned.referrer_class, 'google')
    assert.equal(cleaned.href_kind, 'internal')
    assert.equal(cleaned.href_host, 'example.com')
    assert.equal(cleaned.href_path, '/map')
    assert.equal(cleaned.$current_url, 'https://ismytripsafe.com/portugal/lisbon')
    assert.equal(cleaned.$pathname, '/portugal/lisbon')
    assert.equal(cleaned.$referrer, 'https://www.google.com/search')
    assert.equal(cleaned.$referring_domain, '$direct')
    assert.equal(cleaned.landing_url, 'https://ismytripsafe.com/portugal')
    assert.equal(cleaned.place_selected, true)
    assert.equal('query' in cleaned, false)
    assert.equal(sanitizeProps({ $referrer: '$direct' }).$referrer, '$direct')
  } finally {
    if (savedWindow === undefined) delete globalThis.window
    else globalThis.window = savedWindow
  }
})
