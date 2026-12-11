"use client";

import { useEffect } from "react";
import { markHydrationComplete } from "@/lib/third-party-loader";

/**
 * Root-level gate for third-party scripts.
 *
 * The effect is only a hint that React is near done: `markHydrationComplete()`
 * itself waits for `document.readyState === "complete"` plus two animation
 * frames, so a long streamed/ISR report can finish hydrating before any loader
 * is armed. Appending into the layout's `#ith-drive-slot` (never <head>) then
 * cannot become an unexpected node in React's walk of the document (React #418).
 * Mounted once, in the layout.
 */
export function ThirdPartyLoader() {
  useEffect(() => {
    markHydrationComplete();
  }, []);
  return null;
}
