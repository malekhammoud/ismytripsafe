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

// Wallet/extension-injected scripts (crypto wallets, TravelPayouts loaders, etc.)
// run in page context and assume `window.ethereum` exists; when it does not they
// throw global-code errors such as
//   "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"
// These are not IsMyTripSafe failures and must never be reported.
const BENIGN_WALLET_INJECTION = /window\.ethereum|selectedAddress/i;

// A cross-origin script with no CORS headers throws from a script the browser
// refuses to expose: window.error delivers `error === null` and the placeholder
// message "Script error." with no stack, filename, or line number. Nothing in it
// can be attributed to this site, so it must never be reported.
const OPAQUE_SCRIPT_ERROR = /^(?:uncaught\s+)?(?:error:\s*)?script error\.?$/i;

// Page-context scripts sometimes reject with a bare phrase instead of an Error:
// browser extensions doing an origin handshake (`new URL(...)`) and the
// TravelPayouts Drive snippet throw the string "invalid origin" with no stack
// and no source location. Nothing first-party produces it — the only occurrence
// in this repo is a 403 JSON body in the nightlife visit route, which the page
// client reads as a status and never rethrows — and a real client failure
// arrives as an Error whose stack carries a /_next/ frame. A window.error that
// does carry a filename is not this shape (the handler appends the location),
// so it keeps reporting.
const BARE_ORIGIN_PHRASE = /^(?:uncaught\s+)?(?:error:\s*)?invalid origin\.?$/i;

// Browser extensions run their content scripts in the page, so an extension's own
// uncaught error reaches window.error with a stack that only ever names extension
// frames. Those are not IsMyTripSafe failures; report only when the stack touches
// at least one site/app frame. A mixed stack (e.g. extension frame plus a
// /_next/static chunk) still counts as ours.
const FOREIGN_ORIGIN = /^(?:chrome-extension|moz-extension|safari-web-extension|chrome):\/\//i;
const STACK_LOCATION = /(?:[a-z][a-z0-9+.-]*:\/\/|\/)[^\s()'"]+/gi;

export function isOpaqueScriptError(message: string): boolean {
  return OPAQUE_SCRIPT_ERROR.test(message.trim());
}

export function isBenignClientError(message: string): boolean {
  const trimmed = message.trim();
  return (
    BENIGN_CLIENT_ERROR.test(trimmed) ||
    BENIGN_WALLET_INJECTION.test(trimmed) ||
    isOpaqueScriptError(trimmed)
  );
}

// A non-Error throw with neither a stack nor a source location is never
// attributable: keep the guard to the known bare phrases so string rejections
// from our own code still reach the intake.
function isLocationlessNoise(message: string): boolean {
  return BARE_ORIGIN_PHRASE.test(message.trim());
}

export function isForeignOriginError(text: string | undefined): boolean {
  if (!text) return false;
  // Wallet/extension-injected global-code failures are misattributed to the site
  // origin (e.g. "global code@https://ismytripsafe.com/netherlands:1:16") but
  // are not first-party code. Drop them along with extension-origin errors.
  if (BENIGN_WALLET_INJECTION.test(text)) return true;
  if (/global code@/i.test(text) && !/\/_next\//i.test(text)) return true;
  const locations = text.match(STACK_LOCATION);
  if (!locations || locations.length === 0) return false;
  return locations.every((location) => FOREIGN_ORIGIN.test(location));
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

export function reportClientError(error: unknown, boundary = "client"): void {
  if (error instanceof Error) {
    const message = error.message || error.name;
    if (isBenignClientError(message)) return;
    if (isForeignOriginError(error.stack) || isForeignOriginError(message)) return;
    send({ message, stack: error.stack, boundary });
  } else {
    const message = String(error).slice(0, 2_000);
    if (isBenignClientError(message)) return;
    if (isLocationlessNoise(message)) return;
    if (isForeignOriginError(message)) return;
    send({ message, boundary });
  }
}

export function installClientReporter(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (event) => {
    if (event.error instanceof Error) {
      reportClientError(event.error, "window.error");
      return;
    }
    // Never synthesise an Error for a non-Error throw: `new Error(event.message)`
    // here would stamp the reporter's own stack onto it, so opaque cross-origin
    // noise would look like a first-party failure. Report the message with its
    // source location instead and let the filters decide.
    const message = typeof event.message === "string" ? event.message : String(event.error ?? "");
    if (message.trim().length === 0 || isBenignClientError(message)) return;
    const location =
      typeof event.filename === "string" && event.filename.length > 0
        ? ` (${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0})`
        : "";
    reportClientError(`${message}${location}`, "window.error");
  });
  window.addEventListener("unhandledrejection", (event) => {
    // Same rule as above: no fabricated stacks for non-Error rejections.
    reportClientError(
      event.reason instanceof Error ? event.reason : String(event.reason),
      "unhandledrejection",
    );
  });
}
