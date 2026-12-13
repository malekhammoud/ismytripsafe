/**
 * TravelPayouts Drive monetization loader (the network's emrldtp.cc snippet).
 *
 * The snippet is an async, self-appending <script>. Next 16 hydrates the entire
 * document (`hydrateRoot(document, …)`), so a node appended to <head> while React
 * is still walking the tree becomes an unexpected sibling and surfaces as a
 * React #418 "HTML" hydration mismatch — which is what readers hit on long ISR
 * report pages when they scroll before hydration finishes.
 *
 * So nothing here may touch the DOM before the root tree has hydrated.
 * `arm()` only records that the page is idle or that the reader has interacted;
 * `markHydrated()` is the single gate that lets the append happen. The
 * interaction fast path is kept — it just sets a flag now instead of injecting,
 * so a reader who scrolls early still gets the ad the moment hydration lands.
 *
 * The script is appended into a `#ith-drive-slot` container that this module
 * creates imperatively (never into a React-rendered node, never into <head>):
 * <head> is exactly the sibling React's document walk trips over, and a vendor
 * child inside a React-owned element makes React's commit-time `insertBefore`
 * reference a node it no longer owns — the `NotFoundError` seen on /map during
 * client-side navigations. `markHydrationComplete()` also waits for
 * `document.readyState === "complete"` plus two animation frames, because a
 * component effect alone can still fire while a long streamed page is finishing
 * its hydration.
 *
 * The gate is shared: `isHydrationComplete()` / `onHydrationComplete()` are the
 * same source of truth for other loaders that append nodes, notably the PostHog
 * bootstrap in lib/analytics.ts.
 */

export const DRIVE_SCRIPT_ID = "travelpayouts-drive";
export const DRIVE_SCRIPT_SRC = "https://emrldtp.cc/NTgzNjQ3.js?t=583647";
// Created by `inject()` below and reused on every later call. No React tree
// renders this id: the container must never be a child React owns.
export const DRIVE_CONTAINER_ID = "ith-drive-slot";

const INTERACTION_EVENTS = ["pointerdown", "keydown", "scroll"] as const;

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
};

export type ThirdPartyLoader = {
  arm: () => void;
  markHydrated: () => void;
  inject: () => void;
  isInjected: () => boolean;
};

export function createThirdPartyLoader(win: IdleWindow, doc: Document): ThirdPartyLoader {
  let hydrated = false;
  let idle = false;
  let interacted = false;
  let injected = false;
  let armed = false;
  let idleScheduled = false;

  function inject(): void {
    // The only guard that matters against React #418: never before hydration.
    if (injected || !hydrated) return;
    if (doc.getElementById(DRIVE_SCRIPT_ID)) {
      injected = true;
      return;
    }
    // The container is ours, not React's: create it on first use, append it to
    // <body> and reuse it afterwards. Nothing React renders ever receives a
    // vendor child this way, so React's insertion anchors stay valid across
    // client-side navigations (the /map `insertBefore` NotFoundError).
    // <head> is never a target either: appending there is what became an
    // unexpected sibling in React's positional walk.
    const body = doc.body ?? null;
    // No document to append to yet: leave the gate open so the next
    // idle/interaction signal can retry instead of losing the injection.
    if (!body) return;
    let target = doc.getElementById(DRIVE_CONTAINER_ID);
    if (!target) {
      target = doc.createElement("div");
      target.id = DRIVE_CONTAINER_ID;
      target.setAttribute("aria-hidden", "true");
      body.appendChild(target);
    }
    injected = true;
    const script = doc.createElement("script");
    script.async = true;
    script.id = DRIVE_SCRIPT_ID;
    script.setAttribute("data-cmp-ab", "2");
    script.src = DRIVE_SCRIPT_SRC;
    target.appendChild(script);
  }

  function whenIdle(): void {
    idle = true;
    inject();
  }

  function scheduleIdle(): void {
    if (idleScheduled) return;
    idleScheduled = true;
    if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(whenIdle, { timeout: 5000 });
    else win.setTimeout(whenIdle, 4000);
  }

  function arm(): void {
    if (armed) return;
    armed = true;
    // `load` can still land before React finishes hydrating on a slow connection,
    // so it only marks the page as ready — `inject()` re-checks hydration.
    if (doc.readyState === "complete") scheduleIdle();
    else win.addEventListener("load", scheduleIdle, { once: true });
    for (const event of INTERACTION_EVENTS) {
      win.addEventListener(
        event,
        () => {
          interacted = true;
          inject();
        },
        { once: true, passive: true },
      );
    }
  }

  function markHydrated(): void {
    hydrated = true;
    if (idle || interacted) inject();
    else scheduleIdle();
  }

  return { arm, markHydrated, inject, isInjected: () => injected };
}

let browserLoader: ThirdPartyLoader | null = null;

function browser(): ThirdPartyLoader | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (!browserLoader) browserLoader = createThirdPartyLoader(window as IdleWindow, document);
  return browserLoader;
}

let hydrationComplete = false;
let hydrationPending = false;
const hydrationWaiters: Array<() => void> = [];

/**
 * True once React has hydrated the root tree — the only safe moment to touch
 * the document. Shared by every third-party script, analytics included.
 */
export function isHydrationComplete(): boolean {
  return hydrationComplete;
}

/**
 * Runs `callback` once hydration is complete, or immediately if it already is.
 * The gate for anything that may append a node or otherwise mutate the document
 * (analytics SDKs load remote scripts into <head>).
 */
export function onHydrationComplete(callback: () => void): void {
  if (hydrationComplete) {
    callback();
    return;
  }
  hydrationWaiters.push(callback);
}

function openGate(): void {
  if (hydrationComplete) return;
  const loader = browser();
  if (!loader) return;
  hydrationComplete = true;
  loader.arm();
  loader.markHydrated();
  for (const callback of hydrationWaiters.splice(0)) callback();
}

function afterTwoFrames(callback: () => void): void {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
    // No animation frames (very old browsers): one macrotask after `load` still
    // puts the injection after the current hydration commit, never inside it.
    setTimeout(callback, 0);
    return;
  }
  // First frame: after this commit. Second frame: after the browser painted it.
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(callback);
  });
}

/**
 * Called from the root layout's hydration effect. Until this runs, no third
 * party script may be appended to the document: it arms the inert idle/interaction
 * listeners and opens the injection gate for every registered waiter.
 *
 * The effect is only a hint. On a long ISR report it can run while the document
 * is still streaming and hydrating, so the gate additionally waits for
 * `readyState === "complete"` and two animation frames.
 */
export function markHydrationComplete(): void {
  if (hydrationComplete || hydrationPending) return;
  if (typeof document === "undefined" || typeof window === "undefined") return;
  hydrationPending = true;
  const open = () => {
    afterTwoFrames(() => {
      hydrationPending = false;
      openGate();
    });
  };
  if (document.readyState === "complete") open();
  else window.addEventListener("load", open, { once: true });
}
