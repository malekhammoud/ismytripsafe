/**
 * Browser error reporter. Sends only the message, stack, route, and boundary name to
 * the app's same-origin intake route. No query strings, cookies, inputs, or storage.
 */

interface ClientEvent {
  message: string;
  stack?: string;
  boundary: string;
}

const seen = new Map<string, number>();
let installed = false;

// Browser-generated ResizeObserver notices surface through window.error but are
// not application failures. They fire whenever a watched element resizes during
// observation (the Leaflet map on /map is a common source) and reporting them
// buries real client errors.
const BENIGN_CLIENT_ERROR =
  /^(?:uncaught\s+)?(?:error:\s*)?resizeobserver loop (?:completed with undelivered notifications|limit exceeded)\.?$/i;

// Cross-origin scripts without CORS headers surface as the opaque message
// `Script error.` with `event.error === null` and no filename, line, or stack.
// Never synthesize an Error from it: the new stack would point at this
// reporter's own chunk and re-badge a third-party failure as a site error.
const MASKED_CROSS_ORIGIN_ERROR = /^(?:uncaught\s+)?script error\.?$/i;
const SITE_CHUNK_STACK = /\/_next\/static\//;

export function isBenignClientError(message: string): boolean {
  return BENIGN_CLIENT_ERROR.test(message.trim());
}

function isSameOriginScript(filename: string): boolean {
  if (filename.length === 0) return false;
  const origin = typeof window === "undefined" ? undefined : window.location?.origin;
  // A protocol-relative `//host/path` is cross-origin unless the host matches.
  if (typeof origin !== "string" || origin.length === 0) {
    return filename.startsWith("/") && !filename.startsWith("//");
  }
  try {
    return new URL(filename, origin).origin === origin;
  } catch {
    return false;
  }
}

export function isMaskedCrossOriginError(message: string, filename = "", stack = ""): boolean {
  if (!MASKED_CROSS_ORIGIN_ERROR.test(message.trim())) return false;
  return !isSameOriginScript(filename) && !SITE_CHUNK_STACK.test(stack);
}

function send(event: ClientEvent): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  const key = `${event.boundary}|${event.message.slice(0, 300)}`;
  const previous = seen.get(key) ?? 0;
  if (now - previous < 30_000) return;
  seen.set(key, now);
  if (seen.size > 200) seen.clear();
  const payload = JSON.stringify({
    app: "ismytripsafe",
    message: event.message.slice(0, 2_000),
    stack: (event.stack ?? "").slice(0, 8_000),
    route: window.location.pathname,
    boundary: event.boundary,
    release: process.env.NEXT_PUBLIC_RELEASE ?? undefined,
    source: "client",
  });
  try {
    if ("sendBeacon" in navigator) {
      navigator.sendBeacon("/api/ops/report", new Blob([payload], { type: "application/json" }));
      return;
    }
  } catch {
    // fall through
  }
  void fetch("/api/ops/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

export function reportClientError(error: unknown, boundary = "client", filename = ""): void {
  if (error instanceof Error) {
    const message = error.message || error.name;
    if (isBenignClientError(message)) return;
    if (isMaskedCrossOriginError(message, filename, error.stack)) return;
    send({ message, stack: error.stack, boundary });
  } else {
    const message = String(error).slice(0, 2_000);
    if (isBenignClientError(message)) return;
    if (isMaskedCrossOriginError(message, filename)) return;
    send({ message, boundary });
  }
}

export function installClientReporter(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (event) => {
    const filename = typeof event.filename === "string" ? event.filename : "";
    if (event.error instanceof Error) {
      reportClientError(event.error, "window.error", filename);
      return;
    }
    // Do not fabricate an Error from an opaque ErrorEvent: its synthetic stack
    // would blame one of our own chunks for a foreign script's failure.
    const message = typeof event.message === "string" ? event.message : "";
    if (message.length === 0 || isMaskedCrossOriginError(message, filename)) return;
    reportClientError(message, "window.error", filename);
  });
  window.addEventListener("unhandledrejection", (event) => {
    // Pass the reason through as-is: wrapping a non-Error reason in a new Error
    // would attach one of our own chunk stacks to an opaque third-party failure.
    reportClientError(event.reason, "unhandledrejection");
  });
}
