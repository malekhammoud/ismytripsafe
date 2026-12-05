"use client";

import { useEffect } from "react";
import { markHydrationComplete } from "@/lib/third-party-loader";

/**
 * Root-level gate for third-party scripts.
 *
 * The effect runs only after React has hydrated the root tree, which is the one
 * point where appending a <script> to document.head cannot be mistaken for an
 * unexpected node in the document walk (React #418). Mounted once, in the layout.
 */
export function ThirdPartyLoader() {
  useEffect(() => {
    markHydrationComplete();
  }, []);
  return null;
}
