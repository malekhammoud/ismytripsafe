require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { destinationsMetadata } = require('../lib/seo/destinations-metadata.ts')

// Approved experiment: /destinations is the treatment, three matched city
// reports are the controls. The page's description used to run to ~205
// characters, so search engines truncated it before its point landed.
const TREATMENT_PATH = '/destinations'
// /india/jammu was promoted to treatment by a later city-report experiment.
const CONTROL_PATHS = ['/spain/malaga', '/germany/mannheim']

// A four-digit year is what generateMetadata passes; several are checked so a
// future year cannot silently push the description past the snippet width.
const YEARS = [2025, 2026, 2027, 2030]

const MIN_DESCRIPTION = 140
const MAX_DESCRIPTION = 160

const read = (relative) =>
  fs.readFileSync(path.join(__dirname, '..', relative), 'utf8')

test('the destinations description fits the 140–160 character snippet window', () => {
  for (const year of YEARS) {
    const { description } = destinationsMetadata({ year })
    assert.ok(
      description.length >= MIN_DESCRIPTION &&
        description.length <= MAX_DESCRIPTION,
      `${TREATMENT_PATH} in ${year}: description is ${description.length} chars — "${description}"`
    )
  }
})

test('the destinations description keeps every claim it makes', () => {
  const { description } = destinationsMetadata({ year: 2026 })
  // Coverage and the query the page answers.
  assert.match(description, /every destination/i, 'keeps the coverage claim')
  assert.match(description, /safety scores/i, 'keeps the safety-score claim')
  assert.match(description, /globe/i, 'keeps the globe hook')
  // Sources, still described as they are on /methodology.
  assert.match(description, /official advisories/i, 'keeps the advisory sources')
  assert.match(description, /crime/i, 'keeps the crime data')
  assert.match(description, /governance/i, 'keeps the governance data')
  assert.match(description, /research/i, 'keeps the field research')
  // Shape: a filled year, no template leftovers, no markup, no padding.
  assert.ok(description.includes('2026'), 'states the current year')
  assert.doesNotMatch(description, /\{[a-z]+\}/, 'has an unfilled token')
  assert.doesNotMatch(description, /[<>{}*#]/, 'is plain text')
  assert.doesNotMatch(description, /\s{2,}/, 'has no double spaces')
  assert.match(description, /\.$/, 'is a complete sentence')
  assert.equal(description.trim(), description, 'has no padding whitespace')
})

test('the destinations title keeps its wording and the current year', () => {
  const { title } = destinationsMetadata({ year: 2026 })
  assert.match(title, /^The Safety Globe 2026 — Every Destination, Scored$/)
  assert.doesNotMatch(title, /\{[a-z]+\}/, 'has an unfilled token')
})

test('the year is interpolated, so the copy never goes stale', () => {
  for (const year of YEARS) {
    const { title, description } = destinationsMetadata({ year })
    assert.ok(title.includes(String(year)), 'title carries the year')
    assert.ok(description.includes(String(year)), 'description carries the year')
    assert.equal(description.length, destinationsMetadata({ year: 2026 }).description.length)
  }
})

test('the destinations route renders the shared copy as its metadata', () => {
  const page = read('app/destinations/page.tsx')
  assert.match(page, /from "@\/lib\/seo\/destinations-metadata"/)
  assert.match(page, /destinationsMetadata\(\{ year \}\)/)
  assert.match(page, /title,/)
  assert.match(page, /description,/)
  // The old over-long sentence must not creep back in.
  assert.doesNotMatch(page, /live environmental feeds/)
})

test('the change is metadata-only: the visible page is untouched', () => {
  const page = read('app/destinations/page.tsx')
  // Masthead, globe and the server-rendered crawlable index all stay.
  assert.ok(page.includes('Every destination we&apos;ve checked, on one globe'))
  assert.ok(page.includes("independent safety reports across"))
  assert.ok(page.includes('<GlobeExplorer payload={payload} />'))
  assert.ok(page.includes('The full index'))
  assert.ok(page.includes('prefetch={false}'))
})

test('matched control pages keep their shared metadata templates', () => {
  const cityRoute = read('app/[country]/[city]/page.tsx')
  const countryRoute = read('app/[country]/page.tsx')
  // The destinations override is scoped to /destinations; it must not leak
  // into the report routes that render the control pages.
  assert.doesNotMatch(cityRoute, /destinations-metadata/)
  assert.doesNotMatch(cityRoute, /destinationsMetadata/)
  assert.doesNotMatch(countryRoute, /destinations-metadata/)
  assert.doesNotMatch(countryRoute, /destinationsMetadata/)
  // The shared report template that serves the controls is still wired up.
  assert.ok(cityRoute.includes('cityMetadataOverride(meta.path'))
  assert.ok(cityRoute.includes('metaDescription(report)'))
  for (const controlPath of CONTROL_PATHS) {
    // Controls come from the report cache, so no copy is keyed to their path.
    assert.ok(
      !read('lib/seo/city-metadata.ts').includes(`"${controlPath}"`),
      `${controlPath} is a control and must not receive rewritten copy`
    )
  }
})
