import { Server } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AddServer } from "@/components/engine/ServerForms";
import { serverBadge } from "@/components/engine/serverstatus";
import { Badge, Card, ErrorNote, PageHeader } from "@/components/ui";
import { engine, engineContext } from "@/lib/engine";
import type { EngineServer } from "@/lib/enginecore";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

export default async function ServersPage() {
  const session = await requireSession();
  const e = engine();
  if (!e || !can(session.user.role, "servers:manage")) redirect("/");
  let servers: EngineServer[] = [];
  let local = "";
  let error: string | null = null;
  try {
    const [ctx, list] = await Promise.all([engineContext(), e.servers()]);
    local = ctx.serverUuid;
    servers = list.sort((a, b) => (a.uuid === local ? -1 : b.uuid === local ? 1 : a.name.localeCompare(b.name)));
  } catch (err) {
    error = err instanceof Error ? err.message : "Couldn't reach the deployment engine";
  }
  const counts = await Promise.all(servers.map((s) => e.serverResources(s.uuid).then((r) => r.length).catch(() => null)));

  return (
    <div>
      <PageHeader title="Servers" subtitle="Machines your services and databases run on. Add more to spread the load or keep things apart." />
      <div className="mb-5">
        <AddServer />
      </div>
      {error && <ErrorNote message={error} />}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {servers.map((s, i) => {
          const badge = serverBadge(s);
          const isLocal = s.uuid === local;
          return (
            <Link key={s.uuid} href={`/servers/${s.uuid}`} className="block">
              <Card className="flex h-full flex-col gap-3 transition hover:ring-2 hover:ring-line">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-frame">
                      <Server size={17} />
                    </span>
                    <h2 className="truncate text-[19px] font-medium tracking-tight">{isLocal ? "This server" : s.name}</h2>
                  </div>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </div>
                <p className="truncate text-[13px] text-muted">{isLocal ? "Runs the panel and everything set up here" : s.description || "Added server"}</p>
                <div className="mt-auto flex items-center justify-between gap-3 text-[12.5px] text-muted">
                  <span>{counts[i] === null ? "" : counts[i] === 0 ? "Nothing deployed yet" : `${counts[i]} deployed`}</span>
                  {!isLocal && <span className="truncate font-mono">{s.ip}</span>}
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
