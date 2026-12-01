import "./planmytrip-rail.css"

/**
 * PlanMyTrip.health cross-sell for IsMyTripSafe reports.
 *
 * Inputs: the report's city/country and the report kind.
 * Outputs: a fixed right rail where the layout has spare side space, and an
 * inline card on narrow screens where that rail is hidden. Both link to the
 * matching PlanMyTrip signup.
 * Invariants: no health profile, query string, or personal data is sent in the
 * URL beyond the destination the reader is already viewing.
 */

export interface PlanMyTripRailProps {
  city: string
  country?: string
  context?: "city" | "country" | "nightlife"
  placement: string
}

function railHref(
  city: string,
  country: string | undefined,
  placement: string,
  home = false,
  medium = "side_rail",
): string {
  const destination = country && country !== city ? `${city}, ${country}` : city
  const params = new URLSearchParams({
    utm_source: "ismytripsafe",
    utm_medium: medium,
    utm_campaign: "planmytrip_crosssell",
    utm_content: placement,
  })
  if (home) return `https://planmytrip.health/?${params.toString()}`
  params.set("redirect_url", `/?destination=${encodeURIComponent(destination)}`)
  return `https://planmytrip.health/sign-up?${params.toString()}`
}

function displayCity(city: string): string {
  const clean = city.trim() || "your trip"
  return clean.length > 26 ? `${clean.slice(0, 24).trimEnd()}…` : clean
}

function railCopy(city: string, context: "city" | "country" | "nightlife") {
  const place = displayCity(city)
  const headline =
    context === "nightlife"
      ? "You checked the night. Now plan the day."
      : context === "country"
        ? "You checked the country. Now pace the trip."
        : "You checked the risk. Now pace the trip."
  const cta = city.trim().length <= 12 ? `Plan my ${place} trip` : "Plan my trip"
  return { place, headline, cta }
}

export function PlanMyTripRail({
  city,
  country,
  context = "city",
  placement,
}: PlanMyTripRailProps) {
  const { headline, cta } = railCopy(city, context)

  return (
    <aside
      className={`pmt-rail ${context === "nightlife" ? "pmt-rail--night" : ""}`}
      aria-label="Advertisement for PlanMyTrip.health, a health-aware trip planner"
    >
      <p className="pmt-rail-kicker">Advertisement · PlanMyTrip.health</p>
      <p className="pmt-rail-sister">From the team at IsMyTripSafe</p>
      <p className="pmt-rail-city">{displayCity(city)}</p>
      <p className="pmt-rail-headline">{headline}</p>
      <p className="pmt-rail-copy">
        A day-by-day plan with walking ceilings, scheduled recovery, and a safety envelope,
        built around your health.
      </p>
      <ul className="pmt-rail-list">
        <li>Daily step and walking ceilings</li>
        <li>Recovery built into the day</li>
        <li>A real route and live-checked places</li>
      </ul>
      <a
        className="pmt-rail-cta"
        href={railHref(city, country, placement)}
        data-cta="planmytrip"
        data-surface={placement}
      >
        {cta}
      </a>
      <a
        className="pmt-rail-learn"
        href={railHref(city, country, placement, true)}
        data-cta="planmytrip_learn"
        data-surface={placement}
      >
        See how it works →
      </a>
      <p className="pmt-rail-fine">Planning aid only. Not medical advice.</p>
    </aside>
  )
}

/**
 * Narrow-screen version of the same cross-sell. Rendered inside the report
 * document so it follows the reader's place in the story; CSS hides it as soon
 * as the fixed rail has room (1280px, or 1400px on nightlife reports).
 */
export function PlanMyTripInline({
  city,
  country,
  context = "city",
  placement,
}: PlanMyTripRailProps) {
  const { place, headline, cta } = railCopy(city, context)
  const surface = `${placement}_mobile`

  return (
    <section
      className={`pmt-inline ${context === "nightlife" ? "pmt-inline--night" : ""}`}
      aria-label="Advertisement for PlanMyTrip.health, a health-aware trip planner"
    >
      <p className="pmt-rail-kicker">Advertisement · PlanMyTrip.health</p>
      <p className="pmt-inline-place">For {place}</p>
      <p className="pmt-inline-headline">{headline}</p>
      <p className="pmt-rail-copy">
        A day-by-day plan with walking ceilings, scheduled recovery, and a safety envelope,
        built around your health.
      </p>
      <a
        className="pmt-rail-cta"
        href={railHref(city, country, surface, false, "inline_card")}
        data-cta="planmytrip"
        data-surface={surface}
      >
        {cta}
      </a>
      <a
        className="pmt-rail-learn"
        href={railHref(city, country, surface, true, "inline_card")}
        data-cta="planmytrip_learn"
        data-surface={surface}
      >
        See how it works →
      </a>
      <p className="pmt-rail-fine">Planning aid only. Not medical advice.</p>
    </section>
  )
}
