// ─── Search-result copy for city reports ─────────────────────────────
//
// A handful of city reports rank on page one but earn almost no clicks:
// the shared template ("Is {city} Safe in {year}? Safety Score {n}/100")
// describes the page accurately but does not answer the question each
// page is actually found for. These overrides rewrite only the <title>
// and meta description. The visible report, its score and its data are
// untouched.
//
// Rules for every entry:
//   · title ≤ 60 characters once the layout's " | IsMyTripSafe" suffix is
//     added, so the raw title stays at 45 or fewer (the layout appends 15)
//   · description 140–160 characters for any score width
//   · {year} and {score} come from the report itself — no invented facts
//   · {score} is the city's own final index, so attribute it to the city:
//     "Malmö's safety score", never "Sweden Safety Score"
//
// Paths are canonical, lowercase, and must match `meta.path`.

interface MetadataTemplate {
  title: string
  description: string
}

const TEMPLATES: Record<string, MetadataTemplate> = {
  "/united-states/los-angeles": {
    title: "Is Los Angeles Safe in {year}? Crime & Safety",
    description:
      "Los Angeles safety score is {score}/100 in {year}. Compare current crime rates, areas to avoid, scams and live US travel advisories for Los Angeles.",
  },
  "/australia/melbourne": {
    title: "Is Melbourne Safe? {year} Crime & Safety Score",
    description:
      "Is Melbourne safe in {year}? Safety score {score}/100, local crime rates, areas to avoid, scams and live Australian safety advisories for Melbourne.",
  },
  "/sweden/malmo": {
    title: "Is Malmö Dangerous? Malmö Safety Score {year}",
    description:
      "Is Malmö dangerous in {year}? Malmö's safety score is {score}/100, with local crime rates, areas to avoid, scams and live travel advisories for Malmö, Sweden.",
  },
  "/french-polynesia/bora-bora": {
    title: "Bora Bora Safety Index {score}/100: Safe in {year}?",
    description:
      "Bora Bora safety index is {score}/100 in {year}. Compare crime, health and weather risks, scams and French Polynesia travel advisories for Bora Bora.",
  },
  "/germany/dusseldorf": {
    title: "Is Düsseldorf Safe? {year} Crime & Safety Score",
    description:
      "Is Düsseldorf safe in {year}? Safety score {score}/100, current crime rates, areas to avoid, scams and live German travel advisories for Düsseldorf.",
  },
  "/norway/troms": {
    title: "Is Tromsø Safe? {year} Crime & Safety Score",
    description:
      "Is Tromsø safe in {year}? Safety score {score}/100, current local crime rates, areas to avoid, scams and live Norwegian safety advisories for Tromsø.",
  },
  "/philippines/cebu-city": {
    title: "Is Cebu City Safe? {year} Tourist Safety Score",
    description:
      "Is Cebu City safe in {year}? Safety score {score}/100, local crime rates, tourist areas to avoid, scams and live Philippine travel advisories for Cebu.",
  },
  "/puerto-rico/rincon": {
    title: "Is Rincón Safe? {year} Crime & Safety Score",
    description:
      "Is Rincón safe in {year}? Safety score {score}/100, current local crime rates, areas to avoid, scams and live Puerto Rico safety advisories for Rincón.",
  },
  "/spain/barcelona": {
    title: "Barcelona Crime Rate {year}: Is Barcelona Safe?",
    description:
      "Barcelona crime rate and safety score {score}/100 in {year}. Compare pickpocket hotspots, areas to avoid, scams and live Spanish travel advisories for Barcelona.",
  },
  "/india/hyderabad": {
    title: "Is Hyderabad Safe? {year} Alerts & Safety Score",
    description:
      "Is Hyderabad safe in {year}? Safety score {score}/100, current city crime rates, areas to avoid, scams and live Indian travel advisories for Hyderabad.",
  },
  // Each of these five ranks on page one for a question the shared template
  // does not echo. The rewrite keeps the same safety facts, but leads with the
  // wording searchers actually use.
  "/canada/montreal": {
    // Query: "old montreal" — the neighbourhood is part of Montreal, so the
    // report's city-wide safety data applies. The copy says so explicitly.
    title: "Is Old Montreal Safe in {year}? Safety Guide",
    description:
      "Old Montreal sits inside Montreal. In {year} the city scores {score}/100 for safety, with crime rates, areas to avoid, scams and live Canadian advisories.",
  },
  "/cyprus/larnaca": {
    // Query: "a larnaka" — the Turkish spelling of the same city.
    title: "Is Larnaca (Larnaka) Safe in {year}?",
    description:
      "Is Larnaca safe in {year}? Larnaca (also spelled Larnaka) scores {score}/100, with crime rates, areas to avoid, scams and live Cypriot travel advisories.",
  },
  "/china/hong-kong": {
    // Query: "czy jest bezpieczny" — Polish for "is it safe".
    title: "Hong Kong Safety {year}: Is Hong Kong Safe?",
    description:
      "Is Hong Kong safe in {year}? Its safety score is {score}/100, with current crime data, areas to avoid, scams and live travel advisories for Hong Kong.",
  },
  "/south-africa/george": {
    // Query: unknown — keep the generic safety question, disambiguated.
    title: "Is George, South Africa Safe in {year}?",
    description:
      "Is George safe in {year}? This South African city scores {score}/100, with crime rates, areas to avoid, scams and live travel advisories for George, South Africa.",
  },
  "/poland/gdansk": {
    // Query: "güvenli mi" — Turkish for "is it safe".
    title: "Is Gdańsk Safe in {year}? Safety Score",
    description:
      "Is Gdańsk safe in {year}? The city's safety score is {score}/100, with current crime rates, areas to avoid, scams and live Polish travel advisories for Gdańsk.",
  },
  // Ten reports on page one that earn almost no clicks. Each ranks for the
  // plain question "is <place> safe", which the shared template buries under
  // a score. These lead with the question, then keep the score, crime and
  // advisory facts the report already states. Where the searcher typed a
  // country as well, the title disambiguates the place with it.
  "/south-africa/pretoria": {
    // Query: "is pretoria safe".
    title: "Is Pretoria Safe in {year}? Travel Safety",
    description:
      "Is Pretoria safe in {year}? Pretoria's safety score is {score}/100, with current crime rates, areas to avoid, scams and live South African travel advisories.",
  },
  "/india/amritsar": {
    // Query: "is amritsar safe".
    title: "Is Amritsar Safe in {year}? Safety Score",
    description:
      "Is Amritsar safe in {year}? Amritsar's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Indian travel advisories.",
  },
  "/mexico/sinaloa": {
    // Query: "is sinaloa safe" — a Mexican state, so the title names Mexico.
    title: "Is Sinaloa Safe in {year}? Mexico Safety",
    description:
      "Is Sinaloa safe in {year}? Sinaloa's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Mexican travel advisories.",
  },
  "/spain/ceuta": {
    // Query: "is ceuta safe" — a Spanish enclave on the North African coast.
    title: "Is Ceuta Safe in {year}? Safety Score",
    description:
      "Is Ceuta safe in {year}? Ceuta's safety score is {score}/100, with crime data, areas to avoid, scams and live travel advisories for this Spanish enclave.",
  },
  "/united-states/brooklyn": {
    // Query: "is brooklyn safe" — a New York City borough.
    title: "Is Brooklyn Safe in {year}? NYC Safety Score",
    description:
      "Is Brooklyn safe in {year}? Brooklyn's safety score is {score}/100, with current crime rates, areas to avoid, scams and live New York City travel advisories.",
  },
  "/united-states/key-largo": {
    // Query: "is key largo safe".
    title: "Is Key Largo Safe in {year}? Safety Score",
    description:
      "Is Key Largo safe in {year}? Key Largo's safety score is {score}/100, with current crime rates, areas to avoid, scams and live United States travel advisories.",
  },
  "/peru/chiclayo": {
    // Query: "is chiclayo peru safe" — the searcher typed the country too.
    title: "Is Chiclayo, Peru Safe in {year}? Safety",
    description:
      "Is Chiclayo safe in {year}? Chiclayo's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Peruvian travel advisories.",
  },
  "/bahamas/freeport": {
    // Query: "is freeport bahamas safe" — the searcher typed the country too.
    title: "Is Freeport, Bahamas Safe in {year}? Safety",
    description:
      "Is Freeport safe in {year}? Freeport's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Bahamas travel advisories.",
  },
  "/dominican-republic/la-romana": {
    // Query: "is la romana safe".
    title: "Is La Romana Safe in {year}? Safety Score",
    description:
      "Is La Romana safe in {year}? La Romana's safety score is {score}/100, with current crime rates, areas to avoid, scams and live Dominican travel advisories.",
  },
  "/brazil/paraty": {
    // Query: "is paraty brazil safe" — the searcher typed the country too.
    title: "Is Paraty, Brazil Safe in {year}? Safety",
    description:
      "Is Paraty safe in {year}? Paraty's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Brazilian travel advisories.",
  },
  // Two page-one clicks cohorts that were opened as separate pull requests and
  // conflicted on this file. Each page is unique, so the rewrites are combined
  // here. Titles lead with the query the page already ranks for; the score,
  // crime and advisory facts stay in the description.
  "/norway/oslo": {
    // Query: "oslo crime rate" — crime intent, not a yes/no safety question.
    title: "Oslo Crime Rate {year}: Is Oslo Safe?",
    description:
      "Oslo's crime rate and safety score are {score}/100 in {year}. See reported crime, areas to avoid, scams and live Norwegian travel advisories before you book Oslo.",
  },
  "/india/dharamshala": {
    // Query: "dharamshala" — a bare place name; the title names the trip.
    title: "Dharamshala Travel Safety {year}: Is It Safe?",
    description:
      "Is Dharamshala safe in {year}? The hill town scores {score}/100 for safety, with crime data, areas to avoid, health and weather risks and live Indian advisories.",
  },
  "/romania/craiova": {
    // Query: "craiova kriminalität" — German for "Craiova crime".
    title: "Craiova Crime Rate {year}: Is Craiova Safe?",
    description:
      "Craiova's crime rate and safety score are {score}/100 in {year}. See reported crime, areas to avoid, scams and live Romanian travel advisories for Craiova.",
  },
  "/philippines/iloilo-city": {
    // Query: "is iloilo safe" — the searcher means Iloilo City.
    title: "Is Iloilo City Safe in {year}? Safety Score",
    description:
      "Is Iloilo City safe in {year}? The city scores {score}/100 for safety, with crime data, areas to avoid, scams and live Philippine travel advisories for Iloilo.",
  },
  "/croatia/zagreb": {
    // Query: "is zagreb safe".
    title: "Is Zagreb Safe in {year}? Crime & Safety Score",
    description:
      "Is Zagreb safe in {year}? Croatia's capital scores {score}/100 for safety, with crime data, areas to avoid, scams and live Croatian travel advisories for Zagreb.",
  },
  "/canada/calgary": {
    // Query: "is calgary safe".
    title: "Is Calgary Safe? {year} Crime & Safety Score",
    description:
      "Is Calgary safe in {year}? The city scores {score}/100 for safety, with crime data, areas to avoid, scams and live Canadian travel advisories for Calgary, Alberta.",
  },
  "/france/montpellier": {
    // Query: "is montpellier safe".
    title: "Is Montpellier Safe in {year}? Crime & Safety",
    description:
      "Is Montpellier safe in {year}? The southern French city scores {score}/100 for safety, with crime data, areas to avoid, scams and live French travel advisories.",
  },
  "/ukraine/dnipro": {
    // Query: "is dnipro safe" — the report's own advisories cover the conflict.
    title: "Is Dnipro Safe in {year}? Safety Score & Risks",
    description:
      "Is Dnipro safe in {year}? The city scores {score}/100 for safety, with crime data, areas to avoid, conflict advisories and live Ukrainian travel warnings.",
  },
  "/netherlands/rotterdam": {
    // Query: "is rotterdam safe".
    title: "Is Rotterdam Safe? {year} Crime & Safety Score",
    description:
      "Is Rotterdam safe in {year}? The Dutch port city scores {score}/100 for safety, with crime data, areas to avoid, scams and live Dutch travel advisories.",
  },
  "/venezuela/maracaibo": {
    // Query: "is maracaibo safe".
    title: "Is Maracaibo Safe? {year} Crime & Safety Score",
    description:
      "Is Maracaibo safe in {year}? The Venezuelan city scores {score}/100 for safety, with local crime data, areas to avoid, scams and live travel advisories.",
  },
  "/japan/nagasaki": {
    // Query: "is nagasaki safe". The old title carried the score and overflowed
    // once the layout suffix was added, so the question now leads.
    title: "Is Nagasaki Safe? {year} Crime & Safety Score",
    description:
      "Is Nagasaki safe in {year}? Its safety score is {score}/100, with current crime rates, areas to avoid, scams and live Japanese travel advisories for Nagasaki.",
  },
  "/brazil/santos": {
    // Query: "is santos brazil safe" — the country name disambiguates the city
    // from Santos in other countries, so the title keeps it.
    title: "Is Santos, Brazil Safe? {year} Safety Score",
    description:
      "Is Santos, Brazil safe in {year}? Safety score {score}/100, with current crime rates, areas to avoid, scams and live Brazilian travel advisories for Santos.",
  },
  "/mexico/ensenada": {
    // Query: "is ensenada safe".
    title: "Is Ensenada Safe? {year} Crime & Safety Score",
    description:
      "Is Ensenada safe in {year}? Its safety score is {score}/100, with current crime rates, areas to avoid, scams and live Mexican travel advisories for Ensenada.",
  },
  "/united-states/hoboken": {
    // Query: "is hoboken safe" — Hoboken is in New Jersey, and the state tag
    // keeps the snippet from reading like a Hoboken elsewhere.
    title: "Is Hoboken, NJ Safe? {year} Safety Score",
    description:
      "Is Hoboken, NJ safe in {year}? Its safety score is {score}/100, with current crime rates, areas to avoid, scams and live US travel advisories for Hoboken.",
  },
  // Eight more page-one reports with high impressions and almost no clicks.
  // Each title echoes the question the page already ranks for (adding the
  // country where the place name needs disambiguating) and each description
  // answers it with the report's own score and year.
  "/brazil/porto-alegre": {
    // Query: "is porto alegre safe".
    title: "Is Porto Alegre, Brazil Safe? {year} Safety",
    description:
      "Is Porto Alegre safe in {year}? The city's score is {score}/100, with current crime rates, areas to avoid, scams and live Brazilian travel advisories.",
  },
  "/new-zealand/auckland": {
    // Query: "is auckland safe".
    title: "Is Auckland Safe? {year} Crime & Safety Score",
    description:
      "Is Auckland safe in {year}? The city's safety score is {score}/100, with current crime rates, areas to avoid, scams and live New Zealand travel advisories.",
  },
  "/india/jammu": {
    // Query: "is jammu safe".
    title: "Is Jammu Safe in {year}? India Safety",
    description:
      "Is Jammu safe in {year}? The city's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Indian travel advisories.",
  },
  "/israel/eilat": {
    // Query: "eilat israel is it safe" — the searcher typed the country too.
    title: "Is Eilat, Israel Safe? {year} Safety Guide",
    description:
      "Is Eilat, Israel safe in {year}? The city's safety score is {score}/100, with current crime rates, areas to avoid, scams and live Israeli travel advisories.",
  },
  "/guatemala/flores": {
    // Query: "is flores guatemala safe" — the country disambiguates the name.
    title: "Is Flores, Guatemala Safe? {year} Safety",
    description:
      "Is Flores, Guatemala safe in {year}? The town's safety score is {score}/100, with current crime rates, areas to avoid, scams and live Guatemalan travel advisories.",
  },
  "/brazil/recife": {
    // Query: "is recife brazil safe" — the country disambiguates the city.
    title: "Is Recife, Brazil Safe? {year} Safety Score",
    description:
      "Is Recife, Brazil safe in {year}? The city's safety score is {score}/100, with current crime rates, areas to avoid, scams and live Brazilian travel advisories.",
  },
  "/ukraine/lviv": {
    // Query: "is lviv safe".
    title: "Is Lviv Safe in {year}? Ukraine Safety Guide",
    description:
      "Is Lviv safe in {year}? The city's safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Ukrainian travel advisories.",
  },
  "/guatemala/quetzaltenango": {
    // Query: "is quetzaltenango safe".
    title: "Is Quetzaltenango, Guatemala Safe? {year}",
    description:
      "Is Quetzaltenango safe in {year}? Its safety score is {score}/100, with current local crime rates, areas to avoid, scams and live Guatemalan advisories.",
  },
}

export interface CityMetadataCopy {
  title: string
  description: string
}

/** Word-boundary safety net; the curated templates are already under 160. */
function fitDescription(text: string): string {
  if (text.length <= 160) return text
  const cut = text.slice(0, 160)
  const lastSpace = cut.lastIndexOf(" ")
  const end = lastSpace > 140 ? lastSpace : 159
  return `${cut.slice(0, end).replace(/[,;:.!?]$/, "")}.`
}

/**
 * Rewritten search-result copy for a treatment page, or null when the
 * page should keep the site-wide report template.
 */
export function cityMetadataOverride(
  path: string,
  { year, score }: { year: number | string; score: number | string }
): CityMetadataCopy | null {
  const template = TEMPLATES[path.toLowerCase()]
  if (!template) return null

  const fill = (text: string) =>
    text.replace(/\{year\}/g, String(year)).replace(/\{score\}/g, String(score))

  return {
    title: fill(template.title),
    description: fitDescription(fill(template.description)),
  }
}
