/**
 * Browser error reporter. Sends only the message, stack, route, and boundary name to
 * the app's same-origin intake route. No query strings, cookies, inputs, or storage.
 */

import {
  isBenignClientError,
  isForeignOriginError,
  isOpaqueScriptError,
} from "./error-filters";

export {
  isBenignClientError,
  isForeignOriginError,
  isOpaqueScriptError,
  OPAQUE_SCRIPT_ERROR,
} from "./error-filters";

interface ClientEvent {
  message: string;
  stack?: string;
  boundary: string;
}

const seen = new Map<string, number>();
let installed = false;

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
    if (isOpaqueScriptError(message)) return;
    if (isBenignClientError(message)) return;
    if (isForeignOriginError(error.stack) || isForeignOriginError(message)) return;
    send({ message, stack: error.stack, boundary });
  } else {
    const message = String(error).slice(0, 2_000);
    if (isOpaqueScriptError(message)) return;
    if (isBenignClientError(message)) return;
    if (isForeignOriginError(message)) return;
    send({ message, boundary });
  }
}

export function installClientReporter(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (event) => {
    // Do not fabricate an Error for opaque cross-origin failures: `new Error(...)`
    // would stamp this bundle's own chunk onto an event whose real source the
    // browser deliberately withheld.
    if (event.error instanceof Error) {
      reportClientError(event.error, "window.error");
      return;
    }
    if (typeof event.message === "string" && event.message.length > 0) {
      reportClientError(event.message, "window.error");
    }
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportClientError(event.reason instanceof Error ? event.reason : String(event.reason), "unhandledrejection");
  });
}
