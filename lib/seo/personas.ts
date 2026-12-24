// ─── Programmatic persona landing pages ───────────────────────────────
//
// Country hubs and city reports answer "is this place safe?". These pages
// answer the next question searchers actually type: "is Mexico safe for
// families / couples / women / solo travelers?".
//
// Content is deterministic and derived only from the same report cache the
// city/country pages use. No new facts, scores or advice are invented here:
// the persona score re-weights the existing report categories via
// lib/profile.ts, and the notes come from lib/personal-brief.ts.

import type { CachedReport } from "../cache"
import {
  computeCategories,
  computeFinalScore,
  type FinalScore,
  type CategoryScore,
} from "../safety-display"
import {
  personalizeScore,
  type PersonalScore,
  type TravelerProfile,
} from "../profile"
import type { ReportMeta } from "../reports"

export interface PersonaDefinition {
  slug: string
  label: string
  shortLabel: string
  queryLabel: string
  h1Label: string
  profile: TravelerProfile
  focus: string
  /** Short phrase for headings/cards. */
  cardDescription: string
}

export const PERSONAS: readonly PersonaDefinition[] = Object.freeze([
  Object.freeze({
    slug: "families",
    label: "Families",
    shortLabel: "Families",
    queryLabel: "families",
    h1Label: "families",
    profile: { party: "family", age: "30to49", style: "sightseeing", gender: "unspecified" },
    focus: "health care access, road safety, air quality and family-friendly districts",
    cardDescription: "Health care, road safety and child-friendly destinations",
  }),
  Object.freeze({
    slug: "couples",
    label: "Couples",
    shortLabel: "Couples",
    queryLabel: "couples",
    h1Label: "couples",
    profile: { party: "couple", age: "30to49", style: "sightseeing", gender: "unspecified" },
    focus: "street crime, distraction theft and safe areas for two travelers",
    cardDescription: "Street crime, scams and safe areas for two",
  }),
  Object.freeze({
    slug: "women",
    label: "Women",
    shortLabel: "Women",
    queryLabel: "women",
    h1Label: "women",
    profile: { party: "solo", age: "30to49", style: "sightseeing", gender: "female" },
    focus: "street safety after dark, sexual-violence indicators and local sentiment",
    cardDescription: "Safety after dark, local sentiment and safer districts",
  }),
  Object.freeze({
    slug: "solo-travelers",
    label: "Solo Travelers",
    shortLabel: "Solo",
    queryLabel: "solo travelers",
    h1Label: "solo travelers",
    profile: { party: "solo", age: "30to49", style: "sightseeing", gender: "unspecified" },
    focus: "street crime, transport safety and confidence traveling alone",
    cardDescription: "Street crime, transport and traveling alone",
  }),
])

const BY_SLUG = new Map(PERSONAS.map((persona) => [persona.slug, persona]))

/**
 * Initial launch cohort for programmatic persona pages. Kept explicit so the
 * growth engine can add countries in reviewed PRs instead of publishing
 * hundreds of untested templated pages at once.
 */
export const LAUNCHED_PERSONA_COUNTRIES: ReadonlySet<string> = new Set([
  "united-states",
  "south-africa",
  "france",
  "canada",
  "india",
  "germany",
  "brazil",
  "mexico",
  "china",
  "argentina",
  "italy",
  "australia",
  "philippines",
  "japan",
  "spain",
  "turkiye",
  "sweden",
  "united-kingdom",
  "greece",
  "norway",
  "russia",
  "malaysia",
  "ukraine",
  "thailand",
  "dominican-republic",
  "netherlands",
  "finland",
  "switzerland",
  "morocco",
  "portugal",
  "colombia",
])

export function getPersona(slug: string): PersonaDefinition | null {
  return BY_SLUG.get(String(slug ?? "").toLowerCase()) ?? null
}

export function isPersonaSlug(slug: string): boolean {
  return getPersona(slug) !== null
}

export function personaPath(countrySlug: string, personaSlug: string): string {
  return `/${String(countrySlug).toLowerCase()}/${String(personaSlug).toLowerCase()}`
}

export function isPersonaPathLaunched(countrySlug: string, personaSlug?: string): boolean {
  const country = String(countrySlug ?? "").toLowerCase()
  if (!LAUNCHED_PERSONA_COUNTRIES.has(country)) return false
  return personaSlug === undefined ? true : isPersonaSlug(personaSlug)
}

export function launchedPersonasForCountry(countrySlug: string): PersonaDefinition[] {
  return isPersonaPathLaunched(countrySlug) ? [...PERSONAS] : []
}

export function launchedPersonaPathsForCountry(countrySlug: string): string[] {
  const country = String(countrySlug ?? "").toLowerCase()
  return isPersonaPathLaunched(country)
    ? PERSONAS.map((persona) => personaPath(country, persona.slug))
    : []
}

export interface PersonaScores {
  final: FinalScore
  persona: PersonalScore
  categories: CategoryScore[]
}

/** Deterministic persona re-weighting of a cached report. */
export function computePersonaScores(
  report: CachedReport,
  persona: PersonaDefinition
): PersonaScores {
  const final = computeFinalScore(
    report.bundle.safety,
    report.enrichment,
    report.bundle.geo?.countryCode
  )
  const categories = computeCategories(report.bundle.safety.signals, report.enrichment)
  const personaScore = personalizeScore(final, categories, persona.profile)
  return { final, persona: personaScore, categories }
}

export interface PersonaCityScore {
  meta: ReportMeta
  general: number
  persona: number
  level: string
  drivers: string[]
}

/**
 * Rank a subset of a country's cities for a persona. The caller supplies the
 * already-loaded reports so this stays deterministic and testable offline.
 */
export function rankCitiesForPersona(
  persona: PersonaDefinition,
  entries: { meta: ReportMeta; report: CachedReport }[]
): PersonaCityScore[] {
  return entries
    .map(({ meta, report }) => {
      const scores = computePersonaScores(report, persona)
      return {
        meta,
        general: scores.final.index,
        persona: scores.persona.index,
        level: scores.persona.level,
        drivers: scores.persona.drivers,
      }
    })
    .sort(
      (a, b) =>
        b.persona - a.persona ||
        b.general - a.general ||
        a.meta.city.localeCompare(b.meta.city)
    )
}

function trimWords(text: string, max: number): string {
  const value = text.trim().replace(/\s+/g, " ")
  if (value.length <= max) return value
  return value.slice(0, max).replace(/[\s,;:.-]+\S*$/, "").trim()
}

/** Search-result title kept within the ~60-char layout limit after suffix. */
export function personaMetadataTitle(
  country: string,
  persona: PersonaDefinition,
  year: number | string
): string {
  const candidates = [
    `Is ${country} Safe for ${persona.label}? ${year}`,
    `Is ${country} Safe for ${persona.label}?`,
    `${country} Safety for ${persona.shortLabel} ${year}`,
    `${country} Safety for ${persona.shortLabel}`,
  ]
  const found = candidates.find((candidate) => candidate.length <= 45)
  return found ?? trimWords(candidates[candidates.length - 1], 45)
}

/** Meta description kept in the 120-170 char window used by the growth gate. */
export function personaMetadataDescription({
  country,
  persona,
  personaScore,
  topCity,
  year,
}: {
  country: string
  persona: PersonaDefinition
  personaScore: number
  topCity?: string | null
  year: number | string
}): string {
  const cityPhrase = topCity ? `safest cities such as ${topCity}` : "its assessed destinations"
  const candidates = [
    `Is ${country} safe for ${persona.queryLabel} in ${year}? Personalized safety score ${personaScore}/100, ${cityPhrase}, advisories, health notices and practical safety data.`,
    `Is ${country} safe for ${persona.queryLabel} in ${year}? Personalized safety score ${personaScore}/100, ${cityPhrase}, advisories and practical safety data.`,
    `Is ${country} safe for ${persona.queryLabel} in ${year}? Personalized safety score ${personaScore}/100, ${cityPhrase}, advisories and safety data.`,
    `Is ${country} safe for ${persona.queryLabel} in ${year}? Personalized safety score ${personaScore}/100 with advisories, health notices and safety data for ${persona.queryLabel}.`,
  ]
  const preferred =
    candidates.find((value) => value.length >= 140 && value.length <= 160) ??
    candidates.find((value) => value.length >= 120 && value.length <= 170) ??
    candidates[candidates.length - 1]
  if (preferred.length >= 120 && preferred.length <= 170) return preferred
  if (preferred.length > 170) return `${trimWords(preferred, 167)}...`
  return trimWords(
    `${preferred} Updated ${year} travel safety data from public advisories and local reporting.`,
    170
  )
}
