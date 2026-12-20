import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

/**
 * Active title/description cohort exposure for privacy-safe analytics.
 *
 * The ops growth worker writes a small public mapping from page path to
 * experiment id and treatment/control variant. This route only returns public
 * page paths and experiment labels; it never reads the ops database or exposes
 * internal control-plane data. If the file is missing, analytics simply omits
 * experiment properties.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const EXPOSURE_FILE =
  process.env.OPS_EXPERIMENTS_FILE || "/var/lib/ismytripsafe/experiment-exposure.json";

export async function GET() {
  try {
    const raw = await readFile(EXPOSURE_FILE, "utf8");
    const data = JSON.parse(raw) as { generatedAt?: unknown; pages?: unknown };
    return NextResponse.json(
      {
        generatedAt: typeof data.generatedAt === "string" ? data.generatedAt : null,
        pages: data.pages !== null && typeof data.pages === "object" ? data.pages : {},
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { generatedAt: null, pages: {} },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
