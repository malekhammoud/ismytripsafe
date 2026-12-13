require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { cityMetadataOverride } = require('../lib/seo/city-metadata.ts')
// The report route keys its lookup on `meta.path`. Deriving each expected path
// from the stored GeoPoint catches a key that drifts from the slug and would
// silently leave the shared template in place.
const { pathForGeo } = require('../lib/reports.ts')

// Page-one reports from the experiment, with the query that earns them
// impressions but almost no clicks. `titlePhrase` is the wording the rewritten
// title has to echo, and `descriptionPhrase` is the same intent as it appears
// in the meta description.
const TREATMENT = [
  {
    pagePath: '/norway/oslo',
    city: 'Oslo',
    countryCode: 'NO',
    titlePhrase: /Oslo Crime Rate/,
    descriptionPhrase: /crime rate/i,
  },
  {
    pagePath: '/india/dharamshala',
    city: 'Dharamshala',
    countryCode: 'IN',
    titlePhrase: /Dharamshala/,
    descriptionPhrase: /Dharamshala/,
  },
  {
    pagePath: '/romania/craiova',
    city: 'Craiova',
    countryCode: 'RO',
    titlePhrase: /Craiova Crime Rate/,
    descriptionPhrase: /crime rate/i,
  },
  {
    pagePath: '/philippines/iloilo-city',
    city: 'Iloilo City',
    countryCode: 'PH',
    titlePhrase: /Is Iloilo City Safe/,
    descriptionPhrase: /Iloilo City safe/,
  },
  {
    pagePath: '/croatia/zagreb',
    city: 'Zagreb',
    countryCode: 'HR',
    titlePhrase: /Is Zagreb Safe/,
    descriptionPhrase: /Zagreb safe/,
  },
  {
    pagePath: '/canada/calgary',
    city: 'Calgary',
    countryCode: 'CA',
    titlePhrase: /Is Calgary Safe/,
    descriptionPhrase: /Calgary safe/,
  },
  {
    pagePath: '/france/montpellier',
    city: 'Montpellier',
    countryCode: 'FR',
    titlePhrase: /Is Montpellier Safe/,
    descriptionPhrase: /Montpellier safe/,
  },
  {
    pagePath: '/ukraine/dnipro',
    city: 'Dnipro',
    countryCode: 'UA',
    titlePhrase: /Is Dnipro Safe/,
    descriptionPhrase: /Dnipro safe/,
  },
  {
    pagePath: '/netherlands/rotterdam',
    city: 'Rotterdam',
    countryCode: 'NL',
    titlePhrase: /Is Rotterdam Safe/,
    descriptionPhrase: /Rotterdam safe/,
  },
  {
    pagePath: '/venezuela/maracaibo',
    city: 'Maracaibo',
    countryCode: 'VE',
    titlePhrase: /Is Maracaibo Safe/,
    descriptionPhrase: /Maracaibo safe/,
  },
]

// Matched controls from the experiment. They must keep the shared template.
const CONTROL_PATHS = [
  '/czechia/ostrava',
  '/taiwan/hualien-city',
  '/colombia/manizales',
  '/australia/sydney',
  '/canada/banff',
  '/brazil/armacao-dos',
]

// Score width changes rendered length, so every width is checked.
const SCORES = [0, 7, 42, 92, 100]
const YEAR = 2026
const SUFFIX = ' | IsMyTripSafe'

test('treatment paths are exactly the slug-derived city report paths', () => {
  for (const { pagePath, city, countryCode } of TREATMENT) {
    const derived = pathForGeo({ city, country: '', countryCode })
    assert.equal(
      derived,
      pagePath,
      `${city} (${countryCode}) resolves to ${derived}, but the override is keyed on ${pagePath}`
    )
  }
})

test('treatment titles echo the query intent and fit 60 rendered characters', () => {
  for (const { pagePath, titlePhrase } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: YEAR, score })
      assert.ok(copy, `${pagePath} must have a metadata override`)
      const rendered = `${copy.title}${SUFFIX}`
      assert.ok(
        rendered.length <= 60,
        `${pagePath} at score ${score}: rendered title is ${rendered.length} chars — "${rendered}"`
      )
      assert.ok(copy.title.includes(String(YEAR)), `${pagePath} states the current year`)
      assert.match(copy.title, titlePhrase, `${pagePath} echoes its query wording`)
      assert.doesNotMatch(copy.title, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
    }
  }
})

test('treatment descriptions keep the query intent, score and year within 140–160 chars', () => {
  for (const { pagePath, city, descriptionPhrase } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: YEAR, score })
      assert.ok(copy, `${pagePath} must have a metadata override`)
      assert.ok(
        copy.description.length >= 140 && copy.description.length <= 160,
        `${pagePath} at score ${score}: description is ${copy.description.length} chars — "${copy.description}"`
      )
      assert.ok(copy.description.includes(`${score}/100`), `${pagePath} states the live score`)
      assert.ok(copy.description.includes(String(YEAR)), `${pagePath} states the current year`)
      assert.ok(copy.description.includes(city), `${pagePath} names the city`)
      assert.match(copy.description, descriptionPhrase, `${pagePath} echoes its query wording`)
      assert.doesNotMatch(copy.description, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
    }
  }
})

test('each treatment page gets its own title and description', () => {
  const titles = new Set()
  const descriptions = new Set()
  for (const { pagePath } of TREATMENT) {
    const copy = cityMetadataOverride(pagePath, { year: YEAR, score: 92 })
    titles.add(copy.title)
    descriptions.add(copy.description)
  }
  assert.equal(titles.size, TREATMENT.length)
  assert.equal(descriptions.size, TREATMENT.length)
})

test('matched control pages keep the shared report template', () => {
  for (const pagePath of CONTROL_PATHS) {
    assert.equal(
      cityMetadataOverride(pagePath, { year: YEAR, score: 92 }),
      null,
      `${pagePath} is a control and must not receive rewritten metadata`
    )
  }
})

test('the city report route applies the copy only to metadata', () => {
  const page = fs.readFileSync(
    path.join(__dirname, '..', 'app/[country]/[city]/page.tsx'),
    'utf8'
  )
  assert.match(page, /cityMetadataOverride\(meta\.path/)
  assert.match(page, /override\?\.title \?\?/)
  assert.match(page, /override\?\.description \?\?/)
  // The visible report and its shared fallback stay untouched.
  assert.ok(page.includes('metaDescription(report)'))
  assert.ok(page.includes('Safety Score ${meta.score}/100'))
})
