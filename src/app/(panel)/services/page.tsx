import { smtpSettings } from "@/lib/mail";
import { GitBranch, Package } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CreateServiceForm } from "@/components/services/ServiceForms";
import { serviceBadge } from "@/components/services/status";
import { Badge, Card, PageHeader } from "@/components/ui";
import { activeDeployment, appState, appUrl, currentDeployment, listApps } from "@/lib/apps";
import { listDatabases } from "@/lib/databases";
import { ENGINE_SPECS } from "@/lib/engines";
import { FRAMEWORKS } from "@/lib/frameworks";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

export default async function ServicesPage() {
  const session = await requireSession();
  const apps = await Promise.all(
    listApps().map(async (app) => {
      const live = currentDeployment(app);
      return { app, live, active: activeDeployment(app), state: await appState(app) };
    }),
  );
  const frameworkNames = Object.values(FRAMEWORKS).filter((f) => f !== "Dockerfile");

  return (
    <div>
      {apps.some((a) => a.active) && <AutoRefresh everyMs={3000} />}
      <PageHeader title="Services" subtitle="Deploy any app from a Git repository or a Docker image, in one click." />
      {can(session.user.role, "services:deploy") && (
        <div className="mb-5">
          <CreateServiceForm
            frameworks={frameworkNames}
            databases={listDatabases().map((d) => ({ name: d.name, engine: d.engine, label: `${d.name} (${ENGINE_SPECS[d.engine].label})` }))}
            mailReady={smtpSettings() !== null}
          />
        </div>
      )}
      {apps.length === 0 ? (
        <Card>
          <p className="text-[14px] text-muted">
            No services yet. Paste a repository link and Bastion works out how to build and run it: Next.js, Laravel, Rust,
            Go, Python, Solidity, plain HTML and more.
          </p>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {apps.map(({ app, live, active, state }) => {
            const badge = serviceBadge(state, !!live, !!active);
            const url = appUrl(app, live);
            return (
              <Link key={app.id} href={`/services/${app.name}`} className="block">
                <Card className="flex h-full flex-col gap-3 transition hover:ring-2 hover:ring-line">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="truncate text-[19px] font-medium tracking-tight">{app.name}</h2>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>
                  <p className="flex items-center gap-1.5 truncate text-[13px] text-muted">
                    {app.source === "git" ? <GitBranch size={14} /> : <Package size={14} />}
                    {app.source === "git" ? app.repoUrl?.replace(/^https:\/\//, "") : app.image}
                  </p>
                  <div className="mt-auto flex items-center justify-between text-[12.5px] text-muted">
                    <span>
                      {app.framework ? (FRAMEWORKS[app.framework as keyof typeof FRAMEWORKS] ?? app.framework) : "Detecting…"}
                    </span>
                    {url && <span className="truncate font-mono">{url.replace(/^https?:\/\//, "")}</span>}
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
