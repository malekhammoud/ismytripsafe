require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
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
// must target a container the loader owns rather than <head>.
//
// The container is deliberately NOT rendered by app/layout.tsx. A vendor child
// inside a React-owned node makes React's commit-time `insertBefore` reference a
// node it no longer owns, which is the NotFoundError reported on /map:
//   Failed to execute 'insertBefore' on 'Node': The node before which the new
//   node is to be inserted is not a child of this node.
// So the loader creates `#ith-drive-slot` imperatively, after the hydration gate,
// appends it to <body>, and reuses it on every later call.

function makeNode(tagName = 'div', id = '') {
  return {
    tagName,
    id,
    attributes: {},
    children: [],
    appendChild(node) {
      node.parentNode = this
      this.children.push(node)
    },
    setAttribute(name, value) {
      this.attributes[name] = value
    },
  }
}

function findById(root, id) {
  if (!root) return null
  if (root.id === id) return root
  for (const child of root.children) {
    const found = findById(child, id)
    if (found) return found
  }
  return null
}

function fakeBrowser({ readyState = 'loading', requestIdleCallback = true, body = true } = {}) {
  const head = makeNode('head')
  const bodyNode = body ? makeNode('body') : null
  const roots = [head, bodyNode].filter(Boolean)
  const listeners = new Map()
  const idleCallbacks = []
  const timers = []

  const doc = {
    readyState,
    head,
    body: bodyNode,
    createElement(tag) {
      return makeNode(tag)
    },
    getElementById(id) {
      for (const root of roots) {
        const found = findById(root, id)
        if (found) return found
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
    body: bodyNode,
    loader: createThirdPartyLoader(win, doc),
    slot() {
      return findById(bodyNode, DRIVE_CONTAINER_ID)
    },
    containers() {
      return bodyNode ? bodyNode.children.filter((node) => node.id === DRIVE_CONTAINER_ID) : []
    },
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
  assert.equal(browser.body?.children.length ?? 0, 0, `${message}: never <body>`)
  assert.equal(browser.doc.getElementById(DRIVE_CONTAINER_ID), null, `${message}: no container yet`)
}

test('the root layout renders no node for the ad container', () => {
  const layout = fs.readFileSync(path.join(__dirname, '..', 'app', 'layout.tsx'), 'utf8')
  assert.equal(layout.includes(DRIVE_CONTAINER_ID), false, 'the slot id is not rendered by React')
  assert.equal(layout.includes('DRIVE_CONTAINER_ID'), false, 'the layout does not import the slot id')
})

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

test('the first signal after hydration creates exactly one body container and injects once', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  browser.loader.markHydrated()
  assertNothingAppended(browser, 'hydration alone waits for idle/interaction')

  browser.fire('scroll')
  browser.fire('pointerdown')
  browser.runIdle()

  const slot = browser.slot()
  assert.ok(slot, 'the loader created its own container')
  assert.equal(slot.tagName, 'div')
  assert.equal(slot.attributes['aria-hidden'], 'true', 'the slot stays out of the accessibility tree')
  assert.equal(browser.containers().length, 1, 'exactly one container in <body>')
  assert.equal(browser.body.children.length, 1, 'the container is the body\'s only added child')
  assert.equal(slot.children.length, 1, 'exactly one script node in the slot')
  assert.equal(browser.head.children.length, 0, 'the injection never becomes a <head> sibling')
  assert.equal(browser.loader.isInjected(), true)

  const script = slot.children[0]
  assert.equal(script.id, DRIVE_SCRIPT_ID)
  assert.equal(script.src, DRIVE_SCRIPT_SRC)
  assert.equal(script.async, true)
  assert.equal(script.attributes['data-cmp-ab'], '2')
})

test('a second injection reuses the container the loader already created', () => {
  const browser = fakeBrowser({ readyState: 'complete' })
  browser.loader.arm()
  browser.loader.markHydrated()
  browser.runIdle()
  assert.equal(browser.containers().length, 1)

  browser.loader.inject()
  const second = createThirdPartyLoader(browser.win, browser.doc)
  second.arm()
  second.markHydrated()
  second.inject()
  browser.runIdle()

  assert.equal(second.isInjected(), true)
  assert.equal(browser.containers().length, 1, 'the container is never duplicated')
  assert.equal(browser.body.children.length, 1)
  assert.equal(browser.head.children.length, 0)
})

test('an existing container from an earlier page load is reused, not replaced', () => {
  const browser = fakeBrowser({ readyState: 'complete' })
  const existing = makeNode('div', DRIVE_CONTAINER_ID)
  browser.body.appendChild(existing)

  browser.loader.arm()
  browser.loader.markHydrated()
  browser.runIdle()

  assert.equal(browser.containers().length, 1)
  assert.equal(existing.children.length, 1, 'the script goes into the existing container')
  assert.equal(existing.children[0].id, DRIVE_SCRIPT_ID)
  assert.equal(browser.head.children.length, 0)
})

test('an interaction that happened mid-hydration injects as soon as hydration completes', () => {
  const browser = fakeBrowser()
  browser.loader.arm()
  browser.fire('scroll')
  assertNothingAppended(browser, 'interaction before hydration')

  browser.loader.markHydrated()
  assert.equal(browser.slot().children.length, 1, 'the reader did not wait for an idle slot')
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
  assert.equal(browser.containers().length, 1, 'injection is one-shot')
  assert.equal(browser.slot().children.length, 1)
  assert.equal(browser.head.children.length, 0)
})

test('the timer fallback also waits for hydration and still creates the slot', () => {
  const browser = fakeBrowser({ readyState: 'complete', requestIdleCallback: false })
  browser.loader.arm()
  browser.runTimers()
  assertNothingAppended(browser, 'no requestIdleCallback does not mean no gate')

  browser.loader.markHydrated()
  assert.equal(browser.slot().children.length, 1)
  assert.equal(browser.head.children.length, 0)
})

test('a document without <body> never falls back to <head>', () => {
  const bare = fakeBrowser({ readyState: 'complete', body: false })
  bare.loader.arm()
  bare.loader.markHydrated()
  bare.runIdle()
  assert.equal(bare.head.children.length, 0, 'no DOM-less fallback to <head>')
  assert.equal(bare.loader.isInjected(), false, 'the injection is retried later, not lost')

  // The retry lands once a body exists.
  bare.doc.body = makeNode('body')
  bare.loader.inject()
  assert.equal(bare.loader.isInjected(), true)
  assert.equal(bare.head.children.length, 0)
})
