import type { ContainerState } from "@/lib/cli";

type Tone = "good" | "warn" | "bad" | "neutral";

export function deploymentBadge(status: string): { tone: Tone; label: string } {
  switch (status) {
    case "queued":
      return { tone: "warn", label: "Queued" };
    case "building":
      return { tone: "warn", label: "Building" };
    case "starting":
      return { tone: "warn", label: "Starting" };
    case "live":
      return { tone: "good", label: "Live" };
    case "failed":
      return { tone: "bad", label: "Failed" };
    case "superseded":
      return { tone: "neutral", label: "Replaced" };
    default:
      return { tone: "neutral", label: status };
  }
}

export function serviceBadge(state: ContainerState | null, hasLive: boolean, deploying: boolean): { tone: Tone; label: string } {
  if (!hasLive) return deploying ? { tone: "bad", label: "Not live yet" } : { tone: "bad", label: "Not deployed" };
  if (!state) return { tone: "bad", label: "Missing" };
  if (!state.running) return { tone: "neutral", label: "Stopped" };
  return { tone: "good", label: deploying ? "Live · deploying" : "Live" };
}
