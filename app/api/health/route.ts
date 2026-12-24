/**
 * Local health probe for the OpenCode Self worker.
 *
 * Requires the shared ops health token; the public web tier must never see this data.
 */

import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { getResearchHealth } from "@/lib/research-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REPORT_DIR = process.env.REPORT_CACHE_DIR ?? "/var/lib/ismytripsafe/reports";
const REFDATA = "/var/lib/ismytripsafe/refdata.json";
const RELEASE_FILE = "/opt/ismytripsafe/.deploy-sha";

async function writable(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK | constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

async function readable(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: Request): Promise<Response> {
  const expected = process.env.OPS_HEALTH_TOKEN;
  if (expected !== undefined && expected.length > 0) {
    if (request.headers.get("x-ops-token") !== expected) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
  }
  const [reports, refdata] = await Promise.all([writable(REPORT_DIR), readable(REFDATA)]);
  let release = process.env.DEPLOY_SHA ?? "";
  if (release.length === 0) {
    release = (await readFile(RELEASE_FILE, "utf8").catch(() => "")).trim().slice(0, 80);
  }
  const researchHealth = await getResearchHealth();
  const researchConfigured = (
    process.env.OPENROUTER_API_KEY ??
    process.env.OPENROUTER_KEY ??
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_API_KEY ??
    process.env.CLAUDE_CODE_OAUTH_TOKEN ??
    ""
  ).length > 0;
  const checks = {
    reportsDir: reports,
    refdata,
    researchConfigured,
  };
  const ok = reports && refdata;
  return NextResponse.json(
    {
      ok,
      app: "ismytripsafe",
      release,
      uptime: Math.floor(process.uptime()),
      memory: process.memoryUsage().rss,
      checks,
      research: {
        openRouter: (process.env.OPENROUTER_API_KEY ?? "").length > 0,
        gemini: (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? "").length > 0,
        claudeCliToken: (process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "").length > 0,
        lastSuccessAt: researchHealth.lastSuccessAt,
        lastFailureAt: researchHealth.lastFailureAt,
        lastError: researchHealth.lastError,
        lastProbeAt: researchHealth.lastProbeAt,
        lastProbeOk: researchHealth.lastProbeOk,
        lastProbeProvider: researchHealth.lastProbeProvider,
        lastProbeError: researchHealth.lastProbeError,
      },
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
