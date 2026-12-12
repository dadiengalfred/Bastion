import "server-only";
import type { Container } from "./docker";

export type Health = "good" | "warn" | "bad";

export function containerTone(c: Container): "good" | "warn" | "bad" | "neutral" {
  if (c.state !== "running") return c.state === "exited" ? "bad" : "neutral";
  if (c.health === "unhealthy") return "bad";
  if (c.health === "starting") return "warn";
  return "good";
}

export function groupHealth(containers: Container[]): Health {
  if (containers.length === 0) return "bad";
  const tones = containers.map(containerTone);
  if (tones.every((t) => t === "good")) return "good";
  if (tones.some((t) => t === "bad")) return "bad";
  return "warn";
}
