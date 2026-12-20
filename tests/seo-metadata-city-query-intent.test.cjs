require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { cityMetadataOverride } = require('../lib/seo/city-metadata.ts')
// The city report route keys the override on `meta.path`, which is derived
// from the stored GeoPoint. Deriving each expected path here catches a key
// that drifts from the slug and would silently disable the rewrite.
const { pathForGeo } = require('../lib/reports.ts')

// Approved experiment: eight page-one city reports with impressions but
// almost no human-query clicks. Each title must lead with the question the
// page is found for and the description must answer it.
const TREATMENT = [
  {
    pagePath: '/brazil/porto-alegre',
    city: 'Porto Alegre',
    countryCode: 'BR',
    titleQuestion: /^Is Porto Alegre Safe\?/,
    descriptionQuestion: /^Is Porto Alegre safe in \d{4}\?/,
  },
  {
    pagePath: '/new-zealand/auckland',
    city: 'Auckland',
    countryCode: 'NZ',
    titleQuestion: /^Is Auckland Safe\?/,
    descriptionQuestion: /^Is Auckland safe in \d{4}\?/,
  },
  {
    pagePath: '/india/jammu',
    city: 'Jammu',
    countryCode: 'IN',
    titleQuestion: /^Is Jammu Safe\?/,
    descriptionQuestion: /^Is Jammu safe in \d{4}\?/,
  },
  {
    pagePath: '/israel/eilat',
    city: 'Eilat',
    countryCode: 'IL',
    titleQuestion: /^Is Eilat, Israel Safe\?/,
    descriptionQuestion: /^Is Eilat, Israel safe in \d{4}\?/,
  },
  {
    pagePath: '/guatemala/flores',
    city: 'Flores',
    countryCode: 'GT',
    titleQuestion: /^Is Flores, Guatemala Safe\?/,
    descriptionQuestion: /^Is Flores, Guatemala safe in \d{4}\?/,
  },
  {
    pagePath: '/brazil/recife',
    city: 'Recife',
    countryCode: 'BR',
    titleQuestion: /^Is Recife, Brazil Safe\?/,
    descriptionQuestion: /^Is Recife, Brazil safe in \d{4}\?/,
  },
  {
    pagePath: '/ukraine/lviv',
    city: 'Lviv',
    countryCode: 'UA',
    titleQuestion: /^Is Lviv Safe in \d{4}\?/,
    descriptionQuestion: /^Is Lviv safe in \d{4}\?/,
  },
  {
    pagePath: '/guatemala/quetzaltenango',
    city: 'Quetzaltenango',
    countryCode: 'GT',
    titleQuestion: /^Is Quetzaltenango Safe\?/,
    descriptionQuestion: /^Is Quetzaltenango safe in \d{4}\?/,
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

// Score width changes rendered length, so every width is checked.
const SCORES = [0, 7, 42, 92, 100]
const YEARS = [2026, 2027]
const SUFFIX = ' | IsMyTripSafe'
const MAX_TITLE = 60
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
      `${city} (${countryCode}) resolves to ${derived}, but the rewrite is keyed on ${pagePath}`
    )
  }
})

test('treatment titles answer the query and stay within 60 characters', () => {
  for (const { pagePath, titleQuestion } of TREATMENT) {
    for (const year of YEARS) {
      for (const score of SCORES) {
        const copy = cityMetadataOverride(pagePath, { year, score })
        assert.ok(copy, `${pagePath} must have a metadata rewrite`)
        const rendered = `${copy.title}${SUFFIX}`
        assert.ok(
          rendered.length <= MAX_TITLE,
          `${pagePath} at score ${score}: rendered title is ${rendered.length} chars — "${rendered}"`
        )
        assert.match(copy.title, titleQuestion, `${pagePath} leads with its query wording`)
        assert.ok(copy.title.includes(String(year)), `${pagePath} states the current year`)
        assert.doesNotMatch(copy.title, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
        assert.doesNotMatch(copy.title, /[<>]/, `${pagePath} title is plain text`)
      }
    }
  }
})

test('treatment descriptions answer the query within 140–160 characters', () => {
  for (const { pagePath, descriptionQuestion } of TREATMENT) {
    for (const year of YEARS) {
      for (const score of SCORES) {
        const copy = cityMetadataOverride(pagePath, { year, score })
        assert.ok(copy, `${pagePath} must have a metadata rewrite`)
        assert.ok(
          copy.description.length >= MIN_DESCRIPTION &&
            copy.description.length <= MAX_DESCRIPTION,
          `${pagePath} at score ${score}: description is ${copy.description.length} chars — "${copy.description}"`
        )
        assert.ok(copy.description.includes(`${score}/100`), `${pagePath} states the live score`)
        assert.ok(copy.description.includes(String(year)), `${pagePath} states the current year`)
        assert.match(
          copy.description,
          descriptionQuestion,
          `${pagePath} answers the same question the title asks`
        )
        assert.doesNotMatch(copy.description, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
        assert.doesNotMatch(copy.description, /[<>{}*#]/, `${pagePath} description is plain text`)
        assert.doesNotMatch(copy.description, /\s{2,}/, `${pagePath} has no double spaces`)
        assert.match(copy.description, /\.$/, `${pagePath} ends with a full stop`)
        assert.equal(copy.description.trim(), copy.description, `${pagePath} has no padding`)
      }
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

test('the copy stays truthful: no invented verdicts beyond the report data', () => {
  for (const { pagePath } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: 2026, score })
      assert.ok(
        copy.description.includes(`${score}/100`),
        `${pagePath} reports the city's own score`
      )
      assert.doesNotMatch(
        copy.description,
        /\b(safest|dangerous|100% safe|guaranteed|no risk|risk-free)\b/i,
        `${pagePath} avoids unverifiable safety claims`
      )
      assert.doesNotMatch(copy.title, /\b(safest|100% safe|guaranteed)\b/i)
    }
  }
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

test('the rewrite touches metadata only, never the visible report', () => {
  const page = read('app/[country]/[city]/page.tsx')
  // The override is applied solely to the <title> and description.
  assert.match(page, /cityMetadataOverride\(meta\.path/)
  assert.match(page, /override\?\.title \?\?/)
  assert.match(page, /override\?\.description \?\?/)
  // The shared fallback and the default description helper stay intact, and
  // the visible document keeps its safety score, verdict and health data.
  assert.ok(page.includes('metaDescription(report)'))
  assert.ok(page.includes('Safety Score ${meta.score}/100'))
  assert.ok(page.includes('{e.verdict} {e.summary}'))
  assert.ok(page.includes('Is {meta.city} safe? {meta.flag}'))
  assert.ok(page.includes('href: "#sec-health"'))
  // The copy is server-rendered metadata: no client-side swap, no cloaking.
  assert.doesNotMatch(page, /useEffect[\s\S]{0,200}document\.title/)
})

test('the country hub route stays outside the city rewrite', () => {
  assert.equal(cityMetadataOverride('/israel', { year: 2026, score: 92 }), null)
  assert.doesNotMatch(read('app/[country]/page.tsx'), /cityMetadataOverride/)
})
