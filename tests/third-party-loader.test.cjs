require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  createThirdPartyLoader,
  DRIVE_CONTAINER_ID,
  DRIVE_SCRIPT_ID,
  DRIVE_SCRIPT_SRC,
} = require('../lib/third-party-loader.ts')

// React #418 "HTML" on report pages was the TravelPayouts loader appending its
// <script> to document.head on the first scroll/pointerdown, which can land while
// Next is still hydrating the whole document. These tests pin the gate: nothing
// may be appended until hydration is explicitly reported complete, and the append
// must target the layout's React-owned slot rather than <head>.

function makeNode(id = '') {
  return {
    id,
    children: [],
    appendChild(node) {
      this.children.push(node)
    },
  }
}

function fakeBrowser({ readyState = 'loading', requestIdleCallback = true, slot = true, body = true } = {}) {
  const head = makeNode()
  const slotNode = slot ? makeNode(DRIVE_CONTAINER_ID) : null
  const bodyNode = body ? makeNode() : null
  const roots = [head, slotNode, bodyNode].filter(Boolean)
  const listeners = new Map()
  const idleCallbacks = []
  const timers = []

  const doc = {
    readyState,
    head,
    body: bodyNode,
    createElement(tag) {
      return {
        tagName: tag,
        attributes: {},
        async: false,
        id: '',
        src: '',
        setAttribute(name, value) {
          this.attributes[name] = value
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
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? []
      list.push(listener)
      listeners.set(type, list)
    },
    setTimeout(callback, delay) {
      timers.push({ callback, delay })
      return timers.length
    },
  }
  if (requestIdleCallback) {
    win.requestIdleCallback = (callback) => {
      idleCallbacks.push(callback)
      return idleCallbacks.length
    }
  }

  return {
    doc,
    win,
    head,
    slot: slotNode,
    body: bodyNode,
    loader: createThirdPartyLoader(win, doc),
    hasListener: (type) => (listeners.get(type) ?? []).length > 0,
    fire(type) {
      for (const listener of listeners.get(type) ?? []) listener({ type })
    },
    runIdle() {
      while (idleCallbacks.length) idleCallbacks.shift()({ didTimeout: false, timeRemaining: () => 0 })
    },
    runTimers() {
      while (timers.length) timers.shift().callback()
    },
  }
}

function assertNothingAppended(browser, message) {
  assert.equal(browser.head.children.length, 0, `${message}: never <head>`)
  assert.equal(browser.slot.children.length, 0, `${message}: never the slot`)
  assert.equal(browser.body.children.length, 0, `${message}: never <body>`)
}

test('interaction before hydration never appends a script to <head> or the slot', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  assert.equal(browser.hasListener('pointerdown'), true)
  assert.equal(browser.hasListener('keydown'), true)
  assert.equal(browser.hasListener('scroll'), true)

  browser.fire('scroll')
  browser.fire('pointerdown')
  browser.fire('keydown')
  assertNothingAppended(browser, 'interaction during hydration')
  assert.equal(browser.loader.isInjected(), false)
})

test('load and idle before hydration never append a script to <head> or the slot', () => {
  const browser = fakeBrowser({ readyState: 'loading' })
  browser.loader.arm()
  browser.fire('load')
  browser.runIdle()
  assertNothingAppended(browser, 'load alone cannot outrun hydration')

  const complete = fakeBrowser({ readyState: 'complete' })
  complete.loader.arm()
  complete.runIdle()
  assertNothingAppended(complete, 'an idle slot alone cannot outrun hydration')
})

test('the first interaction after hydration injects into the React-owned slot exactly once', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  browser.loader.markHydrated()
  assertNothingAppended(browser, 'hydration alone waits for idle/interaction')

  browser.fire('scroll')
  browser.fire('pointerdown')
  browser.runIdle()
  assert.equal(browser.slot.children.length, 1, 'exactly one script node in the slot')
  assert.equal(browser.head.children.length, 0, 'the injection never becomes a <head> sibling')
  assert.equal(browser.body.children.length, 0, 'the body itself is left alone')
  assert.equal(browser.loader.isInjected(), true)

  const script = browser.slot.children[0]
  assert.equal(script.id, DRIVE_SCRIPT_ID)
  assert.equal(script.src, DRIVE_SCRIPT_SRC)
  assert.equal(script.async, true)
  assert.equal(script.attributes['data-cmp-ab'], '2')
})

test('an interaction that happened mid-hydration injects as soon as hydration completes', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  browser.fire('scroll')
  assertNothingAppended(browser, 'interaction before hydration')

  browser.loader.markHydrated()
  assert.equal(browser.slot.children.length, 1, 'the reader did not wait for an idle slot')
  assert.equal(browser.head.children.length, 0)
})

test('hydration after an idle slot injects once and later signals stay inert', () => {
  const browser = fakeBrowser({ readyState: 'complete' })
  browser.loader.arm()
  browser.runIdle()
  assertNothingAppended(browser, 'idle before hydration')

  browser.loader.markHydrated()
  browser.loader.markHydrated()
  browser.loader.inject()
  browser.fire('scroll')
  browser.runIdle()
  assert.equal(browser.slot.children.length, 1, 'injection is one-shot')
  assert.equal(browser.head.children.length, 0)
})

test('the timer fallback also waits for hydration and still targets the slot', () => {
  const browser = fakeBrowser({ readyState: 'complete', requestIdleCallback: false })
  browser.loader.arm()
  browser.runTimers()
  assertNothingAppended(browser, 'no requestIdleCallback does not mean no gate')

  browser.loader.markHydrated()
  assert.equal(browser.slot.children.length, 1)
  assert.equal(browser.head.children.length, 0)
})

test('a document without the slot falls back to <body>, never <head>', () => {
  const noSlot = fakeBrowser({ readyState: 'complete', slot: false })
  noSlot.loader.arm()
  noSlot.loader.markHydrated()
  noSlot.runIdle()
  assert.equal(noSlot.body.children.length, 1, 'the body is the fallback target')
  assert.equal(noSlot.head.children.length, 0, '<head> is never a target')

  // With neither slot nor body the gate stays open rather than defaulting to
  // <head>, so the next idle/interaction signal can retry the append.
  const bare = fakeBrowser({ readyState: 'complete', slot: false, body: false })
  bare.loader.arm()
  bare.loader.markHydrated()
  bare.runIdle()
  assert.equal(bare.head.children.length, 0, 'no DOM-less fallback to <head>')
  assert.equal(bare.loader.isInjected(), false, 'the injection is retried later, not lost')
})

test('an existing loader node is never duplicated', () => {
  const browser = fakeBrowser({ readyState: 'complete' })
  browser.loader.arm()
  browser.loader.markHydrated()
  browser.runIdle()
  assert.equal(browser.slot.children.length, 1)

  const second = createThirdPartyLoader(browser.win, browser.doc)
  second.arm()
  second.markHydrated()
  browser.runIdle()
  assert.equal(second.isInjected(), true)
  assert.equal(browser.slot.children.length, 1)
  assert.equal(browser.head.children.length, 0)
})
