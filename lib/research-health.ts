import { promises as fs } from "fs"
import path from "path"

/**
 * Small persisted health record for report generation.
 *
 * It intentionally contains no places, prompts, model output, or user data —
 * only provider names, timestamps, latency, and sanitized error summaries.
 * The ops worker and /api/health read this without calling a model.
 */
export interface ResearchProbeResult {
  ok: boolean
  provider: string | null
  latencyMs: number
  error: string | null
  attempts?: string[]
}

export interface ResearchHealth {
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  lastFailureAt: string | null
  lastError: string | null
  lastProvider: string | null
  lastLatencyMs: number | null
  consecutiveFailures: number
  lastProbeAt: string | null
  lastProbeOk: boolean | null
  lastProbeProvider: string | null
  lastProbeError: string | null
  lastProbeLatencyMs: number | null
  lastProbeAttempts: string[]
}

const HEALTH_FILE =
  process.env.RESEARCH_HEALTH_FILE || "/var/lib/ismytripsafe/research-health.json"

const EMPTY: ResearchHealth = {
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastError: null,
  lastProvider: null,
  lastLatencyMs: null,
  consecutiveFailures: 0,
  lastProbeAt: null,
  lastProbeOk: null,
  lastProbeProvider: null,
  lastProbeError: null,
  lastProbeLatencyMs: null,
  lastProbeAttempts: [],
}

let state: ResearchHealth | null = null
let queue: Promise<unknown> = Promise.resolve()

function cleanString(value: unknown, max = 400): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed === "") return null
  return trimmed.slice(0, max)
}

async function load(): Promise<ResearchHealth> {
  if (state !== null) return { ...state }
  try {
    const raw = await fs.readFile(HEALTH_FILE, "utf8")
    const parsed = JSON.parse(raw) as Partial<ResearchHealth>
    state = {
      ...EMPTY,
      ...parsed,
      lastProbeAttempts: Array.isArray(parsed.lastProbeAttempts)
        ? parsed.lastProbeAttempts.map((item) => String(item).slice(0, 300)).slice(0, 12)
        : [],
    }
    return { ...state }
  } catch {
    state = { ...EMPTY }
    return { ...state }
  }
}

async function persist(next: ResearchHealth): Promise<void> {
  state = next
  try {
    await fs.mkdir(path.dirname(HEALTH_FILE), { recursive: true })
    const temp = `${HEALTH_FILE}.${process.pid}.tmp`
    await fs.writeFile(temp, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o644 })
    await fs.rename(temp, HEALTH_FILE)
  } catch {
    // Health persistence is best-effort and must never break report generation.
  }
}

function mutate(update: (current: ResearchHealth) => ResearchHealth): Promise<ResearchHealth> {
  const run = queue.then(async () => {
    const current = await load()
    const next = update(current)
    await persist(next)
    return { ...next }
  })
  queue = run.catch(() => {})
  return run
}

export async function getResearchHealth(): Promise<ResearchHealth> {
  await queue.catch(() => {})
  return load()
}

export async function recordResearchResult(result: {
  ok: boolean
  provider: string | null
  latencyMs: number | null
  error?: string | null
}): Promise<ResearchHealth> {
  const now = new Date().toISOString()
  return mutate((current) => {
    if (result.ok) {
      return {
        ...current,
        lastAttemptAt: now,
        lastSuccessAt: now,
        lastProvider: cleanString(result.provider, 120),
        lastLatencyMs: Number.isFinite(Number(result.latencyMs)) ? Math.max(0, Math.round(Number(result.latencyMs))) : null,
        consecutiveFailures: 0,
      }
    }
    return {
      ...current,
      lastAttemptAt: now,
      lastFailureAt: now,
      lastError: cleanString(result.error, 500),
      consecutiveFailures: (Number(current.consecutiveFailures) || 0) + 1,
    }
  })
}

export async function recordProbeResult(probe: ResearchProbeResult): Promise<ResearchHealth> {
  const now = new Date().toISOString()
  return mutate((current) => ({
    ...current,
    lastProbeAt: now,
    lastProbeOk: probe.ok === true,
    lastProbeProvider: cleanString(probe.provider, 120),
    lastProbeError: cleanString(probe.error, 500),
    lastProbeLatencyMs: Number.isFinite(Number(probe.latencyMs)) ? Math.max(0, Math.round(Number(probe.latencyMs))) : null,
    lastProbeAttempts: Array.isArray(probe.attempts)
      ? probe.attempts.map((item) => String(item).slice(0, 300)).slice(0, 12)
      : [],
  }))
}
