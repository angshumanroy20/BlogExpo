"use client";

import { useEffect, useRef } from "react";

interface PageViewBeaconProps {
  path: string;
  postSlug?: string;
}

/**
 * Tiny cookie-free page-view beacon. Sends only pathname, optional post slug,
 * and document.referrer (stripped server-side to hostname only).
 */
export function PageViewBeacon({ path, postSlug }: PageViewBeaconProps) {
  const sentRef = useRef<string | null>(null);

  useEffect(() => {
    const key = `${path}:${postSlug ?? ""}`;
    if (sentRef.current === key) {
      return;
    }
    sentRef.current = key;

    const payload = JSON.stringify({
      path,
      ...(postSlug ? { postSlug } : {}),
      ...(document.referrer ? { referrer: document.referrer } : {}),
    });

    try {
      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon("/api/public/analytics/view", blob);
        return;
      }
      void fetch("/api/public/analytics/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
        credentials: "omit",
      });
    } catch {
      // Never break reading experience on analytics error.
    }
  }, [path, postSlug]);

  return null;
}
