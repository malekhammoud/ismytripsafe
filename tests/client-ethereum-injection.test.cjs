require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { isBenignClientError, isForeignOriginError, reportClientError } = require('../lib/ops/client.ts')

const MESSAGE = 'undefined is not an object (evaluating \'window.ethereum.selectedAddress = undefined\')'

test('window.ethereum injection errors are treated as benign', () => {
  assert.equal(isBenignClientError(MESSAGE), true)
  assert.equal(isBenignClientError('undefined is not an object (evaluating "window.ethereum.selectedAddress = undefined")'), true)
})

test('window.ethereum injection errors are treated as foreign-origin noise', () => {
  const stack = MESSAGE + '\n    at global code (https://ismytripsafe.com/netherlands:1:16)'
  assert.equal(isForeignOriginError(stack), true)
  assert.equal(isForeignOriginError(MESSAGE), true)
})

test('reportClientError does not send for window.ethereum injection error', () => {
  const originalWindow = global.window
  const originalFetch = global.fetch
  const calls = []
  global.window = { location: { pathname: '/netherlands' } }
  global.fetch = (...args) => {
    calls.push(args)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  try {
    reportClientError(new Error(MESSAGE), 'window.error')
    const injected = new Error(MESSAGE)
    injected.stack = MESSAGE + '\n    at global code (https://ismytripsafe.com/netherlands:1:16)'
    reportClientError(injected, 'window.error')
    reportClientError(MESSAGE, 'unhandledrejection')
    assert.equal(calls.length, 0, 'wallet-injection errors never reach /api/ops/report')
  } finally {
    if (originalWindow === undefined) delete global.window
    else global.window = originalWindow
    if (originalFetch === undefined) delete global.fetch
    else global.fetch = originalFetch
  }
})