require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { isBenignClientError, isForeignOriginError, reportClientError, installClientReporter } = require('../lib/ops/client.ts')

test('ResizeObserver loop notices are treated as benign browser warnings', () => {
  assert.equal(isBenignClientError('ResizeObserver loop completed with undelivered notifications.'), true)
  assert.equal(isBenignClientError('ResizeObserver loop limit exceeded'), true)
  assert.equal(isBenignClientError('Uncaught Error: ResizeObserver loop completed with undelivered notifications.'), true)
  assert.equal(isBenignClientError('Error: ResizeObserver loop limit exceeded.'), true)
})

test('opaque cross-origin "Script error." placeholders are treated as benign', () => {
  assert.equal(isBenignClientError('Script error.'), true)
  assert.equal(isBenignClientError('Script error'), true)
  assert.equal(isBenignClientError('Uncaught Error: Script error.'), true)
  assert.equal(isBenignClientError('Error: Script error'), true)
  // Only the exact placeholder is opaque; real messages that mention it are not.
  assert.equal(isBenignClientError('Script error. TypeError: real failure'), false)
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

    reportClientError(new Error('Script error.'), 'window.error')
    reportClientError('Script error.', 'unhandledrejection')
    assert.equal(calls.length, 1, 'the opaque cross-origin placeholder never reaches /api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('installClientReporter drops opaque cross-origin errors from window.error', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  const handlers = {}
  global.window = {
    location: { pathname: '/united-arab-emirates/abu-dhabi' },
    addEventListener: (type, handler) => {
      handlers[type] = handler
    },
  }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    installClientReporter()
    assert.equal(typeof handlers.error, 'function')

    // The browser withholds the Error object for a cross-origin throw, so the
    // handler must not fabricate one whose stack points at the reporter itself.
    handlers.error({ error: null, message: 'Script error.', filename: '', lineno: 0, colno: 0 })
    handlers.error({
      error: null,
      message: 'Script error.',
      filename: 'https://emrldtp.cc/NTgzNjQ3.js',
      lineno: 1,
      colno: 33743,
    })
    assert.equal(calls.length, 0, 'opaque cross-origin errors never reach /api/ops/report')

    // A non-Error throw from an extension frame is still foreign-origin noise.
    handlers.error({
      error: null,
      message: "Cannot read properties of undefined (reading 'M_ID')",
      filename: 'chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js',
      lineno: 1,
      colno: 761,
    })
    assert.equal(calls.length, 0, 'extension-origin window.error noise is dropped')

    // Real first-party failures keep flowing through window.error.
    handlers.error({
      error: new TypeError('window.error real failure'),
      message: 'Uncaught TypeError: window.error real failure',
      filename: '/_next/static/chunks/app.js',
      lineno: 1,
      colno: 2,
    })
    assert.equal(calls.length, 1, 'a real window.error failure is still reported')
    assert.equal(calls[0][0], '/api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('location-less bare "invalid origin" rejections are dropped as page-context noise', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/ireland/dublin' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    // A third-party script (or extension origin handshake) rejects with a bare
    // phrase: no Error, no stack, no location. Nothing first-party emits it.
    reportClientError('invalid origin', 'unhandledrejection')
    reportClientError('Invalid origin.', 'unhandledrejection')
    reportClientError('Error: invalid origin', 'unhandledrejection')
    assert.equal(calls.length, 0, 'bare "invalid origin" rejections never reach /api/ops/report')

    // String rejections from our own code are still reported.
    reportClientError('Failed to fetch report', 'unhandledrejection')
    assert.equal(calls.length, 1, 'a real string rejection is still reported')
    assert.equal(calls[0][0], '/api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('installClientReporter drops a location-less "invalid origin" window.error but keeps real failures', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  const handlers = {}
  global.window = {
    location: { pathname: '/ireland/dublin' },
    addEventListener: (type, handler) => {
      handlers[type] = handler
    },
  }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    // A fresh module instance: installClientReporter is one-shot per module load
    // and an earlier test in this file already installed it.
    const clientPath = require.resolve('../lib/ops/client.ts')
    delete require.cache[clientPath]
    const { installClientReporter: installFreshReporter } = require('../lib/ops/client.ts')
    installFreshReporter()
    assert.equal(typeof handlers.error, 'function')

    // No filename/lineno: the reporter must not fabricate a stack or location.
    handlers.error({ error: 'invalid origin', message: 'invalid origin', filename: '', lineno: 0, colno: 0 })
    handlers.unhandledrejection({ reason: 'invalid origin' })
    assert.equal(calls.length, 0, 'a stack-less, location-less "invalid origin" is dropped')

    // A real first-party failure in the same run still reports.
    const realError = new Error('real window.error failure')
    realError.stack = 'Error: real window.error failure\n    at ReportView (/_next/static/chunks/app.js:1:2)'
    handlers.error({
      error: realError,
      message: 'Uncaught Error: real window.error failure',
      filename: '/_next/static/chunks/app.js',
      lineno: 1,
      colno: 2,
    })
    assert.equal(calls.length, 1, 'a real window.error failure is still reported')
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
