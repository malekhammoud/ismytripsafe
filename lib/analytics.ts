"use client";

/**
 * Privacy-safe PostHog analytics for IsMyTripSafe.
 *
 * The product handles health-adjacent travel profiles. We therefore never send
 * query strings, profile fields, free text, account ids, or report contents.
 * Only explicit, low-cardinality events and public page paths leave the browser.
 */

import type { CaptureResult, PostHog } from "posthog-js";

import { isHydrationComplete, onHydrationComplete } from "./third-party-loader";

const PRODUCT = "ismytripsafe";
const RELEASE = process.env.NEXT_PUBLIC_RELEASE || "unknown";
const POSTHOG_KEY =
  process.env.NEXT_PUBLIC_POSTHOG_KEY ||
  "phc_BL8wa5sXcYHPTNHbDsxfXiQHTZSgxBZ9UCrSZfPyM7cB";
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "/ingest";

const SENSITIVE_KEY =
  /(^|_|\$)(email|phone|address|name|condition|diagnosis|medication|symptom|health|trip|itinerary|place|party|age|gender|style|comment|message|query|token|secret|password|cookie|user|account)$/i;
const SAFE_SYSTEM_KEY = new Set(["$current_url", "$pathname", "$referrer", "$referring_domain"]);
const PATH_NAME_KEY = /(?:^|_|\$)(?:path|pathname)$/i;
const URL_NAME_KEY = /(?:^|_|\$)(?:url|uri|href|referrer|referer)$/i;
const MAX_QUEUE = 40;
const GLOBAL_CLIENT_KEY = "__ismytripsafePosthog";
const GLOBAL_QUEUE_KEY = "__ismytripsafeGrowthQueue";

type AnalyticsProps = Record<string, unknown>;
type QueuedEvent = { event: string; props: AnalyticsProps; path?: string };
type Exposure = { experiment_id: string; variant: "treatment" | "control" };

let client: PostHog | null = null;
let starting: Promise<PostHog | null> | null = null;
let lastPageview = { path: "", at: 0 };
let scrollMarks = new Set<number>();
let scrollQueued = false;
let exposure: Record<string, Exposure> = {};
let exposurePromise: Promise<void> | null = null;
let pageStartedAt = Date.now();
let dwellSent = false;
let seenImpressions = new Set<string>();
let seenSections = new Set<string>();
let observedCtas = new WeakSet<Element>();
let observedSections = new WeakSet<Element>();
let ctaImpressionObserver: IntersectionObserver | null = null;
let sectionObserver: IntersectionObserver | null = null;
let scanTimeout: number | null = null;

function stripPath(value: string): string {
  if (value.startsWith("$")) return value;
  const pathLike = value.startsWith("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  if (!pathLike) return value.split("?")[0].split("#")[0].slice(0, 300);
  try {
    const url = new URL(value, window.location.origin);
    return url.pathname.slice(0, 300);
  } catch {
    return value.split("?")[0].split("#")[0].slice(0, 300);
  }
}

function stripUrl(value: string): string {
  // PostHog uses sentinels such as `$direct` for internal referrer fields.
  if (value.startsWith("$")) return value;
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  if (!absolute && !value.startsWith("/")) return value.split("?")[0].split("#")[0].slice(0, 300);
  try {
    const url = new URL(value, window.location.origin);
    return `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    return value.split("?")[0].split("#")[0].slice(0, 300);
  }
}

function sanitizeString(key: string, value: string): string {
  if (key === "page" || key.endsWith("_page") || PATH_NAME_KEY.test(key)) return stripPath(value);
  if (URL_NAME_KEY.test(key)) return stripUrl(value);
  return value.slice(0, 300);
}

function sanitizeValue(key: string, value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return sanitizeString(key, value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => (typeof item === "string" ? item.slice(0, 120) : typeof item === "number" || typeof item === "boolean" ? item : null))
      .filter((item) => item !== null);
  }
  if (typeof value === "object" && depth < 2) {
    return sanitizeProps(value as AnalyticsProps, depth + 1);
  }
  return undefined;
}

export function sanitizeProps(input: AnalyticsProps = {}, depth = 0): AnalyticsProps {
  const output: AnalyticsProps = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY.test(key) && !SAFE_SYSTEM_KEY.has(key)) continue;
    const clean = sanitizeValue(key, value, depth);
    if (clean !== undefined) output[key] = clean;
  }
  return output;
}

function safePath(path: string): string {
  const clean = path.split("?")[0].split("#")[0] || "/";
  return clean.startsWith("/") ? clean : `/${clean}`;
}

function page(): string {
  return safePath(window.location.pathname);
}

const STATIC_PAGE_TYPES: Record<string, string> = {
  about: "about",
  credits: "credits",
  destinations: "destinations",
  disclaimer: "disclaimer",
  feedback: "feedback",
  geocode: "geocode",
  health: "health",
  "how-it-works": "how_it_works",
  map: "map",
  methodology: "methodology",
  nightlife: "nightlife_index",
  ops: "ops",
  research: "research",
  resolve: "resolve",
  search: "search",
  zones: "zones",
};

export function pageType(path: string): string {
  const clean = safePath(path);
  const segments = clean.split("/").filter(Boolean);
  if (segments.length === 0) return "home";
  const first = segments[0];
  if (first === "api" || first === "ingest") return "api";
  if (first === "nightlife") return segments.length === 1 ? "nightlife_index" : "nightlife_guide";
  if (segments.length === 1 && Object.hasOwn(STATIC_PAGE_TYPES, first)) return STATIC_PAGE_TYPES[first];
  if (segments.length === 1) return "country_hub";
  if (segments.length === 2) return "city_report";
  if (segments.length === 3 && segments[2] === "nightlife") return "nightlife_report";
  return "other";
}

function pathDepth(path: string): number {
  return safePath(path).split("/").filter(Boolean).length;
}

export function referrerClass(referrer = typeof document !== "undefined" ? document.referrer : "", origin = typeof window !== "undefined" ? window.location.origin : ""): string {
  if (!referrer) return "direct";
  try {
    const url = new URL(referrer);
    if (origin !== "" && url.origin === origin) return "internal";
    const host = url.hostname.toLowerCase();
    if (/(^|\.)google\./.test(host) || host === "google.com" || /(^|\.)google\.[a-z.]+$/.test(host)) return "google";
    if (/(^|\.)bing\.com$/.test(host)) return "bing";
    if (/(^|\.)duckduckgo\.com$/.test(host)) return "duckduckgo";
    if (/(^|\.)yahoo\./.test(host) || /(^|\.)search\.yahoo\.com$/.test(host)) return "yahoo";
    if (/(^|\.)ecosia\.org$/.test(host)) return "ecosia";
    if (/(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$/.test(host)) return "chatgpt";
    if (/(^|\.)perplexity\.ai$/.test(host)) return "perplexity";
    if (/(^|\.)(claude\.ai|anthropic\.com)$/.test(host)) return "claude";
    if (/(^|\.)(gemini\.google\.com|copilot\.microsoft\.com)$/.test(host)) return "ai_assistant";
    if (/(^|\.)(facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com|reddit\.com|linkedin\.com|pinterest\.com)$/.test(host)) return "social";
    return "referral";
  } catch {
    return "unknown";
  }
}

function loadExposure(): Promise<void> {
  if (exposurePromise !== null) return exposurePromise;
  if (typeof fetch !== "function") return Promise.resolve();
  exposurePromise = (async () => {
    try {
      const response = await fetch("/api/experiments", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return;
      const data = (await response.json()) as { pages?: Record<string, unknown> };
      const pages = data && typeof data.pages === "object" && data.pages !== null ? data.pages : {};
      const next: Record<string, Exposure> = {};
      for (const [rawPath, rawValue] of Object.entries(pages)) {
        if (typeof rawPath !== "string" || rawValue === null || typeof rawValue !== "object") continue;
        const value = rawValue as Record<string, unknown>;
        if (typeof value.experimentId !== "string" || value.experimentId.length === 0) continue;
        if (value.variant !== "treatment" && value.variant !== "control") continue;
        next[safePath(rawPath)] = { experiment_id: value.experimentId.slice(0, 80), variant: value.variant };
      }
      exposure = next;
    } catch {
      // Analytics still works without experiment attribution.
    }
  })();
  return exposurePromise;
}

function withEnvelope(event: string, props: AnalyticsProps, pathOverride?: string): AnalyticsProps {
  const sourcePath = pathOverride ?? (typeof props.page === "string" ? props.page : page());
  const path = safePath(sourcePath);
  const output: AnalyticsProps = {
    ...props,
    product: PRODUCT,
    release: RELEASE,
    page: path,
    page_type: pageType(path),
    page_depth: pathDepth(path),
    referrer_class: referrerClass(),
  };
  const hit = exposure[path];
  output.in_experiment = hit !== undefined;
  if (hit) {
    output.experiment_id = hit.experiment_id;
    output.variant = hit.variant;
  }
  if (event === "$pageview") output.referrer_class = referrerClass();
  return output;
}

function syncSuperProps(path: string): void {
  const active = sharedClient();
  if (active === null) return;
  const clean = safePath(path);
  active.register({
    product: PRODUCT,
    release: RELEASE,
    page: clean,
    page_type: pageType(clean),
    page_depth: pathDepth(clean),
    referrer_class: referrerClass(),
  });
  const hit = exposure[clean];
  if (hit) {
    active.register({ in_experiment: true, experiment_id: hit.experiment_id, variant: hit.variant });
  } else {
    active.register({ in_experiment: false });
    active.unregister("experiment_id");
    active.unregister("variant");
  }
}

function sharedWindow(): Window & Record<string, unknown> {
  return window as unknown as Window & Record<string, unknown>;
}

function sharedClient(): PostHog | null {
  if (client) return client;
  const candidate = sharedWindow()[GLOBAL_CLIENT_KEY];
  return candidate && typeof (candidate as PostHog).capture === "function" ? (candidate as PostHog) : null;
}

function sharedQueue(): QueuedEvent[] {
  const w = sharedWindow();
  if (!Array.isArray(w[GLOBAL_QUEUE_KEY])) w[GLOBAL_QUEUE_KEY] = [];
  return w[GLOBAL_QUEUE_KEY] as QueuedEvent[];
}

function sanitizePropertyValue(key: string, value: unknown, depth = 0): unknown {
  if (typeof value === "string") return sanitizeString(key, value);
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizePropertyValue(key, item, depth + 1));
  }
  if (value !== null && typeof value === "object" && depth < 3) {
    const output: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(childKey) && !SAFE_SYSTEM_KEY.has(childKey) && childKey !== "token") continue;
      output[childKey] = sanitizePropertyValue(childKey, childValue, depth + 1);
    }
    return output;
  }
  return value;
}

function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  const source = (event.properties && typeof event.properties === "object"
    ? event.properties
    : {}) as Record<string, unknown>;
  const properties: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === "$set" || key === "$set_once" || key === "$ip" || key === "$search") continue;
    if (SENSITIVE_KEY.test(key) && !SAFE_SYSTEM_KEY.has(key) && key !== "token") continue;
    properties[key] = sanitizePropertyValue(key, value);
  }
  return { ...event, properties } as CaptureResult;
}

async function start(): Promise<PostHog | null> {
  if (typeof window === "undefined") return null;
  const existing = sharedClient();
  if (existing) {
    await loadExposure();
    client = existing;
    syncSuperProps(page());
    return existing;
  }
  if (starting) return starting;
  const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (privacy.doNotTrack === "1" || privacy.globalPrivacyControl === true) return null;
  starting = loadExposure()
    .then(() => import("posthog-js"))
    .then(({ default: posthog }) => {
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        ui_host: "https://us.posthog.com",
        defaults: "2026-06-25",
        person_profiles: "identified_only",
        persistence: "localStorage",
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: true,
        capture_exceptions: false,
        capture_heatmaps: false,
        capture_dead_clicks: false,
        disable_session_recording: true,
        enable_recording_console_log: false,
        session_recording: {
          maskAllInputs: true,
        },
        capture_performance: { web_vitals: true, network_timing: false },
        // Belt and braces: the hydration gate below is the real fix, but if any
        // future path ever starts analytics early, keep posthog's remote-config
        // loader out of <head> so it cannot become a mid-walk sibling.
        external_scripts_inject_target: "body",
        respect_dnt: true,
        before_send: beforeSend,
      });
      posthog.register({ product: PRODUCT, release: RELEASE });
      sharedWindow()[GLOBAL_CLIENT_KEY] = posthog;
      client = posthog;
      syncSuperProps(page());
      const pending = sharedQueue();
      const batch = pending.splice(0);
      for (const item of batch) {
        const itemPath = item.path ?? (typeof item.props.page === "string" ? item.props.page : page());
        posthog.capture(item.event, sanitizeProps(withEnvelope(item.event, item.props, itemPath)));
      }
      return posthog;
    })
    .catch(() => null)
    .finally(() => {
      starting = null;
    });
  return starting;
}

let initialized = false;
let launched = false;
let started = false;
let wanted = false;

function startAnalytics(): void {
  if (started) return;
  started = true;
  void start();
}

/**
 * Runs only once the root document has hydrated (lib/third-party-loader.ts).
 * posthog-js appends its remote-config/web-vitals scripts to the document
 * (defaults ≥ '2026-01-30' target <head>), so starting it during hydration puts
 * an unexpected node in React's positional walk and surfaces as #418 "HTML" on
 * long ISR report pages — the same failure the Drive loader already guards.
 */
function launch(): void {
  if (launched) return;
  launched = true;
  // Both installers mutate document.documentElement.dataset and add document
  // listeners; they may not run while React is hydrating.
  installClickTracking();
  installScrollTracking();
  installEngagementTracking();
  if (wanted) {
    // A reader who scrolled or tapped early still gets analytics immediately —
    // the signal was recorded, not acted on, before hydration.
    startAnalytics();
    return;
  }
  const idleWindow = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (document.readyState === "complete") {
    if (typeof idleWindow.requestIdleCallback === "function") idleWindow.requestIdleCallback(startAnalytics, { timeout: 3000 });
    else setTimeout(startAnalytics, 2000);
  } else {
    window.addEventListener("load", startAnalytics, { once: true });
  }
}

export function initAnalytics(): void {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;
  for (const event of ["pointerdown", "keydown", "scroll"] as const) {
    window.addEventListener(
      event,
      () => {
        // Pre-hydration this only records intent; the gate below starts PostHog.
        wanted = true;
        if (isHydrationComplete()) startAnalytics();
      },
      { once: true, passive: true },
    );
  }
  onHydrationComplete(launch);
}

export function capture(event: string, props: AnalyticsProps = {}): void {
  if (!/^[a-z0-9_$]{1,80}$/i.test(event)) return;
  const path = safePath(typeof props.page === "string" ? props.page : page());
  const clean = sanitizeProps(withEnvelope(event, props, path));
  const active = sharedClient();
  if (active) {
    active.capture(event, clean);
    return;
  }
  const pending = sharedQueue();
  if (pending.length < MAX_QUEUE) pending.push({ event, props: clean, path });
}

export function trackPageview(path = page()): void {
  const clean = safePath(path);
  const now = Date.now();
  if (lastPageview.path === clean && now - lastPageview.at < 1500) return;
  if (lastPageview.path !== "" && lastPageview.path !== clean) flushPageDwell(lastPageview.path);
  const navigation = lastPageview.path === "" ? "initial" : "client";
  lastPageview = { path: clean, at: now };
  scrollMarks = new Set();
  resetPageEngagement();
  syncSuperProps(clean);
  capture("$pageview", {
    $current_url: `${window.location.origin}${clean}`,
    $pathname: clean,
    page: clean,
    navigation,
  });
}

function ctaFromHref(href: string): string | null {
  if (href.startsWith("/sign-up")) return "signup";
  if (href.startsWith("/pricing")) return "pricing";
  if (href.startsWith("/?place=")) return "personalize_report";
  if (href.startsWith("/map")) return "district_map";
  return null;
}

function ctaForElement(target: Element): string | null {
  const explicit = target instanceof HTMLElement ? target.dataset.cta : undefined;
  if (explicit) return explicit;
  if (target instanceof HTMLAnchorElement) return ctaFromHref(target.getAttribute("href") || "");
  return null;
}

function surfaceFor(target: Element): string {
  const explicit = target.closest<HTMLElement>("[data-surface]")?.dataset.surface;
  if (explicit) return explicit.slice(0, 80);
  const section = target.closest<HTMLElement>("section[id], [data-section], header, footer, nav, aside, main");
  if (section) {
    if (section.id) return `section:${section.id}`.slice(0, 80);
    if (section.dataset.section) return `section:${section.dataset.section}`.slice(0, 80);
    return section.tagName.toLowerCase();
  }
  return "unknown";
}

function installClickTracking(): void {
  if (typeof document === "undefined" || document.documentElement.dataset.ithAnalyticsClick === "1") return;
  document.documentElement.dataset.ithAnalyticsClick = "1";
  document.addEventListener(
    "click",
    (event) => {
      const clicked = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-cta], a[href], summary") : null;
      if (clicked === null) return;
      const summary = clicked.tagName === "SUMMARY" ? clicked : clicked.closest("summary");
      const details = summary?.parentElement;
      if (details instanceof HTMLDetailsElement) {
        const section = details.closest<HTMLElement>("section[id], [data-section]");
        const siblings = details.parentElement ? Array.from(details.parentElement.children) : [];
        capture("details_toggle", {
          open: !details.open,
          section: section?.id || section?.dataset.section || "unknown",
          index: Math.max(0, siblings.indexOf(details)),
          page: page(),
        });
      }
      const target = clicked.closest<HTMLElement>("[data-cta], a[href]") ?? clicked;
      const cta = ctaForElement(target);
      if (cta) {
        capture("cta_click", {
          cta,
          surface: surfaceFor(target),
          page: page(),
        });
      }
      if (target instanceof HTMLAnchorElement) {
        const href = target.getAttribute("href") || "";
        if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return;
        try {
          const url = new URL(href, window.location.origin);
          if (url.protocol !== "http:" && url.protocol !== "https:") return;
          const surface = surfaceFor(target);
          if (url.origin === window.location.origin) {
            if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/ingest/") && !url.pathname.startsWith("/__clerk")) {
              capture("link_click", {
                href_kind: "internal",
                href_path: url.pathname.slice(0, 200),
                surface,
                page: page(),
              });
            }
            return;
          }
          capture("outbound_click", {
            href_host: url.hostname.slice(0, 120),
            href_path: url.pathname.slice(0, 200),
            surface,
            page: page(),
          });
          capture("link_click", {
            href_kind: "external",
            href_host: url.hostname.slice(0, 120),
            href_path: url.pathname.slice(0, 200),
            surface,
            page: page(),
          });
        } catch {
          // ignore malformed hrefs
        }
      }
    },
    { capture: true },
  );
}

function installScrollTracking(): void {
  if (typeof window === "undefined" || document.documentElement.dataset.ithAnalyticsScroll === "1") return;
  document.documentElement.dataset.ithAnalyticsScroll = "1";
  const check = () => {
    scrollQueued = false;
    const doc = document.documentElement;
    const height = doc.scrollHeight - window.innerHeight;
    if (height <= 0) return;
    const percent = Math.min(100, Math.round((window.scrollY / height) * 100));
    for (const mark of [25, 50, 75, 100]) {
      if (percent >= mark && !scrollMarks.has(mark)) {
        scrollMarks.add(mark);
        capture("scroll_depth", { percent: mark, page: page() });
      }
    }
  };
  window.addEventListener(
    "scroll",
    () => {
      if (scrollQueued) return;
      scrollQueued = true;
      window.requestAnimationFrame(check);
    },
    { passive: true },
  );
}

const CTA_TARGET_SELECTOR =
  '[data-cta], a[href^="/?place="], a[href^="/sign-up"], a[href^="/pricing"], a[href^="/map"]';

function dwellBucket(seconds: number): string {
  if (seconds < 5) return "0-4";
  if (seconds < 15) return "5-14";
  if (seconds < 30) return "15-29";
  if (seconds < 60) return "30-59";
  if (seconds < 180) return "60-179";
  return "180+";
}

function flushPageDwell(explicitPath?: string): void {
  if (dwellSent || typeof document === "undefined") return;
  dwellSent = true;
  const seconds = Math.min(600, Math.max(0, Math.round((Date.now() - pageStartedAt) / 1000)));
  const target = typeof explicitPath === "string" && explicitPath.startsWith("/") ? explicitPath : page();
  capture("page_dwell", { page: target, dwell_bucket: dwellBucket(seconds) });
}

function scanEngagementTargets(): void {
  if (typeof document === "undefined") return;
  if (ctaImpressionObserver !== null) {
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(CTA_TARGET_SELECTOR))) {
      if (observedCtas.has(element)) continue;
      observedCtas.add(element);
      if (ctaForElement(element) !== null) ctaImpressionObserver.observe(element);
    }
  }
  if (sectionObserver !== null) {
    for (const element of Array.from(document.querySelectorAll<HTMLElement>("section[id], [data-section]"))) {
      if (observedSections.has(element)) continue;
      observedSections.add(element);
      sectionObserver.observe(element);
    }
  }
}

function scheduleEngagementScan(delay = 200): void {
  if (typeof window === "undefined") return;
  if (scanTimeout !== null) window.clearTimeout(scanTimeout);
  scanTimeout = window.setTimeout(() => {
    scanTimeout = null;
    scanEngagementTargets();
  }, delay);
}

function resetPageEngagement(): void {
  if (typeof window === "undefined") return;
  pageStartedAt = Date.now();
  dwellSent = false;
  seenImpressions = new Set<string>();
  seenSections = new Set<string>();
  observedCtas = new WeakSet<Element>();
  observedSections = new WeakSet<Element>();
  ctaImpressionObserver?.disconnect();
  sectionObserver?.disconnect();
  scheduleEngagementScan(150);
}

function installEngagementTracking(): void {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    document.documentElement.dataset.ithAnalyticsEngagement === "1"
  ) {
    return;
  }
  document.documentElement.dataset.ithAnalyticsEngagement = "1";

  if (typeof IntersectionObserver !== "undefined") {
    ctaImpressionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
          const element = entry.target;
          const cta = ctaForElement(element);
          if (cta === null) continue;
          const surface = surfaceFor(element);
          const key = `${cta}|${surface}|${page()}`;
          if (seenImpressions.has(key)) continue;
          seenImpressions.add(key);
          capture("cta_impression", { cta, surface, page: page() });
        }
      },
      { threshold: [0.5] },
    );
    sectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.35) continue;
          const element = entry.target as HTMLElement;
          const id = (element.id || element.dataset.section || "").slice(0, 80);
          if (!id) continue;
          const key = `${id}|${page()}`;
          if (seenSections.has(key)) continue;
          seenSections.add(key);
          capture("section_view", { section: id, page: page() });
        }
      },
      { threshold: [0.35] },
    );
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPageDwell();
  });
  window.addEventListener("pagehide", () => flushPageDwell());

  if (typeof MutationObserver !== "undefined" && document.body !== null) {
    const mutations = new MutationObserver(() => scheduleEngagementScan(200));
    mutations.observe(document.body, { childList: true, subtree: true });
  }
  scheduleEngagementScan(0);
}
