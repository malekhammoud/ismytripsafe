require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { isBenignClientError, isForeignOriginError, isOpaqueScriptError, installClientReporter, reportClientError } = require('../lib/ops/client.ts')
const { installOpsIntakeFilter } = require('../lib/ops/server.ts')
const { POST } = require('../app/api/ops/report/route.ts')

test('ResizeObserver loop notices are treated as benign browser warnings', () => {
  assert.equal(isBenignClientError('ResizeObserver loop completed with undelivered notifications.'), true)
  assert.equal(isBenignClientError('ResizeObserver loop limit exceeded'), true)
  assert.equal(isBenignClientError('Uncaught Error: ResizeObserver loop completed with undelivered notifications.'), true)
  assert.equal(isBenignClientError('Error: ResizeObserver loop limit exceeded.'), true)
})

test('opaque cross-origin script errors are recognised', () => {
  assert.equal(isOpaqueScriptError('Script error.'), true)
  assert.equal(isOpaqueScriptError('  Script error  '), true)
  assert.equal(isOpaqueScriptError('Error: Script error.'), true)
  assert.equal(isOpaqueScriptError('TypeError: Script error.'), false)
  assert.equal(isOpaqueScriptError('Script error. TypeError: real failure'), false)
  assert.equal(isOpaqueScriptError(''), false)
  assert.equal(isOpaqueScriptError(undefined), false)
})

test('real client errors are still reportable', () => {
  assert.equal(isBenignClientError('TypeError: Cannot read properties of undefined'), false)
  assert.equal(isBenignClientError('ResizeObserver loop completed with undelivered notifications. TypeError'), false)
  assert.equal(isBenignClientError('ResizeObserver loop completed'), false)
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

test('foreign-origin-only stacks are recognised as extension noise', () => {
  assert.equal(
    isForeignOriginError(
      "TypeError: Cannot read properties of undefined (reading 'M_ID')\n" +
        '    at h (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)\n' +
        '    at C (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:1442)',
    ),
    true,
  )
  assert.equal(isForeignOriginError('    at x (moz-extension://abc/content.js:2:3)'), true)
  assert.equal(isForeignOriginError('    at x (safari-web-extension://abc/content.js:2:3)'), true)
  assert.equal(isForeignOriginError('    at x (chrome://extensions/foo.js:2:3)'), true)

  // Stacks with an app/site frame are ours, even when an extension frame is present.
  assert.equal(
    isForeignOriginError(
      "TypeError: Cannot read properties of undefined (reading 'M_ID')\n" +
        '    at h (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)\n' +
        '    at PhilippinesPage (/_next/static/chunks/app/[country]/page-abc123.js:1:2)',
    ),
    false,
  )
  assert.equal(isForeignOriginError('    at h (https://ismytripsafe.com/_next/static/chunks/app.js:1:2)'), false)
  assert.equal(isForeignOriginError("TypeError: Cannot read properties of undefined (reading 'M_ID')"), false)
  assert.equal(isForeignOriginError(undefined), false)
})

test('installClientReporter drops opaque cross-origin "Script error." events', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  const listeners = {}
  global.window = {
    location: { pathname: '/united-arab-emirates/abu-dhabi' },
    addEventListener: (type, handler) => {
      listeners[type] = handler
    },
  }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    installClientReporter()
    assert.equal(typeof listeners.error, 'function')
    listeners.error({
      error: null,
      message: 'Script error.',
      filename: 'https://emrldtp.cc/NTgzNjQ3.js',
      lineno: 1,
      colno: 33743,
    })
    assert.equal(calls.length, 0, 'opaque cross-origin failures never reach /api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('reportClientError drops extension errors but reports stacks with app frames', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/philippines' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    const extensionError = new Error("Cannot read properties of undefined (reading 'M_ID')")
    extensionError.stack =
      "TypeError: Cannot read properties of undefined (reading 'M_ID')\n" +
      '    at h (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)\n' +
      '    at C (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:1442)'
    reportClientError(extensionError, 'window.error')
    reportClientError(
      'TypeError: Cannot read properties of undefined (reading \'M_ID\') at h (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)',
      'unhandledrejection',
    )
    assert.equal(calls.length, 0, 'extension-origin errors never reach /api/ops/report')

    const mixedError = new Error('TypeError: real failure inside a Next chunk')
    mixedError.stack =
      "TypeError: real failure inside a Next chunk\n" +
      '    at h (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)\n' +
      '    at PhilippinesPage (/_next/static/chunks/app/[country]/page-abc123.js:1:2)'
    reportClientError(mixedError, 'window.error')
    assert.equal(calls.length, 1, 'a stack containing an app frame is still reported')
    assert.equal(calls[0][0], '/api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('the ops intake drops opaque "Script error." payloads from stale clients', async () => {
  const originalFetch = global.fetch
  const originalEndpoint = process.env.OPS_INGEST_URL
  const originalToken = process.env.OPS_INGEST_TOKEN
  const calls = []
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  process.env.OPS_INGEST_URL = 'http://ops.test'
  process.env.OPS_INGEST_TOKEN = 'test-token'
  try {
    installOpsIntakeFilter()
    const opaque = await POST(
      new Request('https://ismytripsafe.com/api/ops/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          message: 'Script error.',
          stack: '@https://ismytripsafe.com/_next/static/chunks/10lxer7bf3ob6.js:1:33743',
          route: '/united-arab-emirates/abu-dhabi',
          release: '459a2a0',
        }),
      }),
    )
    assert.equal(opaque.status, 204)
    assert.equal(calls.length, 0, 'opaque payloads never reach OPS_INGEST_URL')

    const real = await POST(
      new Request('https://ismytripsafe.com/api/ops/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'TypeError: real failure', route: '/united-arab-emirates/abu-dhabi' }),
      }),
    )
    assert.equal(real.status, 204)
    assert.equal(calls.length, 1, 'real failures are still forwarded to OPS_INGEST_URL')
    assert.equal(calls[0][0], 'http://ops.test/api/v1/events')
  } finally {
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
    if (originalEndpoint === undefined) delete process.env.OPS_INGEST_URL
    else process.env.OPS_INGEST_URL = originalEndpoint
    if (originalToken === undefined) delete process.env.OPS_INGEST_TOKEN
    else process.env.OPS_INGEST_TOKEN = originalToken
  }
})
