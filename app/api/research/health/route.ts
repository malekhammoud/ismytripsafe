import { NextResponse } from "next/server"
import { probeResearchProvider } from "@/lib/agent"
import { getResearchHealth, recordProbeResult, type ResearchProbeResult } from "@/lib/research-health"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

let lastProbe: { at: number; result: ResearchProbeResult } | null = null
let inFlight: Promise<ResearchProbeResult> | null = null

function providerConfig() {
  return {
    openRouter: (process.env.OPENROUTER_API_KEY ?? "").length > 0,
    gemini: (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? "").length > 0,
    claudeCli: (process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "").length > 0,
  }
}

export async function GET(request: Request): Promise<Response> {
  const expected = process.env.OPS_HEALTH_TOKEN
  if (expected !== undefined && expected.length > 0) {
    if (request.headers.get("x-ops-token") !== expected) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    }
  }

  const wantProbe = new URL(request.url).searchParams.get("probe") === "1"
  const providers = providerConfig()
  const configured = Object.values(providers).some(Boolean)
  let probe: ResearchProbeResult | null = null

  if (wantProbe) {
    if (lastProbe !== null && Date.now() - lastProbe.at < 60_000) {
      probe = lastProbe.result
    } else if (inFlight !== null) {
      probe = await inFlight
    } else {
      inFlight = probeResearchProvider()
        .then(async (result) => {
          await recordProbeResult(result)
          lastProbe = { at: Date.now(), result }
          return result
        })
        .finally(() => {
          inFlight = null
        })
      probe = await inFlight
    }
  }

  const health = await getResearchHealth()
  const ok = wantProbe ? probe?.ok === true : configured
  return NextResponse.json(
    {
      ok,
      app: "ismytripsafe",
      configured,
      providers,
      probe,
      health,
      error: wantProbe && !ok ? probe?.error ?? "research provider probe failed" : configured ? null : "no research provider is configured",
    },
    {
      status: ok || !wantProbe ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  )
}
