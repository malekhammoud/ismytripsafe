require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { cityMetadataOverride } = require('../lib/seo/city-metadata.ts')
// The report route keys the override on `meta.path`; derive each expected path
// from the stored GeoPoint so a slug change cannot silently disable the copy.
const { pathForGeo } = require('../lib/reports.ts')

// Approved experiment: ten city reports that rank on page one but earn almost
// no clicks. `queryPhrase` is the wording the page is found for, which the
// description has to answer; `titlePhrase` is the same question in the title
// case the <title> uses; `countryMention` covers the searches that typed a
// country alongside the place name.
const TREATMENT = [
  {
    pagePath: '/south-africa/pretoria',
    city: 'Pretoria',
    countryCode: 'ZA',
    queryPhrase: /is pretoria safe/i,
    titlePhrase: /Is Pretoria Safe/,
    countryMention: /South African/,
  },
  {
    pagePath: '/india/amritsar',
    city: 'Amritsar',
    countryCode: 'IN',
    queryPhrase: /is amritsar safe/i,
    titlePhrase: /Is Amritsar Safe/,
    countryMention: /Indian/,
  },
  {
    pagePath: '/mexico/sinaloa',
    city: 'Sinaloa',
    countryCode: 'MX',
    queryPhrase: /is sinaloa safe/i,
    titlePhrase: /Is Sinaloa Safe/,
    countryMention: /Mexican/,
  },
  {
    pagePath: '/spain/ceuta',
    city: 'Ceuta',
    countryCode: 'ES',
    queryPhrase: /is ceuta safe/i,
    titlePhrase: /Is Ceuta Safe/,
    countryMention: /Spanish/,
  },
  {
    pagePath: '/united-states/brooklyn',
    city: 'Brooklyn',
    countryCode: 'US',
    queryPhrase: /is brooklyn safe/i,
    titlePhrase: /Is Brooklyn Safe/,
    countryMention: /New York City/,
  },
  {
    pagePath: '/united-states/key-largo',
    city: 'Key Largo',
    countryCode: 'US',
    queryPhrase: /is key largo safe/i,
    titlePhrase: /Is Key Largo Safe/,
    countryMention: /United States/,
  },
  {
    pagePath: '/peru/chiclayo',
    city: 'Chiclayo',
    countryCode: 'PE',
    queryPhrase: /is chiclayo safe/i,
    titlePhrase: /Is Chiclayo, Peru Safe/,
    countryMention: /Peruvian/,
  },
  {
    pagePath: '/bahamas/freeport',
    city: 'Freeport',
    countryCode: 'BS',
    queryPhrase: /is freeport safe/i,
    titlePhrase: /Is Freeport, Bahamas Safe/,
    countryMention: /Bahamas/,
  },
  {
    pagePath: '/dominican-republic/la-romana',
    city: 'La Romana',
    countryCode: 'DO',
    queryPhrase: /is la romana safe/i,
    titlePhrase: /Is La Romana Safe/,
    countryMention: /Dominican/,
  },
  {
    pagePath: '/brazil/paraty',
    city: 'Paraty',
    countryCode: 'BR',
    queryPhrase: /is paraty safe/i,
    titlePhrase: /Is Paraty, Brazil Safe/,
    countryMention: /Brazilian/,
  },
]

// Matched controls from the experiment. They must keep the shared template.
const CONTROL_PATHS = [
  '/afghanistan/herat',
  '/egypt/sharm-el-sheikh',
  '/guyana/georgetown',
  '/brazil/bel',
]

// Score width changes the rendered length, so every width is checked.
const SCORES = [0, 7, 42, 92, 100]
const YEAR = 2026
const SUFFIX = ' | IsMyTripSafe'
const MIN_DESCRIPTION = 140
const MAX_DESCRIPTION = 160

const read = (relative) =>
  fs.readFileSync(path.join(__dirname, '..', relative), 'utf8')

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

test('treatment titles answer the query and stay within 60 rendered characters', () => {
  for (const { pagePath, titlePhrase } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: YEAR, score })
      assert.ok(copy, `${pagePath} must have a metadata override`)
      const rendered = `${copy.title}${SUFFIX}`
      assert.ok(
        rendered.length <= 60,
        `${pagePath} at score ${score}: rendered title is ${rendered.length} chars — "${rendered}"`
      )
      assert.match(copy.title, titlePhrase, `${pagePath} leads with the search question`)
      assert.ok(copy.title.includes(String(YEAR)), `${pagePath} states the current year`)
      assert.doesNotMatch(copy.title, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
    }
  }
})

test('treatment descriptions fit the snippet window at any score width', () => {
  for (const { pagePath } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: YEAR, score })
      assert.ok(copy, `${pagePath} must have a metadata override`)
      assert.ok(
        copy.description.length >= MIN_DESCRIPTION &&
          copy.description.length <= MAX_DESCRIPTION,
        `${pagePath} at score ${score}: description is ${copy.description.length} chars — "${copy.description}"`
      )
      assert.ok(copy.description.includes(`${score}/100`), `${pagePath} states the live score`)
      assert.ok(copy.description.includes(String(YEAR)), `${pagePath} states the current year`)
      assert.doesNotMatch(copy.description, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
    }
  }
})

test('treatment descriptions answer the question they are found for', () => {
  for (const { pagePath, queryPhrase, countryMention } of TREATMENT) {
    const copy = cityMetadataOverride(pagePath, { year: YEAR, score: 92 })
    assert.match(copy.description, queryPhrase, `${pagePath} opens with the search question`)
    assert.match(copy.description, countryMention, `${pagePath} names the country it covers`)
    // Plain, honest snippet text: no markup, no keyword runs, no padding.
    assert.doesNotMatch(copy.description, /[<>{}*#|]/, `${pagePath} is plain text`)
    assert.doesNotMatch(copy.description, /\s{2,}/, `${pagePath} has no double spaces`)
    assert.match(copy.description, /\.$/, `${pagePath} is a complete sentence`)
    assert.equal(copy.description.trim(), copy.description, `${pagePath} has no padding`)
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

test('the rewrite is metadata-only: the visible report is untouched', () => {
  const page = read('app/[country]/[city]/page.tsx')
  // Metadata comes from the override; nothing else on the page reads it.
  assert.match(page, /cityMetadataOverride\(meta\.path/)
  assert.match(page, /override\?\.title \?\?/)
  assert.match(page, /override\?\.description \?\?/)
  assert.equal(
    (page.match(/cityMetadataOverride\(/g) || []).length,
    1,
    'the override is consulted once, in generateMetadata'
  )
  // The visible heading and the shared fallback stay as they were.
  assert.ok(page.includes('Is {meta.city} safe? {meta.flag}'))
  assert.ok(page.includes('metaDescription(report)'))
  assert.ok(page.includes('Safety Score ${meta.score}/100'))
})

test('the treatment copy is confined to the city metadata module', () => {
  const metadata = read('lib/seo/city-metadata.ts')
  assert.ok(metadata.includes('MetadataTemplate'))
  for (const { pagePath } of TREATMENT) {
    assert.ok(
      metadata.includes(`"${pagePath}"`),
      `${pagePath} must be keyed in lib/seo/city-metadata.ts`
    )
  }
  // The country hub route is out of scope for this experiment.
  assert.doesNotMatch(read('app/[country]/page.tsx'), /cityMetadataOverride/)
})
