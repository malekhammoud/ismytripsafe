import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"
import type { ReactNode } from "react"
import { ArrowRight, SlidersHorizontal } from "lucide-react"
import { readCacheAnyAge, type CachedReport } from "@/lib/cache"
import { getCountryHub, type CountryHub, type ReportMeta } from "@/lib/reports"
import { LEVELS, levelFromIndex } from "@/lib/safety-display"
import type { SafetySignal } from "@/lib/types"
import {
  computePersonaScores,
  getPersona,
  isPersonaPathLaunched,
  personaMetadataDescription,
  personaMetadataTitle,
  personaPath,
  rankCitiesForPersona,
  type PersonaCityScore,
  type PersonaDefinition,
} from "@/lib/seo/personas"
import { buildPersonalBrief } from "@/lib/personal-brief"
import { absUrl, humanDate } from "@/lib/site"
import {
  WEBSITE_ID,
  breadcrumbNode,
  graph,
  organizationNode,
  websiteNode,
} from "@/lib/seo/jsonld"
import {
  Breadcrumbs,
  DocSection,
  FaqList,
  ReportDoc,
  ScoreBadge,
  SeoFooter,
  SignalTable,
  SiteHeader,
  sectionNumberer,
  type Crumb,
} from "./shared"
import { PersonaLinks } from "./PersonaLinks"

interface PersonaData {
  hub: CountryHub
  persona: PersonaDefinition
  countryReport: CachedReport | null
  representative: { meta: ReportMeta; report: CachedReport }
  briefSource: { meta: ReportMeta; report: CachedReport }
  topCities: PersonaCityScore[]
  generalScore: number
  personaScore: number
  personaDrivers: string[]
  scoreBasis: string
  topCity: PersonaCityScore | null
}

const PERSONA_SIGNAL_KEYS: Record<string, string[]> = {
  families: ["hospitals", "road_deaths", "air_quality", "safe_walking_dark"],
  couples: ["safe_walking_dark", "rule_of_law", "bribery_contact_rate", "homicide"],
  women: ["safe_walking_dark", "sexual_violence", "rule_of_law", "homicide"],
  "solo-travelers": ["safe_walking_dark", "rule_of_law", "bribery_contact_rate", "homicide"],
}

const load = cache(async (countrySlug: string, slug: string): Promise<PersonaData | null> => {
  const country = countrySlug.toLowerCase()
  const persona = getPersona(slug)
  if (!persona || !isPersonaPathLaunched(country, persona.slug)) return null
  const hub = await getCountryHub(country)
  if (!hub) return null

  const countryReport = hub.countryReport ? await readCacheAnyAge(hub.countryReport.key) : null
  const candidates = hub.cities.slice(0, 24)
  const loaded: { meta: ReportMeta; report: CachedReport }[] = []
  await Promise.all(
    candidates.map(async (meta) => {
      const report = await readCacheAnyAge(meta.key)
      if (report) loaded.push({ meta, report })
    })
  )

  const representative =
    (countryReport && hub.countryReport
      ? { meta: hub.countryReport, report: countryReport }
      : loaded[0]) ?? null
  if (!representative) return null

  const topCities = rankCitiesForPersona(persona, loaded)
  const topCity = topCities[0] ?? null
  const cityMetaByPath = new Map(loaded.map((entry) => [entry.meta.path, entry]))
  const briefSource = (topCity && cityMetaByPath.get(topCity.meta.path)) || representative

  const nationalScores = countryReport ? computePersonaScores(countryReport, persona) : null
  const generalScore = nationalScores?.final.index ?? hub.avgScore ?? representative.meta.score
  const personaScore =
    nationalScores?.persona.index ??
    (topCities.length > 0
      ? Math.round(topCities.reduce((sum, item) => sum + item.persona, 0) / topCities.length)
      : generalScore)
  const personaDrivers = nationalScores?.persona.drivers ?? topCity?.drivers ?? []
  const scoreBasis = countryReport
    ? `the ${hub.country} country report`
    : `the ${loaded.length} ${hub.country} destination reports we assessed`

  return {
    hub,
    persona,
    countryReport,
    representative,
    briefSource,
    topCities,
    generalScore,
    personaScore,
    personaDrivers,
    scoreBasis,
    topCity,
  }
})

export async function buildPersonaMetadata(
  params: Promise<{ country: string }>,
  slug: string
): Promise<Metadata> {
  const { country } = await params
  const data = await load(country, slug)
  if (!data) return { title: "Not found" }
  const { hub, persona, generalScore, personaScore, topCity } = data
  const year = new Date(hub.updatedAt).getFullYear()
  const title = personaMetadataTitle(hub.country, persona, year)
  const description = personaMetadataDescription({
    country: hub.country,
    persona,
    personaScore,
    topCity: topCity?.meta.city ?? null,
    year,
  })
  const path = personaPath(hub.countrySlug, persona.slug)
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: absUrl(path),
      siteName: "IsMyTripSafe",
      type: "article",
    },
    twitter: { card: "summary_large_image" },
    other: {
      "persona-score": `${personaScore}/100`,
      "general-score": `${generalScore}/100`,
    },
  }
}

function signalByKey(signals: SafetySignal[], key: string): SafetySignal | null {
  return signals.find((signal) => signal.key === key && signal.score != null) ?? null
}

function personaSignals(signals: SafetySignal[], slug: string): SafetySignal[] {
  const keys = PERSONA_SIGNAL_KEYS[slug] ?? []
  return keys
    .map((key) => signalByKey(signals, key))
    .filter((signal): signal is SafetySignal => signal !== null)
    .slice(0, 5)
}

export async function PersonaPage({
  params,
  slug,
}: {
  params: Promise<{ country: string }>
  slug: string
}) {
  const { country } = await params
  const data = await load(country, slug)
  if (!data) notFound()
  const {
    hub,
    persona,
    countryReport,
    briefSource,
    topCities,
    generalScore,
    personaScore,
    personaDrivers,
    scoreBasis,
    topCity,
  } = data

  const year = new Date(hub.updatedAt).getFullYear()
  const path = personaPath(hub.countrySlug, persona.slug)
  const title = personaMetadataTitle(hub.country, persona, year)
  const description = personaMetadataDescription({
    country: hub.country,
    persona,
    personaScore,
    topCity: topCity?.meta.city ?? null,
    year,
  })
  const rawSafety = (countryReport ?? briefSource.report).bundle.safety
  const advisories = rawSafety.advisories
  const usAdv = advisories.find((advisory) => advisory.sourceShort === "US" && advisory.level != null)
  const healthNotices = rawSafety.health.filter((notice) => notice.scope !== "global").slice(0, 4)
  const globalNotices = rawSafety.health.filter((notice) => notice.scope === "global").slice(0, 3)
  const pathSignals = personaSignals(rawSafety.signals, persona.slug)
  const brief = buildPersonalBrief(persona.profile, briefSource.report.bundle, briefSource.report.enrichment)
  const intel = briefSource.report.enrichment
  const zones = (intel.mapZones ?? []).filter((zone) => zone.level !== "safe").slice(0, 5)
  const level = LEVELS[levelFromIndex(personaScore)]
  const topCityLink = topCity ? (
    <Link
      prefetch={false}
      href={topCity.meta.path}
      className="font-medium text-[var(--accent-deep)] hover:underline"
    >
      {topCity.meta.city}
    </Link>
  ) : null

  const trail: Crumb[] = [
    { name: "Home", href: "/" },
    { name: "Destinations", href: "/destinations" },
    { name: hub.country, href: `/${hub.countrySlug}` },
    { name: `For ${persona.label}`, href: path },
  ]

  const topCityList = topCities.slice(0, 8)
  const jsonLd = graph(
    organizationNode(),
    websiteNode(),
    breadcrumbNode(trail),
    {
      "@type": "CollectionPage",
      "@id": `${absUrl(path)}#page`,
      name: title,
      description,
      url: absUrl(path),
      isPartOf: { "@id": WEBSITE_ID },
      about: {
        "@type": "Country",
        name: hub.country,
        address: { "@type": "PostalAddress", addressCountry: hub.countryCode },
      },
      dateModified: hub.updatedAt,
      mainEntity: {
        "@type": "ItemList",
        itemListElement: topCityList.map((item, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absUrl(item.meta.path),
          name: `${item.meta.city}, ${hub.country}`,
        })),
      },
      publisher: { "@type": "Organization", name: "IsMyTripSafe" },
    }
  )

  const personalizeHref = `/?place=${encodeURIComponent(hub.country)}`
  const num = sectionNumberer(0)

  const faqItems: { q: string; a: ReactNode }[] = [
    {
      q: `Is ${hub.country} safe for ${persona.queryLabel} in ${year}?`,
      a: (
        <p>
          {usAdv
            ? `The U.S. State Department currently rates ${hub.country} Level ${usAdv.level} — ${usAdv.levelLabel}. `
            : ""}
          On the IsMyTripSafe index, {hub.country} scores {generalScore}/100 overall and {personaScore}/100
          when weighted for {persona.queryLabel} ({level.label.toLowerCase()}).{" "}
          {topCity ? (
            <>
              Our highest-ranked {hub.country} destination for {persona.queryLabel} is {topCityLink} at{" "}
              {topCity.persona}/100.{" "}
            </>
          ) : null}
          This is general safety information based on named public sources and current field
          research, not legal, medical or security advice; check your own government&apos;s advisory
          before booking.
        </p>
      ),
    },
    {
      q: `Which places in ${hub.country} are safest for ${persona.queryLabel}?`,
      a:
        topCityList.length > 0 ? (
          <p>
            The highest-ranked destinations in our {hub.country} set for {persona.queryLabel} are{" "}
            {topCityList.slice(0, 3).map((item, index) => (
              <span key={item.meta.path}>
                {index > 0 ? (index === 2 ? " and " : ", ") : ""}
                <Link
                  prefetch={false}
                  href={item.meta.path}
                  className="font-medium text-[var(--accent-deep)] hover:underline"
                >
                  {item.meta.city}
                </Link>{" "}
                ({item.persona}/100)
              </span>
            ))}
            . See the{" "}
            <Link
              prefetch={false}
              href={`/${hub.countrySlug}`}
              className="font-medium text-[var(--accent-deep)] hover:underline"
            >
              full {hub.country} destination ranking
            </Link>{" "}
            for every assessed city.
          </p>
        ) : (
          <p>
            We have not assessed city-level reports for {hub.country} yet. See the{" "}
            <Link
              prefetch={false}
              href={`/${hub.countrySlug}`}
              className="font-medium text-[var(--accent-deep)] hover:underline"
            >
              {hub.country} hub
            </Link>{" "}
            for country-level guidance.
          </p>
        ),
    },
    {
      q: `Is ${hub.country} safe at night for ${persona.queryLabel}?`,
      a: (() => {
        const walkDark = signalByKey(rawSafety.signals, "safe_walking_dark")
        const nightZones = (intel.mapZones ?? []).filter((zone) => zone.level !== "safe").slice(0, 3)
        return (
          <p>
            {walkDark && walkDark.value != null
              ? `${Math.round(Number(walkDark.value))}% of people in ${hub.country} say they feel safe walking alone after dark (${walkDark.source}${walkDark.year ? `, ${walkDark.year}` : ""}). `
              : ""}
            {nightZones.length > 0
              ? `In ${briefSource.meta.city}, our field research flags ${nightZones.map((zone) => zone.name).join(", ")} for extra caution after dark. `
              : `Take the usual night-time precautions: stay in busy, well-lit areas, keep valuables out of sight and use licensed taxis or ride-hailing after dark. `}
            See the{" "}
            <Link
              prefetch={false}
              href={briefSource.meta.path}
              className="font-medium text-[var(--accent-deep)] hover:underline"
            >
              {briefSource.meta.city} report
            </Link>{" "}
            for district-level detail.
          </p>
        )
      })(),
    },
    {
      q: `What health and safety risks should ${persona.queryLabel} know about in ${hub.country}?`,
      a: (() => {
        const localHealth = healthNotices[0] ?? globalNotices[0] ?? null
        const road = signalByKey(rawSafety.signals, "road_deaths")
        const hospitals = signalByKey(rawSafety.signals, "hospitals")
        return (
          <p>
            {persona.slug === "families" && (hospitals || road) ? (
              <>
                For families, the data points we watch most closely are{" "}
                {hospitals ? `hospital access (${hospitals.display})` : ""}
                {hospitals && road ? " and " : ""}
                {road ? `road safety (${road.display})` : ""}.{" "}
              </>
            ) : null}
            {localHealth
              ? `Current health notices include “${localHealth.title}” (${localHealth.levelLabel}). `
              : "No destination-specific CDC health notice is open for this destination right now. "}
            {intel.tips?.[0] ? `${intel.tips[0]} ` : ""}
            Health conditions change; check official guidance and speak to a travel-health
            professional before you travel.
          </p>
        )
      })(),
    },
    {
      q: `How is the ${hub.country} safety score for ${persona.queryLabel} calculated?`,
      a: (
        <p>
          It starts from the existing {hub.country} report data — government advisories, crime
          and governance statistics, health and hazard indicators, and traveller sentiment — and
          re-weights the categories that matter more for {persona.queryLabel}. No new facts are
          invented and the same inputs always produce the same score.{" "}
          <Link
            prefetch={false}
            href="/methodology"
            className="font-medium text-[var(--accent-deep)] hover:underline"
          >
            Read the full methodology
          </Link>
          .
        </p>
      ),
    },
  ]

  return (
    <>
      <SiteHeader />
      <main className="relative z-10 mx-auto max-w-4xl px-4 py-7 sm:px-6">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
        <div className="mx-auto max-w-[640px]">
          <Breadcrumbs trail={trail} />

          <h1 className="font-display mt-3 text-[clamp(1.7rem,5vw,2.3rem)] font-medium leading-tight tracking-tight text-[var(--ink)]">
            Is {hub.country} safe for {persona.h1Label}? {hub.flag}
          </h1>
          <p className="mt-1.5 text-[0.8rem] text-[var(--ink-faint)]">
            {hub.region} · {persona.label} safety guide · Updated{" "}
            <time dateTime={hub.updatedAt}>{humanDate(hub.updatedAt)}</time>
          </p>

          <Link
            prefetch={false}
            href={personalizeHref}
            data-cta="personalize_report"
            data-surface={`persona_${persona.slug}_hero`}
            className="group mt-5 flex items-center gap-3.5 rounded-[14px] bg-[var(--orange-deep)] px-5 py-4 transition-transform hover:-translate-y-0.5 hover:bg-[#c03f21]"
            style={{
              color: "#fff8ec",
              boxShadow:
                "0 1px 2px rgba(140,48,22,0.24), 0 8px 20px -10px rgba(140,48,22,0.5)",
            }}
          >
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
              style={{ background: "rgba(255,248,236,0.18)" }}
            >
              <SlidersHorizontal size={18} />
            </span>
            <span className="min-w-0">
              <span className="block text-[0.98rem] font-bold leading-tight">
                Personalize the {hub.country} report
              </span>
              <span className="mt-0.5 block text-[0.78rem] leading-snug" style={{ color: "rgba(255,248,236,0.9)" }}>
                Add age, group and trip style for a tailored score and briefing.
              </span>
            </span>
            <ArrowRight size={17} className="ml-auto shrink-0 transition-transform group-hover:translate-x-0.5" />
          </Link>

          <div className="mt-7">
            <ReportDoc>
              <DocSection
                num={num()}
                kicker={`${persona.label} verdict`}
                title={`Is ${hub.country} safe for ${persona.queryLabel}?`}
                pill={`${personaScore}/100`}
                first
              >
                <div className="space-y-3 text-[0.9rem] leading-relaxed text-[var(--ink-soft)]">
                  <p className="text-[0.96rem] text-[var(--ink)]">
                    {usAdv
                      ? `The U.S. State Department currently rates ${hub.country} Level ${usAdv.level} — ${usAdv.levelLabel}. `
                      : ""}
                    On the IsMyTripSafe index, {hub.country} scores{" "}
                    <strong>{generalScore}/100</strong> overall and{" "}
                    <strong>{personaScore}/100</strong> when the weights reflect{" "}
                    {persona.queryLabel} ({level.label.toLowerCase()}).
                    {topCity
                      ? ` ${topCity.meta.city} is our highest-ranked ${hub.country} destination for ${persona.queryLabel} at ${topCity.persona}/100.`
                      : ""}
                  </p>
                  <p>
                    This guide focuses on {persona.focus}. It is derived from the same public
                    advisories, statistics and field research as the rest of the {hub.country}{" "}
                    report, with no invented facts — see{" "}
                    <Link
                      prefetch={false}
                      href="/methodology"
                      className="font-medium text-[var(--accent-deep)] hover:underline"
                    >
                      how we score safety
                    </Link>
                    .
                  </p>
                </div>
              </DocSection>

              <DocSection
                num={num()}
                kicker="Personalized score"
                title={`${hub.country} safety score for ${persona.queryLabel}`}
                pill={`${scoreBasis}`}
              >
                <div className="flex flex-wrap items-center gap-5">
                  <div className="flex items-center gap-3">
                    <ScoreBadge score={generalScore} size={50} />
                    <div>
                      <p className="text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                        General score
                      </p>
                      <p className="text-[0.85rem] text-[var(--ink-soft)]">
                        {LEVELS[levelFromIndex(generalScore)].label}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <ScoreBadge score={personaScore} size={58} />
                    <div>
                      <p className="text-[0.78rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                        For {persona.queryLabel}
                      </p>
                      <p className="text-[0.85rem] text-[var(--ink-soft)]">{level.label}</p>
                    </div>
                  </div>
                </div>
                {personaDrivers.length > 0 && (
                  <p className="mt-4 text-[0.84rem] leading-relaxed text-[var(--ink-soft)]">
                    Re-weighting applied to the {hub.country} score: {personaDrivers.join(", ")}.
                    The general score stays the backbone; the personalized index shifts toward the
                    categories that matter most for {persona.queryLabel}.
                  </p>
                )}
                <p className="mt-2 text-[0.76rem] text-[var(--ink-faint)]">
                  Deterministic score from {scoreBasis}, updated {humanDate(hub.updatedAt)}.
                </p>
              </DocSection>

              <DocSection
                num={num()}
                kicker="Destinations"
                title={`Safest ${hub.country} places for ${persona.queryLabel}`}
                pill={`${topCityList.length} of ${hub.cities.length}`}
              >
                {topCityList.length > 0 ? (
                  <div>
                    {topCityList.map((item, index) => (
                      <Link
                        key={item.meta.path}
                        href={item.meta.path}
                        prefetch={false}
                        className="group flex items-center gap-3 py-3 sm:gap-4"
                        style={{ borderTop: index === 0 ? undefined : "1px solid rgba(29,47,56,0.11)" }}
                      >
                        <span className="tnum w-7 shrink-0 text-[0.78rem] font-semibold text-[var(--ink-faint)]">
                          #{index + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[0.92rem] font-semibold text-[var(--ink)] group-hover:text-[var(--accent-deep)]">
                            {item.meta.flag && <span className="mr-1.5">{item.meta.flag}</span>}
                            {item.meta.city}
                          </span>
                          <span className="block text-[0.72rem] text-[var(--ink-faint)]">
                            {LEVELS[item.meta.level].label} · general {item.general}/100 · updated{" "}
                            {humanDate(item.meta.updatedAt)}
                          </span>
                        </span>
                        <span className="hidden items-center gap-1.5 sm:flex">
                          <span className="text-[0.68rem] uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                            {persona.shortLabel}
                          </span>
                          <ScoreBadge score={item.persona} size={34} />
                        </span>
                        <span className="sm:hidden">
                          <ScoreBadge score={item.persona} size={32} />
                        </span>
                      </Link>
                    ))}
                    <p className="mt-4 text-[0.82rem] text-[var(--ink-soft)]">
                      See the{" "}
                      <Link
                        prefetch={false}
                        href={`/${hub.countrySlug}`}
                        className="font-medium text-[var(--accent-deep)] hover:underline"
                      >
                        full {hub.country} safety overview
                      </Link>{" "}
                      for all {hub.cities.length + (hub.countryReport ? 1 : 0)} assessed destinations.
                    </p>
                  </div>
                ) : (
                  <p className="text-[0.88rem] leading-relaxed text-[var(--ink-soft)]">
                    City-level reports for {hub.country} are still being built. The{" "}
                    <Link
                      prefetch={false}
                      href={`/${hub.countrySlug}`}
                      className="font-medium text-[var(--accent-deep)] hover:underline"
                    >
                      {hub.country} hub
                    </Link>{" "}
                    has the country-level data available today.
                  </p>
                )}
              </DocSection>

              <DocSection
                num={num()}
                kicker="Briefing"
                title={`What matters for ${persona.queryLabel} in ${hub.country}`}
                pill={briefSource.meta.city}
              >
                <p className="text-[0.84rem] leading-relaxed text-[var(--ink-soft)]">
                  Practical notes from our field research for {briefSource.meta.city}, the
                  top-ranked {hub.country} destination in this guide for {persona.queryLabel}.{" "}
                  <Link
                    prefetch={false}
                    href={briefSource.meta.path}
                    className="font-medium text-[var(--accent-deep)] hover:underline"
                  >
                    Read the full {briefSource.meta.city} report
                  </Link>
                  .
                </p>
                <div className="mt-4 space-y-3">
                  {brief.notes.length > 0 ? (
                    brief.notes.map((note) => (
                      <article
                        key={note.title}
                        className="rounded-[3px] px-4 py-3"
                        style={{
                          background: "rgba(20,25,34,0.03)",
                          borderLeft: "3px solid var(--accent)",
                        }}
                      >
                        <h3 className="text-[0.9rem] font-semibold text-[var(--ink)]">{note.title}</h3>
                        <p className="mt-1 text-[0.85rem] leading-relaxed text-[var(--ink-soft)]">{note.body}</p>
                      </article>
                    ))
                  ) : (
                    <p className="text-[0.85rem] leading-relaxed text-[var(--ink-soft)]">
                      Our field research did not flag a {persona.slug}-specific note for{" "}
                      {briefSource.meta.city}; use the safety score, advisories and city reports
                      below as the basis for your planning.
                    </p>
                  )}
                </div>
                {pathSignals.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-[0.82rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                      Key indicators for {persona.queryLabel}
                    </h3>
                    <div className="mt-2">
                      <SignalTable signals={pathSignals} />
                    </div>
                  </div>
                )}
              </DocSection>

              <DocSection
                num={num()}
                kicker="Guidance"
                title={`Advisories, health and local risks in ${hub.country}`}
                pill={usAdv ? `US Level ${usAdv.level}` : undefined}
              >
                {advisories.length > 0 && (
                  <div className="space-y-2.5">
                    {advisories.slice(0, 3).map((advisory) => (
                      <article
                        key={advisory.source}
                        className="rounded-[3px] px-4 py-3"
                        style={{
                          background: "rgba(20,25,34,0.03)",
                          borderLeft: `3px solid ${
                            advisory.level && advisory.level >= 3
                              ? "var(--risky)"
                              : advisory.level === 2
                                ? "var(--caution)"
                                : "var(--safe)"
                          }`,
                        }}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-[var(--ink-faint)]">
                            {advisory.source}
                          </p>
                          {advisory.level != null && (
                            <span className="tnum shrink-0 text-[0.7rem] font-bold text-[var(--ink)]">
                              Level {advisory.level}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[0.88rem] font-semibold text-[var(--ink)]">
                          {advisory.levelLabel || advisory.headline}
                        </p>
                        {advisory.summary && (
                          <p className="mt-1 text-[0.8rem] leading-relaxed text-[var(--ink-soft)]">
                            {advisory.summary}
                          </p>
                        )}
                        <a
                          href={advisory.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1.5 inline-block text-[0.72rem] font-semibold text-[var(--accent-deep)] hover:underline"
                        >
                          Full advisory →
                        </a>
                      </article>
                    ))}
                  </div>
                )}

                {(healthNotices.length > 0 || globalNotices.length > 0) && (
                  <div className="mt-5">
                    <h3 className="text-[0.82rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                      Health notices to check
                    </h3>
                    <ul className="mt-2 space-y-2">
                      {[...healthNotices, ...globalNotices].map((notice) => (
                        <li key={`${notice.title}-${notice.scope}`} className="text-[0.84rem] leading-relaxed text-[var(--ink-soft)]">
                          <span className="font-semibold text-[var(--ink)]">{notice.title}</span> —{" "}
                          {notice.levelLabel}
                          {notice.updated ? ` · ${notice.updated.slice(0, 16)}` : ""}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[0.75rem] leading-relaxed text-[var(--ink-faint)]">
                      Health notices are official source summaries, not medical advice. Check
                      your government&apos;s current guidance and a travel-health professional
                      before you go.
                    </p>
                  </div>
                )}

                {intel.scams && intel.scams.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-[0.82rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                      Scams reported by visitors
                    </h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.84rem] leading-relaxed text-[var(--ink-soft)]">
                      {intel.scams.slice(0, 3).map((scam) => (
                        <li key={scam}>{scam}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {intel.tips && intel.tips.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-[0.82rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                      Practical safety tips
                    </h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.84rem] leading-relaxed text-[var(--ink-soft)]">
                      {intel.tips.slice(0, 4).map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {zones.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-[0.82rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-faint)]">
                      Districts to treat with care in {briefSource.meta.city}
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-[0.84rem] leading-relaxed text-[var(--ink-soft)]">
                      {zones.map((zone) => (
                        <li key={zone.name}>
                          <strong className="text-[var(--ink)]">{zone.name}</strong> ({zone.level}
                          ): {zone.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="mt-5 text-[0.82rem] text-[var(--ink-soft)]">
                  Compare with the{" "}
                  <Link
                    prefetch={false}
                    href={`/${hub.countrySlug}`}
                    className="font-medium text-[var(--accent-deep)] hover:underline"
                  >
                    {hub.country} safety overview
                  </Link>{" "}
                  and the full{" "}
                  <Link
                    prefetch={false}
                    href={briefSource.meta.path}
                    className="font-medium text-[var(--accent-deep)] hover:underline"
                  >
                    {briefSource.meta.city} report
                  </Link>
                  .
                </p>
              </DocSection>

              <DocSection
                num={num()}
                kicker="Questions"
                title={`${hub.country} for ${persona.queryLabel} FAQ (${year})`}
                id="sec-faq"
              >
                <FaqList items={faqItems} />
              </DocSection>
            </ReportDoc>
          </div>

          <PersonaLinks
            countrySlug={hub.countrySlug}
            countryName={hub.country}
            currentPersona={persona.slug}
            heading={`Other ${hub.country} travel safety guides`}
          />

          <section className="card mt-9 px-6 py-6 text-center">
            <p className="postcard-greeting">Keep exploring</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                prefetch={false}
                href={`/${hub.countrySlug}`}
                className="btn inline-flex items-center gap-2 px-4 py-2 text-[0.84rem] font-semibold"
              >
                All of {hub.country}
              </Link>
              <Link
                prefetch={false}
                href={`${personaPath(hub.countrySlug, persona.slug)}#sec-faq`}
                className="btn-secondary inline-flex items-center gap-2 rounded-full border border-[var(--hairline)] px-4 py-2 text-[0.84rem] font-semibold text-[var(--ink-soft)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-deep)]"
              >
                {persona.label} FAQ
              </Link>
              <Link
                prefetch={false}
                href="/destinations"
                className="btn-secondary inline-flex items-center gap-2 rounded-full border border-[var(--hairline)] px-4 py-2 text-[0.84rem] font-semibold text-[var(--ink-soft)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-deep)]"
              >
                All destinations
              </Link>
            </div>
          </section>

          <SeoFooter updatedAt={hub.updatedAt} />
        </div>
      </main>
    </>
  )
}
