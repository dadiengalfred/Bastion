import type { EngineServer } from "@/lib/enginecore";

export function serverBadge(s: EngineServer) {
  if (s.is_usable ?? s.settings?.is_usable) return { tone: "good", label: "Ready" } as const;
  if (s.is_reachable ?? s.settings?.is_reachable) return { tone: "warn", label: "Connected, not set up" } as const;
  return { tone: "neutral", label: "Not connected" } as const;
}

/** Where a resource from a server's list is managed in the panel. */
export function resourceHref(type: string | undefined, uuid: string): string | null {
  if (type === "application") return `/services/app/${uuid}`;
  if (type === "service") return `/services/svc/${uuid}`;
  if (type?.startsWith("standalone-")) return `/databases/db/${uuid}`;
  return null;
}
