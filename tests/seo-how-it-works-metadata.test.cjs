require('../scripts/typescript-worker.cjs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { HOW_IT_WORKS_DESCRIPTION } = require('../lib/seo/how-it-works-metadata.ts')

// Approved experiment: /how-it-works is the treatment; /credits, /kyrgyzstan
// and /gabon are the matched controls. The page's description used to run to
// 200 characters, so search engines truncated it before the stoplight and the
// chatbot comparison — the parts a reader scans for — appeared in the snippet.
const TREATMENT_PATH = '/how-it-works'
const CONTROL_PATHS = ['/credits', '/kyrgyzstan', '/gabon']

const MIN_DESCRIPTION = 140
const MAX_DESCRIPTION = 160

const read = (relative) =>
  fs.readFileSync(path.join(__dirname, '..', relative), 'utf8')

test('the how-it-works description fits the 140–160 character snippet window', () => {
  assert.ok(
    HOW_IT_WORKS_DESCRIPTION.length >= MIN_DESCRIPTION &&
      HOW_IT_WORKS_DESCRIPTION.length <= MAX_DESCRIPTION,
    `${TREATMENT_PATH}: description is ${HOW_IT_WORKS_DESCRIPTION.length} chars — "${HOW_IT_WORKS_DESCRIPTION}"`
  )
})

test('the how-it-works description keeps every claim it makes', () => {
  const description = HOW_IT_WORKS_DESCRIPTION
  // The page is a reading guide: the rating, the five sub-scores behind it,
  // the stoplight, and the comparison the page actually answers.
  assert.match(description, /IsMyTripSafe/, 'names the product')
  assert.match(description, /read/i, 'keeps the reading-guide promise')
  assert.match(description, /headline rating/i, 'keeps the headline rating')
  assert.match(description, /five scores/i, 'keeps the five sub-categories')
  assert.match(description, /green\/yellow\/red stoplight/i, 'keeps the stoplight')
  assert.match(description, /chatbot/i, 'keeps the chatbot comparison')
  // Shape: plain text, no template leftovers, no markup, no padding.
  assert.doesNotMatch(description, /\{[a-z]+\}/, 'has an unfilled token')
  assert.doesNotMatch(description, /[<>{}*#]/, 'is plain text')
  assert.doesNotMatch(description, /\s{2,}/, 'has no double spaces')
  assert.match(description, /\.$/, 'is a complete sentence')
  assert.equal(description.trim(), description, 'has no padding whitespace')
})

test('the existing title keeps its wording and is generated with the year', () => {
  const page = read('app/how-it-works/page.tsx')
  assert.ok(
    page.includes('Reading Your Travel Safety Report'),
    'the ranking title wording is preserved'
  )
  assert.match(page, /title: `How to Use IsMyTripSafe \(\$\{year\}\)/, 'title carries the year')
})

test('the how-it-works route renders the shared description as its metadata', () => {
  const page = read('app/how-it-works/page.tsx')
  assert.match(
    page,
    /from "@\/lib\/seo\/how-it-works-metadata"/,
    'the route imports the shared copy'
  )
  assert.match(page, /description: HOW_IT_WORKS_DESCRIPTION,/, 'metadata uses it')
  // The old over-long sentence must not creep back in.
  assert.doesNotMatch(
    page,
    /green\/yellow\/red stoplight, how the score is built from real databases/,
    'the truncated sentence is gone'
  )
})

test('the change is metadata-only: the visible page is untouched', () => {
  const page = read('app/how-it-works/page.tsx')
  // Server-rendered, crawlable, accessible content all stays in place.
  assert.ok(page.includes('How to use IsMyTripSafe'), 'H1 stays')
  assert.ok(page.includes('How do I use it?'), 'first question stays')
  assert.ok(page.includes('Why not ChatGPT?'), 'chatbot section stays')
  assert.ok(page.includes('<StoplightStrip stacked />'), 'stoplight strip stays')
  assert.ok(page.includes('href="/methodology"'), 'methodology link stays')
  assert.ok(page.includes('<SeoFooter />'), 'footer stays')
  // No hidden text, no keyword list.
  assert.doesNotMatch(page, /sr-only|\bhidden\b|aria-hidden/)
})

test('matched control pages keep their own metadata templates', () => {
  // /credits is a static page with its own description; it must not import
  // the treatment copy.
  const credits = read('app/credits/page.tsx')
  assert.ok(credits.includes('Every photograph used on IsMyTripSafe'))
  assert.doesNotMatch(credits, /how-it-works-metadata|HOW_IT_WORKS_DESCRIPTION/)

  // /kyrgyzstan and /gabon are country hubs served by the shared route; the
  // treatment module is scoped to /how-it-works and never reaches them.
  for (const route of ['app/[country]/page.tsx', 'app/[country]/[city]/page.tsx']) {
    const page = read(route)
    assert.doesNotMatch(page, /how-it-works-metadata|HOW_IT_WORKS_DESCRIPTION/)
  }

  // Only the treatment page consumes the shared copy.
  const treatmentPage = read('app/how-it-works/page.tsx')
  assert.ok(treatmentPage.includes('HOW_IT_WORKS_DESCRIPTION'))
  for (const controlPath of CONTROL_PATHS) {
    assert.ok(
      !read('lib/seo/how-it-works-metadata.ts').includes(`"${controlPath}"`),
      `${controlPath} is a control and must not be keyed into the copy module`
    )
  }
})
