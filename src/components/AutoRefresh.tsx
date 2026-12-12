"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-renders the page on a timer while something is in progress (a database starting, a build). */
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(id);
  }, [router, everyMs]);
  return null;
}
