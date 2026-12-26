import os from "node:os";
import { notFound } from "next/navigation";
import { TerminalWorkspace } from "@/components/terminal/TerminalWorkspace";
import { PageHeader } from "@/components/ui";
import { listContainers } from "@/lib/docker";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { hasRecentStepUp, listTerminals } from "@/lib/terminal";
import { terminalServers } from "@/lib/terminalservers";

export default async function TerminalPage() {
  const session = await requireSession();
  if (!can(session.user.role, "terminal:open")) notFound();
  const [containers, servers] = await Promise.all([listContainers().catch(() => null), terminalServers()]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Terminal"
        subtitle="A shell on this server, your other servers, or inside any running container, right in your browser."
      />
      <TerminalWorkspace
        hostLabel={`${os.userInfo().username}@${os.hostname()}`}
        containers={
          containers
            ?.filter((c) => c.state === "running")
            .map((c) => ({ id: c.id, name: c.name, project: c.project, image: c.image })) ?? null
        }
        servers={servers}
        initial={listTerminals(session.user.id).filter((t) => t.running)}
        confirmed={hasRecentStepUp(session.id)}
        totp={session.user.totpEnabled}
      />
    </div>
  );
}
