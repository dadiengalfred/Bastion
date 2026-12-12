import type { ContainerState } from "@/lib/cli";
import type { Engine } from "@/lib/engines";

const MARKS: Record<Engine, { text: string; bg: string; fg: string }> = {
  postgres: { text: "Pg", bg: "#e6eef8", fg: "#336791" },
  mysql: { text: "My", bg: "#e7f1f5", fg: "#00758f" },
  mariadb: { text: "Ma", bg: "#f3ece6", fg: "#a2693c" },
  mongodb: { text: "Mo", bg: "#e8f5e9", fg: "#13aa52" },
  redis: { text: "Rd", bg: "#fbe9e7", fg: "#d82c20" },
};

export function EngineMark({ engine, size = 48 }: { engine: Engine; size?: number }) {
  const m = MARKS[engine];
  return (
    <span
      className="grid place-items-center rounded-2xl text-[15px] font-semibold"
      style={{ width: size, height: size, background: m.bg, color: m.fg }}
    >
      {m.text}
    </span>
  );
}

export function stateBadge(
  state: ContainerState | null,
  job: { state: "creating" | "failed"; error?: string } | null,
): { tone: "good" | "warn" | "bad" | "neutral"; label: string } {
  if (job?.state === "creating") return { tone: "bad", label: "Not ready yet" };
  if (job?.state === "failed") return { tone: "bad", label: "Failed to start" };
  if (!state) return { tone: "bad", label: "Missing" };
  if (!state.running) return { tone: "neutral", label: "Stopped" };
  if (state.health === "starting") return { tone: "bad", label: "Not ready yet" };
  if (state.health === "unhealthy") return { tone: "bad", label: "Unhealthy" };
  return { tone: "good", label: "Running" };
}
