// ─── Search-result copy for the destinations globe ───────────────────
//
// The globe page's meta description used to run to ~205 characters, so
// Google cut it off mid-sentence ("...live environmental feeds and AI field
// research") and the promise the page actually makes — every destination,
// already scored — fell outside the snippet. This keeps the same claims in
// 151 characters (inside the 140–160 window every other page copy is held
// to): the globe, the current year, every destination we cover, and the
// sources behind the scores.
//
// Only the <title> and meta description come from here. The visible page —
// masthead, globe and crawlable country/city index — stays as it is, and the
// matched control pages on the city and country routes keep their shared
// templates.

const TITLE = "The Safety Globe {year} — Every Destination, Scored"

const DESCRIPTION =
  "Spin the globe to any country: {year} safety scores for every destination " +
  "we cover, from official advisories, crime, governance and AI field research."

export interface DestinationsMetadata {
  title: string
  description: string
}

/** Title and description for /destinations, with the current year filled in. */
export function destinationsMetadata({
  year,
}: {
  year: number | string
}): DestinationsMetadata {
  const filled = String(year)
  return {
    title: TITLE.replace(/\{year\}/g, filled),
    description: DESCRIPTION.replace(/\{year\}/g, filled),
  }
}
