"use client";

import { useEffect } from "react";
import { markHydrationComplete } from "@/lib/third-party-loader";

/**
 * Root-level gate for third-party scripts.
 *
 * The effect is only a hint that React is near done: `markHydrationComplete()`
 * itself waits for `document.readyState === "complete"` plus two animation
 * frames, so a long streamed/ISR report can finish hydrating before any loader
 * is armed. The ad loader then appends into its own `#ith-drive-slot` container
 * in <body> (never <head>, never a node React renders), so the injection cannot
 * become an unexpected node in React's walk of the document (React #418) or
 * invalidate React's insertion anchor on a later navigation.
 * Mounted once, in the layout.
 */
export function ThirdPartyLoader() {
  useEffect(() => {
    markHydrationComplete();
  }, []);
  return null;
}
