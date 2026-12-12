import { Lock } from "lucide-react";
import type { Container } from "@/lib/docker";
import { formatBytes } from "@/lib/format";
import { containerTone } from "@/lib/health";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";
import { isProtected, protectedProjects } from "@/lib/settings";
import { RestartButton } from "./RestartButton";
import { StatusDot } from "./ui";

function statusLabel(c: Container): string {
  if (c.state !== "running") return c.state.charAt(0).toUpperCase() + c.state.slice(1);
  if (c.health === "healthy") return "Healthy";
  if (c.health === "unhealthy") return "Unhealthy";
  if (c.health === "starting") return "Starting";
  return "Running";
}

export async function ContainerTable({
  containers,
  memory,
  compact = false,
}: {
  containers: Container[];
  memory?: Map<string, number | null>;
  compact?: boolean;
}) {
  const session = await getSession();
  const mayRestart = session !== null && can(session.user.role, "containers:restart");
  const locked = protectedProjects();
  if (containers.length === 0) {
    return <p className="py-6 text-center text-[14px] text-muted">No containers.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className={`w-full text-left text-[14px] whitespace-nowrap ${compact ? "" : "min-w-[720px]"}`}>
        <thead className="bg-frame text-[13px] text-muted">
          <tr>
            <th className="px-4 py-3 font-normal">Name</th>
            {!compact && <th className="px-4 py-3 font-normal">Image</th>}
            <th className="px-4 py-3 font-normal">Status</th>
            <th className="px-4 py-3 font-normal">Uptime</th>
            {memory && <th className="px-4 py-3 font-normal">Memory</th>}
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {containers.map((c) => (
            <tr key={c.id} className="border-t border-line">
              <td className="px-4 py-3 font-medium">{c.service ?? c.name}</td>
              {!compact && (
                <td className="max-w-[240px] truncate px-4 py-3 font-mono text-[12.5px] text-muted" title={c.image}>
                  {c.image}
                </td>
              )}
              <td className="px-4 py-3">
                <StatusDot tone={containerTone(c)} label={statusLabel(c)} />
              </td>
              <td className="px-4 py-3 text-muted">{c.status.replace(/\s*\(.*\)$/, "")}</td>
              {memory && (
                <td className="px-4 py-3 text-muted">
                  {(() => {
                    const m = memory.get(c.id);
                    return m == null ? "—" : formatBytes(m);
                  })()}
                </td>
              )}
              <td className="px-4 py-3 text-right">
                {isProtected(c, locked) ? (
                  <span
                    title="Protected: the panel won't stop or restart it"
                    className="inline-flex items-center gap-1.5 rounded-full bg-frame px-3 py-1.5 text-[13px] text-muted"
                  >
                    <Lock size={13} /> Protected
                  </span>
                ) : mayRestart ? (
                  <RestartButton id={c.id} name={c.service ?? c.name} />
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
