require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { installClientReporter, isBenignClientError, isMaskedCrossOriginError, reportClientError } = require('../lib/ops/client.ts')

test('ResizeObserver loop notices are treated as benign browser warnings', () => {
  assert.equal(isBenignClientError('ResizeObserver loop completed with undelivered notifications.'), true)
  assert.equal(isBenignClientError('ResizeObserver loop limit exceeded'), true)
  assert.equal(isBenignClientError('Uncaught Error: ResizeObserver loop completed with undelivered notifications.'), true)
  assert.equal(isBenignClientError('Error: ResizeObserver loop limit exceeded.'), true)
})

test('real client errors are still reportable', () => {
  assert.equal(isBenignClientError('TypeError: Cannot read properties of undefined'), false)
  assert.equal(isBenignClientError('ResizeObserver loop completed with undelivered notifications. TypeError'), false)
  assert.equal(isBenignClientError('ResizeObserver loop completed'), false)
})

test('masked cross-origin script errors are not attributed to a site chunk', () => {
  const originalWindow = global.window
  global.window = { location: { pathname: '/map', origin: 'https://ismytripsafe.com' } }
  try {
    assert.equal(isMaskedCrossOriginError('Script error.', '', ''), true)
    assert.equal(isMaskedCrossOriginError('Uncaught Script error.', '', ''), true)
    assert.equal(isMaskedCrossOriginError('Script error.', 'https://emrldtp.cc/NTgzNjQ3.js', ''), true)
    assert.equal(isMaskedCrossOriginError('Script error.', '//emrldtp.cc/NTgzNjQ3.js', ''), true)
    assert.equal(isMaskedCrossOriginError('Script error.', 'https://ismytripsafe.com/_next/static/chunks/app/map.js', ''), false)
    assert.equal(isMaskedCrossOriginError('Script error.', '', 'Error: Script error.\n    at https://ismytripsafe.com/_next/static/chunks/app/map.js:1:2'), false)
    assert.equal(isMaskedCrossOriginError('TypeError: real failure', '', ''), false)
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
  }
})

test('reportClientError drops masked third-party errors but keeps real site stacks', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/map', origin: 'https://ismytripsafe.com' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    reportClientError(new Error('Script error.'), 'window.error')
    reportClientError('Script error.', 'window.error')
    assert.equal(calls.length, 0, 'masked errors never fabricate a same-origin stack')

    const real = new Error('Script error.')
    real.stack = 'Error: Script error.\n    at https://ismytripsafe.com/_next/static/chunks/app/map.js:1:2'
    reportClientError(real, 'window.error', 'https://ismytripsafe.com/_next/static/chunks/app/map.js')
    assert.equal(calls.length, 1, 'a genuine same-origin error keeps its original stack')
    assert.equal(JSON.parse(calls[0][1].body).stack, real.stack)
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('window.error listener skips opaque errors and reports real chunk failures', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  const handlers = {}
  global.window = {
    location: { pathname: '/map', origin: 'https://ismytripsafe.com' },
    addEventListener(type, handler) {
      handlers[type] = handler
    },
  }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    installClientReporter()
    handlers.error({ message: 'Script error.', error: null, filename: '', lineno: 0, colno: 0 })
    assert.equal(calls.length, 0, 'a synthetic masked event sends no beacon')

    const real = new Error('map failed')
    real.stack = 'Error: map failed\n    at https://ismytripsafe.com/_next/static/chunks/app/map.js:1:2'
    handlers.error({
      message: 'Uncaught Error: map failed',
      error: real,
      filename: 'https://ismytripsafe.com/_next/static/chunks/app/map.js',
      lineno: 1,
      colno: 2,
    })
    assert.equal(calls.length, 1, 'a real same-origin chunk error is still reported')
    assert.equal(JSON.parse(calls[0][1].body).stack, real.stack)

    handlers.unhandledrejection({ reason: 'Script error.' })
    assert.equal(calls.length, 1, 'a masked rejection reason is never reframed as a site error')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('reportClientError drops ResizeObserver loop notices but sends real failures', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/map' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    reportClientError(new Error('ResizeObserver loop completed with undelivered notifications.'), 'window.error')
    reportClientError('ResizeObserver loop limit exceeded', 'window.error')
    assert.equal(calls.length, 0, 'benign resize notices never reach /api/ops/report')

    reportClientError(new Error('TypeError: real failure'), 'window.error')
    assert.equal(calls.length, 1, 'a real client failure is still reported')
    assert.equal(calls[0][0], '/api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})
