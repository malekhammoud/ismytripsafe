/**
 * Pure client-error classifiers shared by the browser reporter and the
 * same-origin intake route. Server-safe: no window/document access, so the
 * route can apply the same noise filters to payloads from older cached
 * bundles that still report errors the current client drops.
 */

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

// A cross-origin script without CORS headers throws opaquely: the browser
// replaces its message with "Script error." and hides the real source. The only
// such injector on report pages is the TravelPayouts/emrldtp.cc ad loader, so
// these are never first-party failures. Older cached bundles fabricated a stack
// from `new Error(event.message)`, which is why these arrived stamped with a
// Next chunk location.
export const OPAQUE_SCRIPT_ERROR = /^(?:uncaught\s+)?(?:error:\s*)?script error\.?$/i;

export function isBenignClientError(message: string): boolean {
  const trimmed = message.trim();
  return BENIGN_CLIENT_ERROR.test(trimmed) || BENIGN_WALLET_INJECTION.test(trimmed);
}

export function isOpaqueScriptError(message: string | undefined): boolean {
  if (!message) return false;
  return OPAQUE_SCRIPT_ERROR.test(message.trim());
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
