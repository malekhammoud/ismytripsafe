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

// Browser extensions run their content scripts in the page, so an extension's own
// uncaught error reaches window.error with a stack that only ever names extension
// frames. Those are not IsMyTripSafe failures; report only when the stack touches
// at least one site/app frame. A mixed stack (e.g. extension frame plus a
// /_next/static chunk) still counts as ours.
const FOREIGN_ORIGIN = /^(?:chrome-extension|moz-extension|safari-web-extension|chrome):\/\//i;
const STACK_LOCATION = /(?:[a-z][a-z0-9+.-]*:\/\/|\/)[^\s()'"]+/gi;

export function isBenignClientError(message: string): boolean {
  const trimmed = message.trim();
  return BENIGN_CLIENT_ERROR.test(trimmed) || BENIGN_WALLET_INJECTION.test(trimmed);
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
    if (isForeignOriginError(message)) return;
    send({ message, boundary });
  }
}

export function installClientReporter(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (event) => {
    reportClientError(event.error instanceof Error ? event.error : new Error(event.message), "window.error");
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportClientError(event.reason instanceof Error ? event.reason : new Error(String(event.reason)), "unhandledrejection");
  });
}
