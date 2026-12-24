require("../scripts/typescript-worker.cjs")
const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const {
  PERSONAS,
  LAUNCHED_PERSONA_COUNTRIES,
  getPersona,
  isPersonaSlug,
  isPersonaPathLaunched,
  launchedPersonaPathsForCountry,
  personaMetadataDescription,
  personaMetadataTitle,
  personaPath,
} = require("../lib/seo/personas.ts")

const SUFFIX = " | IsMyTripSafe"

test("persona definitions map to deterministic traveler profiles and routes", () => {
  assert.deepEqual(PERSONAS.map((p) => p.slug), ["families", "couples", "women", "solo-travelers"])
  assert.equal(getPersona("families").profile.party, "family")
  assert.equal(getPersona("women").profile.gender, "female")
  assert.equal(getPersona("couples").profile.party, "couple")
  assert.equal(getPersona("solo-travelers").profile.party, "solo")
  assert.equal(isPersonaSlug("families"), true)
  assert.equal(isPersonaSlug("cancun"), false)
  assert.equal(personaPath("mexico", "families"), "/mexico/families")
})

test("Mexico persona cluster is launched and linked through the hub and city pages", () => {
  assert.equal(LAUNCHED_PERSONA_COUNTRIES.has("mexico"), true)
  assert.equal(isPersonaPathLaunched("mexico", "families"), true)
  assert.equal(isPersonaPathLaunched("mexico", "women"), true)
  assert.equal(isPersonaPathLaunched("not-a-country", "families"), false)
  assert.deepEqual(launchedPersonaPathsForCountry("mexico"), [
    "/mexico/families",
    "/mexico/couples",
    "/mexico/women",
    "/mexico/solo-travelers",
  ])
  assert.deepEqual(launchedPersonaPathsForCountry("not-a-country"), [])

  const countryPage = fs.readFileSync(path.join(__dirname, "..", "app/[country]/page.tsx"), "utf8")
  const cityPage = fs.readFileSync(path.join(__dirname, "..", "app/[country]/[city]/page.tsx"), "utf8")
  const sitemap = fs.readFileSync(path.join(__dirname, "..", "app/sitemap.ts"), "utf8")
  assert.match(countryPage, /<PersonaLinks countrySlug=\{hub\.countrySlug\}/)
  assert.match(cityPage, /<PersonaLinks\s+countrySlug=\{meta\.countrySlug\}/)
  assert.match(sitemap, /launchedPersonaPathsForCountry/)
  for (const slug of ["families", "couples", "women", "solo-travelers"]) {
    assert.ok(
      fs.existsSync(path.join(__dirname, "..", "app/[country]", slug, "page.tsx")),
      `missing persona route: ${slug}`
    )
  }
})

test("persona metadata titles and descriptions stay inside search-result bounds", () => {
  const countries = [
    "Mexico",
    "United States",
    "United Kingdom",
    "Dominican Republic",
    "South Africa",
  ]
  for (const country of countries) {
    for (const persona of PERSONAS) {
      for (const score of [0, 42, 100]) {
        const title = personaMetadataTitle(country, persona, 2026)
        assert.ok(
          `${title}${SUFFIX}`.length <= 60,
          `${country}/${persona.slug} title too long: "${title}${SUFFIX}"`
        )
        const description = personaMetadataDescription({
          country,
          persona,
          personaScore: score,
          topCity: "San Miguel de Cozumel",
          year: 2026,
        })
        assert.ok(
          description.length >= 120 && description.length <= 170,
          `${country}/${persona.slug} description length ${description.length}: ${description}`
        )
        assert.doesNotMatch(description, /\{[a-z]+\}/)
        assert.match(description, new RegExp(`${score}/100`))
      }
    }
  }
})

test("persona landing page uses deterministic report data, no FAQ schema, and cluster links", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "components/seo/PersonaLanding.tsx"),
    "utf8"
  )
  assert.match(source, /computePersonaScores/)
  assert.match(source, /buildPersonalBrief/)
  assert.match(source, /<PersonaLinks/)
  assert.match(source, /CollectionPage/)
  assert.doesNotMatch(source, /FAQPage/)
  assert.match(source, /notFound\(\)/)
})
