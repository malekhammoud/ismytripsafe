require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { cityMetadataOverride } = require('../lib/seo/city-metadata.ts')
// The report route keys the override on `meta.path`, derived from the stored
// GeoPoint. Deriving each expected path here catches a slug drift that would
// silently leave the shared template in place.
const { pathForGeo } = require('../lib/reports.ts')

// Approved experiment: eight page-one city reports that earn almost no clicks.
// `titlePhrase` is the query wording the title must echo, `queryPhrase` is the
// same question in the description, and `countryMention` checks that the copy
// names the country it covers.
const TREATMENT = [
  {
    pagePath: '/brazil/porto-alegre',
    city: 'Porto Alegre',
    countryCode: 'BR',
    titlePhrase: /Is Porto Alegre, Brazil Safe\?/,
    queryPhrase: /Is Porto Alegre safe in \d{4}\?/,
    countryMention: /Brazilian/,
  },
  {
    pagePath: '/new-zealand/auckland',
    city: 'Auckland',
    countryCode: 'NZ',
    titlePhrase: /Is Auckland Safe\?/,
    queryPhrase: /Is Auckland safe in \d{4}\?/,
    countryMention: /New Zealand/,
  },
  {
    pagePath: '/india/jammu',
    city: 'Jammu',
    countryCode: 'IN',
    titlePhrase: /Is Jammu Safe in \d{4}\?/,
    queryPhrase: /Is Jammu safe in \d{4}\?/,
    countryMention: /Indian/,
  },
  {
    pagePath: '/israel/eilat',
    city: 'Eilat',
    countryCode: 'IL',
    titlePhrase: /Is Eilat, Israel Safe\?/,
    queryPhrase: /Is Eilat, Israel safe in \d{4}\?/,
    countryMention: /Israeli/,
  },
  {
    pagePath: '/guatemala/flores',
    city: 'Flores',
    countryCode: 'GT',
    titlePhrase: /Is Flores, Guatemala Safe\?/,
    queryPhrase: /Is Flores, Guatemala safe in \d{4}\?/,
    countryMention: /Guatemalan/,
  },
  {
    pagePath: '/brazil/recife',
    city: 'Recife',
    countryCode: 'BR',
    titlePhrase: /Is Recife, Brazil Safe\?/,
    queryPhrase: /Is Recife, Brazil safe in \d{4}\?/,
    countryMention: /Brazilian/,
  },
  {
    pagePath: '/ukraine/lviv',
    city: 'Lviv',
    countryCode: 'UA',
    titlePhrase: /Is Lviv Safe in \d{4}\?/,
    queryPhrase: /Is Lviv safe in \d{4}\?/,
    countryMention: /Ukrainian/,
  },
  {
    pagePath: '/guatemala/quetzaltenango',
    city: 'Quetzaltenango',
    countryCode: 'GT',
    titlePhrase: /Is Quetzaltenango, Guatemala Safe\?/,
    queryPhrase: /Is Quetzaltenango safe in \d{4}\?/,
    countryMention: /Guatemalan/,
  },
]

// Matched controls from the experiment. They must keep the shared template.
const CONTROL_PATHS = [
  '/germany/hanover',
  '/germany/cologne',
  '/france/annecy',
  '/south-africa/langebaan',
  '/south-africa/paarl',
  '/united-arab-emirates/ras-al-khaimah',
  '/russia/st-petersburg',
  '/israel/nazareth',
]

// Score width and year changes alter the rendered length, so every width is
// checked. The layout appends " | IsMyTripSafe" (15 chars) to the title.
const SCORES = [0, 7, 42, 92, 100]
const YEARS = [2026, 2027]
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

test('treatment titles echo the query and fit 60 rendered characters', () => {
  for (const { pagePath, titlePhrase } of TREATMENT) {
    for (const year of YEARS) {
      for (const score of SCORES) {
        const copy = cityMetadataOverride(pagePath, { year, score })
        assert.ok(copy, `${pagePath} must have a metadata override`)
        const rendered = `${copy.title}${SUFFIX}`
        assert.ok(
          rendered.length <= 60,
          `${pagePath} at score ${score}: rendered title is ${rendered.length} chars — "${rendered}"`
        )
        assert.ok(copy.title.includes(String(year)), `${pagePath} states the current year`)
        assert.match(copy.title, titlePhrase, `${pagePath} echoes its query wording`)
        assert.doesNotMatch(copy.title, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
        assert.doesNotMatch(copy.title, /[<>]/, `${pagePath} title is plain text`)
      }
    }
  }
})

test('treatment descriptions fit 140–160 characters at any score width', () => {
  for (const {
    pagePath,
    city,
    queryPhrase,
    countryMention,
  } of TREATMENT) {
    for (const year of YEARS) {
      for (const score of SCORES) {
        const copy = cityMetadataOverride(pagePath, { year, score })
        assert.ok(copy, `${pagePath} must have a metadata override`)
        assert.ok(
          copy.description.length >= MIN_DESCRIPTION &&
            copy.description.length <= MAX_DESCRIPTION,
          `${pagePath} at score ${score}: description is ${copy.description.length} chars — "${copy.description}"`
        )
        assert.ok(copy.description.includes(`${score}/100`), `${pagePath} states the live score`)
        assert.ok(copy.description.includes(String(year)), `${pagePath} states the current year`)
        assert.ok(copy.description.includes(city), `${pagePath} names the city`)
        assert.match(
          copy.description,
          queryPhrase,
          `${pagePath} answers the question it is found for`
        )
        assert.match(
          copy.description,
          countryMention,
          `${pagePath} names the country it covers`
        )
        assert.doesNotMatch(copy.description, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
        assert.doesNotMatch(
          copy.description,
          /[<>{}*#|]/,
          `${pagePath} description is plain text`
        )
        assert.doesNotMatch(copy.description, /\s{2,}/, `${pagePath} has no double spaces`)
        assert.match(copy.description, /\.$/, `${pagePath} ends with a full stop`)
        assert.equal(copy.description.trim(), copy.description, `${pagePath} has no padding`)
      }
    }
  }
})

test('the copy stays truthful: the score belongs to the city and no verdict is invented', () => {
  for (const { pagePath } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: 2026, score })
      assert.ok(copy.description.includes(`${score}/100`), `${pagePath} reports the city score`)
      assert.doesNotMatch(
        copy.description,
        /\b(safest|dangerous|100% safe|guaranteed|no risk|risk-free)\b/i,
        `${pagePath} avoids unverifiable safety claims`
      )
      assert.doesNotMatch(copy.title, /\b(safest|100% safe|guaranteed)\b/i)
    }
  }
})

test('each treatment page gets its own title and description', () => {
  const titles = new Set()
  const descriptions = new Set()
  for (const { pagePath } of TREATMENT) {
    const copy = cityMetadataOverride(pagePath, { year: 2026, score: 92 })
    titles.add(copy.title)
    descriptions.add(copy.description)
  }
  assert.equal(titles.size, TREATMENT.length)
  assert.equal(descriptions.size, TREATMENT.length)
})

test('matched control pages keep the shared report template', () => {
  const source = read('lib/seo/city-metadata.ts')
  for (const pagePath of CONTROL_PATHS) {
    assert.equal(
      cityMetadataOverride(pagePath, { year: 2026, score: 92 }),
      null,
      `${pagePath} is a control and must not receive rewritten metadata`
    )
    assert.ok(
      !source.includes(`"${pagePath}"`),
      `${pagePath} is a control and must not be keyed in the override map`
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
  // The shared fallback and visible report content stay as they were.
  assert.ok(page.includes('metaDescription(report)'))
  assert.ok(page.includes('Safety Score ${meta.score}/100'))
  assert.ok(page.includes('Is {meta.city} safe? {meta.flag}'))
  assert.ok(page.includes('href: "#sec-health"'))
  assert.doesNotMatch(page, /useEffect[\s\S]{0,200}document\.title/)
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
