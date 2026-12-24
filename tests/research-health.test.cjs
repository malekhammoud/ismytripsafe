require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

let probeResult = { ok: true, provider: 'fixture-free-model', latencyMs: 42, error: null, attempts: [] }
const recorded = []
let health = {
  lastAttemptAt: null, lastSuccessAt: null, lastFailureAt: null, lastError: null,
  lastProvider: null, lastLatencyMs: null, consecutiveFailures: 0,
  lastProbeAt: null, lastProbeOk: null, lastProbeProvider: null, lastProbeError: null,
  lastProbeLatencyMs: null, lastProbeAttempts: [],
}

const stubs = {
  'next/server': {
    NextResponse: {
      json(body, init = {}) {
        return { body, status: init.status ?? 200, headers: init.headers ?? {} }
      },
    },
  },
  '@/lib/agent': {
    probeResearchProvider: async () => probeResult,
  },
  '@/lib/research-health': {
    getResearchHealth: async () => ({ ...health }),
    recordProbeResult: async (result) => {
      recorded.push(result)
      health = { ...health, lastProbeOk: result.ok, lastProbeProvider: result.provider, lastProbeError: result.error }
      return { ...health }
    },
  },
}

const load = Module._load
Module._load = function (name, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(stubs, name)) return stubs[name]
  return load.call(this, name, parent, isMain)
}
const { GET } = require('../app/api/research/health/route.ts')
Module._load = load

const previousToken = process.env.OPS_HEALTH_TOKEN
process.env.OPS_HEALTH_TOKEN = 'fixture-health-token'

function request(query = '', token = 'fixture-health-token') {
  const headers = token === null ? {} : { 'x-ops-token': token }
  return new Request(`http://localhost/api/research/health${query}`, { headers })
}

test('research health endpoint requires the ops token', async () => {
  const unauthenticated = await GET(request('', null))
  assert.equal(unauthenticated.status, 401)
  assert.equal(unauthenticated.body.ok, false)
  const wrong = await GET(request('', 'wrong-token'))
  assert.equal(wrong.status, 401)
})

test('research health endpoint reports a healthy provider probe', async () => {
  probeResult = { ok: true, provider: 'fixture-free-model', latencyMs: 42, error: null, attempts: [] }
  const response = await GET(request('?probe=1'))
  assert.equal(response.status, 200)
  assert.equal(response.body.ok, true)
  assert.equal(response.body.probe.ok, true)
  assert.equal(response.body.probe.provider, 'fixture-free-model')
  assert.equal(recorded.at(-1).ok, true)
})

test('research health endpoint fails with 503 when every provider fails', async () => {
  const realNow = Date.now
  Date.now = () => realNow() + 61_000
  try {
    probeResult = { ok: false, provider: null, latencyMs: 90, error: 'all models failed: fixture', attempts: ['model-a: 404'] }
    const response = await GET(request('?probe=1'))
    assert.equal(response.status, 503)
    assert.equal(response.body.ok, false)
    assert.equal(response.body.probe.ok, false)
    assert.match(response.body.probe.error, /fixture/)
    assert.equal(recorded.at(-1).ok, false)
  } finally {
    Date.now = realNow
    if (previousToken === undefined) delete process.env.OPS_HEALTH_TOKEN
    else process.env.OPS_HEALTH_TOKEN = previousToken
  }
})
