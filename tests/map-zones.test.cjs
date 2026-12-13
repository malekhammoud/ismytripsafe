require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildMapZones, cleanArea, avoidReason } = require('../lib/map-zones.ts')

// /map lists the AI's districts and keys each button by the district name.
// Two zones can clean to the same label — "Centro (historic)" and
// "Centro — nightlife" both become "Centro" — which gave the list duplicate
// React keys and made `selected` ambiguous: a known producer of the commit-time
// `insertBefore` NotFoundError in production builds. `buildMapZones` must keep
// every name distinct and every click resolvable to exactly one zone.

function enrichment(overrides) {
  return { verdict: '', summary: '', scams: [], tips: [], ...overrides }
}

function keysFor(zones) {
  return zones.map((z, i) => `${z.name}-${z.level}-${i}`)
}

function activeZoneFor(zones, selected) {
  return zones.find((z) => z.name === selected) ?? null
}

test('districts that clean to the same label stay distinct', () => {
  const zones = buildMapZones(
    enrichment({
      mapZones: [
        { name: 'Centro (historic)', level: 'safe', note: 'Historic centre.' },
        { name: 'Centro — nightlife', level: 'avoid', note: 'Rowdy after dark.' },
      ],
    }),
  )

  assert.equal(zones.length, 2, 'no district is silently dropped')
  assert.equal(zones[0].name, 'Centro')
  assert.equal(zones[1].name, 'Centro (nightlife)', 'the qualifier keeps the second label distinct')
  assert.notEqual(zones[0].name, zones[1].name)
  assert.equal(new Set(zones.map((z) => z.name)).size, 2, 'names are unique')
  assert.equal(new Set(keysFor(zones)).size, 2, 'district React keys are unique')

  // Clicking either zone selects exactly the zone that was clicked.
  assert.deepEqual(activeZoneFor(zones, zones[1].name), zones[1])
  assert.deepEqual(activeZoneFor(zones, zones[0].name), zones[0])
  assert.equal(activeZoneFor(zones, 'Centro').level, 'safe')
})

test('an exact repeat of a district is rendered once', () => {
  const zones = buildMapZones(
    enrichment({
      mapZones: [
        { name: 'Centro', level: 'safe', note: 'first' },
        { name: 'Centro (historic)', level: 'safe', note: 'second' },
        { name: 'centro', level: 'safe', note: 'third' },
      ],
    }),
  )

  assert.deepEqual(
    zones.map((z) => z.name),
    ['Centro', 'Centro (historic)'],
    'a repeat of an existing label does not become a duplicate sibling',
  )
  assert.equal(zones[1].note, 'second', 'the first mention of each label wins')
})

test('the safe/avoid fallback for older cached reports is deduped too', () => {
  const zones = buildMapZones(
    enrichment({
      safeAreas: ['Centro', 'Trastevere'],
      avoidAreas: ['Centro (after dark)', 'Stazione Termini — pickpockets'],
    }),
  )

  assert.deepEqual(
    zones.map((z) => z.name),
    ['Centro', 'Trastevere', 'Centro (after dark)', 'Stazione Termini'],
  )
  assert.equal(new Set(zones.map((z) => z.name)).size, 4, 'every name is unique')
  assert.equal(new Set(keysFor(zones)).size, 4, 'every district key is unique')
  assert.equal(zones[1].level, 'safe')
  assert.equal(zones[2].level, 'avoid')
  assert.equal(zones[3].note, 'pickpockets')
})

test('helpers keep their geocoding behaviour', () => {
  assert.equal(cleanArea('Centro (historic)'), 'Centro')
  assert.equal(cleanArea('Centro — nightlife'), 'Centro')
  assert.equal(cleanArea('Centro - avoid after dark'), 'Centro')
  assert.equal(avoidReason('Stazione Termini — pickpockets'), 'pickpockets')
  assert.equal(avoidReason('No qualifier here'), 'Flagged to avoid by local intelligence.')
})

test('an empty enrichment produces no zones', () => {
  assert.deepEqual(buildMapZones(null), [])
  assert.deepEqual(buildMapZones(undefined), [])
  assert.deepEqual(buildMapZones(enrichment({})), [])
})
