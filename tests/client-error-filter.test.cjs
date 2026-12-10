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

test('extension messaging failures are treated as benign third-party noise', () => {
  assert.equal(isBenignClientError('Invalid call to runtime.sendMessage(). Tab not found.'), true)
  assert.equal(isBenignClientError('Error: Invalid call to runtime.sendMessage(). Tab not found.'), true)
  assert.equal(isBenignClientError('Uncaught Error: Invalid call to runtime.sendMessage(). Tab not found.'), true)
  assert.equal(isBenignClientError('Extension context invalidated.'), true)
  assert.equal(isBenignClientError('The message port closed before a response was received.'), true)
  // Real failures that merely mention messaging are still reportable.
  assert.equal(isBenignClientError('TypeError: Cannot read properties of undefined (reading \'sendMessage\')'), false)
})

test('reportClientError drops runtime.sendMessage noise but sends real failures', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/indonesia/jakarta' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    reportClientError(new Error('Invalid call to runtime.sendMessage(). Tab not found.'), 'window.error')
    reportClientError('Invalid call to runtime.sendMessage(). Tab not found.', 'window.error')
    assert.equal(calls.length, 0, 'extension messaging noise never reaches /api/ops/report')

    const appError = new Error('TypeError: real failure in an app chunk')
    appError.stack =
      'TypeError: real failure in an app chunk\n' +
      '    at JakartaPage (/_next/static/chunks/app/[country]/[city]/page-abc123.js:1:2)'
    reportClientError(appError, 'window.error')
    assert.equal(calls.length, 1, 'a first-party failure in the same run is still reported')
    assert.equal(calls[0][0], '/api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})

test('Android in-app-browser native bridge teardown is treated as benign', () => {
  // An IAB injects `iabjs://` bundles that post metrics to the host Java object;
  // when the activity dies first the bridge is gone and the injected script
  // throws into the page. No first-party code calls a native bridge.
  assert.equal(isBenignClientError('Error invoking postMessage: Java object is gone'), true)
  assert.equal(isBenignClientError('Error: Error invoking postMessage: Java object is gone'), true)
  assert.equal(isBenignClientError('Uncaught Error: Error invoking postMessage: Java object is gone'), true)
  assert.equal(
    isForeignOriginError(
      'Error: Error invoking postMessage: Java object is gone\n' +
        '    at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)\n' +
        '    at sendJsBlockingTimeMessage (iabjs://navigation_performance_logger_android:1:16303)',
    ),
    true,
  )
  // Only the exact teardown phrasing is suppressed; genuine message-port bugs
  // and mixed stacks with an app frame are still reported.
  assert.equal(isBenignClientError('Error invoking postMessage: target window closed'), false)
  assert.equal(
    isForeignOriginError(
      'Error: Error invoking postMessage: Java object is gone\n' +
        '    at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)\n' +
        '    at AucklandPage (/_next/static/chunks/app/[country]/[city]/page-abc123.js:1:2)',
    ),
    false,
  )
})

test('reportClientError drops Android IAB bridge noise but sends real failures', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/new-zealand/auckland' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    const bridgeError = new Error('Error invoking postMessage: Java object is gone')
    bridgeError.stack =
      'Error: Error invoking postMessage: Java object is gone\n' +
      '    at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)\n' +
      '    at sendJsBlockingTimeMessage (iabjs://navigation_performance_logger_android:1:16303)'
    reportClientError(bridgeError, 'window.error')
    // Without a stack the message alone must still be dropped.
    reportClientError('Error invoking postMessage: Java object is gone', 'unhandledrejection')
    assert.equal(calls.length, 0, 'in-app-browser bridge teardown never reaches /api/ops/report')

    const appError = new Error('TypeError: real failure on the Auckland report')
    appError.stack =
      'TypeError: real failure on the Auckland report\n' +
      '    at AucklandPage (/_next/static/chunks/app/[country]/[city]/page-abc123.js:1:2)'
    reportClientError(appError, 'window.error')
    assert.equal(calls.length, 1, 'a first-party failure in the same run is still reported')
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
  assert.equal(isForeignOriginError('    at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)'), true)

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
