require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { cityMetadataOverride } = require('../lib/seo/city-metadata.ts')
// The report route keys its lookup on `meta.path`, which is derived from the
// stored GeoPoint. Deriving each expected path here catches a key that drifts
// from the slug and would silently disable the rewrite.
const { pathForGeo } = require('../lib/reports.ts')

// Approved experiment (GSC, page one, ~0% CTR). `titleQuestion` is the exact
// question each page is found for; the title has to lead with it and the
// description has to answer it.
const TREATMENT = [
  {
    pagePath: '/japan/nagasaki',
    city: 'Nagasaki',
    countryCode: 'JP',
    titleQuestion: /^Is Nagasaki Safe\?/,
    descriptionQuestion: /^Is Nagasaki safe in \d{4}\?/,
  },
  {
    pagePath: '/brazil/santos',
    city: 'Santos',
    countryCode: 'BR',
    titleQuestion: /^Is Santos, Brazil Safe\?/,
    descriptionQuestion: /^Is Santos, Brazil safe in \d{4}\?/,
  },
  {
    pagePath: '/mexico/ensenada',
    city: 'Ensenada',
    countryCode: 'MX',
    titleQuestion: /^Is Ensenada Safe\?/,
    descriptionQuestion: /^Is Ensenada safe in \d{4}\?/,
  },
  {
    pagePath: '/united-states/hoboken',
    city: 'Hoboken',
    countryCode: 'US',
    titleQuestion: /^Is Hoboken, NJ Safe\?/,
    descriptionQuestion: /^Is Hoboken, NJ safe in \d{4}\?/,
  },
]

// Matched controls from the experiment: sibling city reports on the same
// route. They must keep the shared report template untouched.
const CONTROL_PATHS = [
  '/brazil/jericoacoara',
  '/poland/warsaw',
  '/zambia/livingstone',
  '/argentina/el-calafate',
]

// Score width changes the rendered description length, so every width is
// checked. The layout appends " | IsMyTripSafe" (15 chars) to the title.
const SCORES = [0, 7, 42, 92, 100]
const YEARS = [2026, 2027]
const SUFFIX = ' | IsMyTripSafe'
const RAW_TITLE_MAX = 45
const DESCRIPTION_MIN = 140
const DESCRIPTION_MAX = 160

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

test('treatment titles lead with the query and fit 60 characters with the suffix', () => {
  for (const { pagePath, titleQuestion } of TREATMENT) {
    for (const year of YEARS) {
      for (const score of SCORES) {
        const copy = cityMetadataOverride(pagePath, { year, score })
        assert.ok(copy, `${pagePath} must have a metadata rewrite`)
        // The old template carried the score in the title and overflowed the
        // snippet; keeping the raw title at 45 or fewer prevents a repeat.
        assert.ok(
          copy.title.length <= RAW_TITLE_MAX,
          `${pagePath} at score ${score}: raw title is ${copy.title.length} chars — "${copy.title}"`
        )
        const rendered = `${copy.title}${SUFFIX}`
        assert.ok(
          rendered.length <= 60,
          `${pagePath} at score ${score}: rendered title is ${rendered.length} chars — "${rendered}"`
        )
        assert.match(copy.title, titleQuestion, `${pagePath} opens with its query wording`)
        assert.ok(copy.title.includes(String(year)), `${pagePath} states the current year`)
        assert.doesNotMatch(copy.title, /\{[a-z]+\}/, `${pagePath} has an unfilled token`)
        assert.doesNotMatch(copy.title, /[<>]/, `${pagePath} title is plain text`)
      }
    }
  }
})

test('treatment descriptions fit 140–160 characters at any score width', () => {
  for (const { pagePath, descriptionQuestion } of TREATMENT) {
    for (const year of YEARS) {
      for (const score of SCORES) {
        const copy = cityMetadataOverride(pagePath, { year, score })
        assert.ok(copy, `${pagePath} must have a metadata rewrite`)
        assert.ok(
          copy.description.length >= DESCRIPTION_MIN &&
            copy.description.length <= DESCRIPTION_MAX,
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

test('the copy stays truthful: the score belongs to the city and the country is named', () => {
  for (const { pagePath } of TREATMENT) {
    for (const score of SCORES) {
      const copy = cityMetadataOverride(pagePath, { year: 2026, score })
      // The number is the city's own final index — never a country score.
      assert.ok(
        copy.description.includes(`${score}/100`),
        `${pagePath} reports the city's own score`
      )
      assert.doesNotMatch(
        copy.description,
        new RegExp(`${score}/100 for (Brazil|Japan|Mexico|the United States)`)
      )
      // No invented verdicts, ratings or promises beyond the report's data.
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
  assert.equal(cityMetadataOverride('/japan', { year: 2026, score: 92 }), null)
  assert.doesNotMatch(read('app/[country]/page.tsx'), /cityMetadataOverride/)
})
