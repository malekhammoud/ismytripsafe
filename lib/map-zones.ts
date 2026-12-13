import type { SafetyEnrichment, ZoneLevel } from "./types";

/** A district exactly as the /map page lists and plots it. */
export interface MapZoneEntry {
  name: string;
  level: ZoneLevel;
  note: string;
}

/**
 * Nominatim wants a plain district name, but the AI rates areas as
 * "Centro (historic)" or "Centro — nightlife", so the qualifier is stripped
 * before geocoding.
 */
export function cleanArea(s: string): string {
  return s.split(/[(—–-]/)[0].replace(/\bafter dark\b/i, "").trim() || s.trim();
}

/** The reason carried by an avoid area, as readable prose. */
export function avoidReason(s: string): string {
  const paren = s.match(/\(([^)]+)\)/);
  if (paren) return paren[1].trim().replace(/^\w/, (c) => c.toUpperCase());
  const parts = s.split(/\s[—–-]\s/);
  if (parts.length > 1) return parts.slice(1).join(" ").trim();
  return "Flagged to avoid by local intelligence.";
}

/**
 * The display identity of one district.
 *
 * Two AI zones can clean to the same label — "Centro (historic)" and
 * "Centro — nightlife" both become "Centro" — and a duplicate name is a
 * duplicate React key for the district list and an ambiguous `selected` value
 * for the map. So the second one keeps its qualifier, and an exact repeat is
 * dropped rather than rendered twice.
 */
function distinctZoneName(raw: string, used: Set<string>): string | null {
  const base = cleanArea(raw);
  const qualifier =
    raw.match(/\(([^)]+)\)/)?.[1]?.trim() || raw.split(/\s[—–-]\s/).slice(1).join(" ").trim();
  const candidates = qualifier ? [base, `${base} (${qualifier})`] : [base];
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (candidate.length > 0 && !used.has(key)) {
      used.add(key);
      return candidate;
    }
  }
  return null;
}

/**
 * Build the /map district list from the AI's `mapZones` (preferred) or, for
 * older cached reports, from the safe / avoid area lists — with unique names.
 * The map page plots these, keys the district buttons from them and compares
 * them against the selected zone, so every name must be distinct.
 */
export function buildMapZones(intel: SafetyEnrichment | null | undefined): MapZoneEntry[] {
  if (!intel) return [];
  const entries: Array<{ raw: string; level: ZoneLevel; note: string }> = intel.mapZones?.length
    ? intel.mapZones.map((z) => ({ raw: z.name, level: z.level, note: z.note }))
    : [
        ...(intel.safeAreas ?? []).map((a) => ({
          raw: a,
          level: "safe" as ZoneLevel,
          note: "Considered safer for visitors.",
        })),
        ...(intel.avoidAreas ?? []).map((a) => ({
          raw: a,
          level: "avoid" as ZoneLevel,
          note: avoidReason(a),
        })),
      ];

  const used = new Set<string>();
  const zones: MapZoneEntry[] = [];
  for (const entry of entries) {
    const name = distinctZoneName(entry.raw, used);
    if (name) zones.push({ name, level: entry.level, note: entry.note });
  }
  return zones;
}
