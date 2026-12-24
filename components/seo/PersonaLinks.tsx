import Link from "next/link"
import { PERSONAS, isPersonaPathLaunched, personaPath, type PersonaDefinition } from "@/lib/seo/personas"
import { SectionHeading } from "./shared"

/**
 * Hub/spoke links for the persona clusters:
 *   /{country} ↔ /{country}/{persona} ↔ /{country}/{city}
 * Every cluster member is reachable from the hub, each persona page and its
 * city reports, so search engines can discover and understand the whole set.
 */
export function PersonaLinks({
  countrySlug,
  countryName,
  currentPersona = null,
  heading = "Travel safety by traveler type",
}: {
  countrySlug: string
  countryName: string
  currentPersona?: string | null
  heading?: string
}) {
  if (!isPersonaPathLaunched(countrySlug)) return null
  const personas = PERSONAS.filter((persona) => persona.slug !== currentPersona)
  if (personas.length === 0) return null
  return (
    <section className="mt-9" aria-labelledby={`persona-links-${countrySlug}`}>
      <SectionHeading note={`${personas.length} guides`}>{heading}</SectionHeading>
      <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
        {personas.map((persona) => (
          <Link
            key={persona.slug}
            prefetch={false}
            href={personaPath(countrySlug, persona.slug)}
            className="card block px-4 py-3 transition-shadow hover:shadow-[var(--shadow-float)]"
          >
            <span className="block text-[0.88rem] font-semibold text-[var(--ink)]">
              {countryName} for {persona.queryLabel}
            </span>
            <span className="mt-0.5 block text-[0.74rem] leading-snug text-[var(--ink-faint)]">
              {persona.cardDescription}
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

export function siblingPersonas(persona: PersonaDefinition): PersonaDefinition[] {
  return PERSONAS.filter((item) => item.slug !== persona.slug)
}
