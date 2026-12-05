require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  createThirdPartyLoader,
  DRIVE_SCRIPT_ID,
  DRIVE_SCRIPT_SRC,
} = require('../lib/third-party-loader.ts')

// React #418 "HTML" on report pages was the TravelPayouts loader appending its
// <script> to document.head on the first scroll/pointerdown, which can land while
// Next is still hydrating the whole document. These tests pin the gate: nothing
// may be appended until hydration is explicitly reported complete.

function fakeBrowser({ readyState = 'loading', requestIdleCallback = true } = {}) {
  const head = {
    children: [],
    appendChild(node) {
      this.children.push(node)
    },
  }
  const listeners = new Map()
  const idleCallbacks = []
  const timers = []

  const doc = {
    readyState,
    head,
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
      return head.children.find((node) => node.id === id) ?? null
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

test('interaction before hydration never appends a script to <head>', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  assert.equal(browser.hasListener('pointerdown'), true)
  assert.equal(browser.hasListener('keydown'), true)
  assert.equal(browser.hasListener('scroll'), true)

  browser.fire('scroll')
  browser.fire('pointerdown')
  browser.fire('keydown')
  assert.equal(browser.head.children.length, 0, 'no head append during hydration')
  assert.equal(browser.loader.isInjected(), false)
})

test('load and idle before hydration never append a script to <head>', () => {
  const browser = fakeBrowser({ readyState: 'loading' })
  browser.loader.arm()
  browser.fire('load')
  browser.runIdle()
  assert.equal(browser.head.children.length, 0, 'load alone cannot outrun hydration')

  const complete = fakeBrowser({ readyState: 'complete' })
  complete.loader.arm()
  complete.runIdle()
  assert.equal(complete.head.children.length, 0, 'an idle slot alone cannot outrun hydration')
})

test('the first interaction after hydration injects the loader exactly once', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  browser.loader.markHydrated()
  assert.equal(browser.head.children.length, 0, 'hydration alone waits for idle/interaction')

  browser.fire('scroll')
  browser.fire('pointerdown')
  browser.runIdle()
  assert.equal(browser.head.children.length, 1, 'exactly one script node')
  assert.equal(browser.loader.isInjected(), true)

  const script = browser.head.children[0]
  assert.equal(script.id, DRIVE_SCRIPT_ID)
  assert.equal(script.src, DRIVE_SCRIPT_SRC)
  assert.equal(script.async, true)
  assert.equal(script.attributes['data-cmp-ab'], '2')
})

test('an interaction that happened mid-hydration injects as soon as hydration completes', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  browser.fire('scroll')
  assert.equal(browser.head.children.length, 0)

  browser.loader.markHydrated()
  assert.equal(browser.head.children.length, 1, 'the reader did not wait for an idle slot')
})

test('hydration after an idle slot injects once and later signals stay inert', () => {
  const browser = fakeBrowser({ readyState: 'complete' })
  browser.loader.arm()
  browser.runIdle()
  assert.equal(browser.head.children.length, 0)

  browser.loader.markHydrated()
  browser.loader.markHydrated()
  browser.loader.inject()
  browser.fire('scroll')
  browser.runIdle()
  assert.equal(browser.head.children.length, 1, 'injection is one-shot')
})

test('the timer fallback also waits for hydration', () => {
  const browser = fakeBrowser({ readyState: 'complete', requestIdleCallback: false })
  browser.loader.arm()
  browser.runTimers()
  assert.equal(browser.head.children.length, 0, 'no requestIdleCallback does not mean no gate')

  browser.loader.markHydrated()
  assert.equal(browser.head.children.length, 1)
})

test('an existing loader node is never duplicated', () => {
  const browser = fakeBrowser({ readyState: 'complete' })
  browser.loader.arm()
  browser.loader.markHydrated()
  browser.runIdle()
  assert.equal(browser.head.children.length, 1)

  const second = createThirdPartyLoader(browser.win, browser.doc)
  second.arm()
  second.markHydrated()
  browser.runIdle()
  assert.equal(second.isInjected(), true)
  assert.equal(browser.head.children.length, 1)
})
