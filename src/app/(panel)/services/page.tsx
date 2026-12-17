import { smtpSettings } from "@/lib/mail";
import { GitBranch, Package } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CreateEngineService } from "@/components/engine/CreateEngineService";
import { CreateServiceForm } from "@/components/services/ServiceForms";
import { engineServiceBadge, serviceBadge } from "@/components/services/status";
import { Badge, Card, ErrorNote, PageHeader } from "@/components/ui";
import { activeDeployment, appState, appUrl, currentDeployment, listApps } from "@/lib/apps";
import { listDatabases } from "@/lib/databases";
import { engine } from "@/lib/engine";
import { type Application, fromEngineDomains, statusWord } from "@/lib/enginecore";
import { ENGINE_SPECS } from "@/lib/engines";
import { env } from "@/lib/env";
import { FRAMEWORKS } from "@/lib/frameworks";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

const BUILD_LABELS: Record<string, string> = {
  nixpacks: "Auto-detected",
  railpack: "Auto-detected",
  dockerfile: "Dockerfile",
  static: "Static site",
  dockercompose: "Docker Compose",
  dockerimage: "Docker image",
};

async function engineApps(): Promise<{ apps: Application[]; error: string | null }> {
  const e = engine();
  if (!e) return { apps: [], error: null };
  try {
    return { apps: (await e.applications()).sort((a, b) => a.name.localeCompare(b.name)), error: null };
  } catch (error) {
    return { apps: [], error: error instanceof Error ? error.message : "Couldn't reach the deployment engine" };
  }
}

export default async function ServicesPage() {
  const session = await requireSession();
  const connected = engine() !== null;
  const [{ apps: modern, error }, legacy] = await Promise.all([
    engineApps(),
    Promise.all(
      listApps().map(async (app) => {
        const live = currentDeployment(app);
        return { app, live, active: activeDeployment(app), state: await appState(app) };
      }),
    ),
  ]);
  const frameworkNames = Object.values(FRAMEWORKS).filter((f) => f !== "Dockerfile");
  const canDeploy = can(session.user.role, "services:deploy");
  const busy = legacy.some((a) => a.active) || modern.some((a) => statusWord(a.status) === "starting");

  return (
    <div>
      {busy && <AutoRefresh everyMs={4000} />}
      <PageHeader title="Services" subtitle="Deploy any app from a Git repository or a Docker image, in one click." />
      {canDeploy && (
        <div className="mb-5">
          {connected ? (
            <CreateEngineService mailReady={smtpSettings() !== null} appsDomain={env().BASTION_APPS_DOMAIN} />
          ) : (
            <CreateServiceForm
              frameworks={frameworkNames}
              databases={listDatabases().map((d) => ({ name: d.name, engine: d.engine, label: `${d.name} (${ENGINE_SPECS[d.engine].label})` }))}
              mailReady={smtpSettings() !== null}
            />
          )}
        </div>
      )}
      {error && (
        <div className="mb-5">
          <ErrorNote message={error} />
        </div>
      )}
      {modern.length === 0 && legacy.length === 0 ? (
        <Card>
          <p className="text-[14px] text-muted">
            No services yet. Paste a repository link and Bastion works out how to build and run it: Next.js, Laravel, Rust,
            Go, Python, plain HTML and more.
          </p>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {modern.map((app) => {
            const word = statusWord(app.status);
            const badge = engineServiceBadge(word, false, word !== "unknown");
            const host = fromEngineDomains(app.fqdn)[0];
            const isGit = app.build_pack !== "dockerimage";
            return (
              <Link key={app.uuid} href={`/services/app/${app.uuid}`} className="block">
                <Card className="flex h-full flex-col gap-3 transition hover:ring-2 hover:ring-line">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="truncate text-[19px] font-medium tracking-tight">{app.name}</h2>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>
                  <p className="flex items-center gap-1.5 truncate text-[13px] text-muted">
                    {isGit ? <GitBranch size={14} /> : <Package size={14} />}
                    {isGit ? app.git_repository?.replace(/^https:\/\//, "") : app.docker_registry_image_name}
                  </p>
                  <div className="mt-auto flex items-center justify-between gap-3 text-[12.5px] text-muted">
                    <span>{BUILD_LABELS[app.build_pack ?? ""] ?? app.build_pack}</span>
                    {host && <span className="truncate font-mono">{host}</span>}
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {legacy.length > 0 && (
        <>
          <h2 className="mt-8 mb-1 text-[17px] font-medium tracking-tight">Deployed with the earlier deployer</h2>
          <p className="mb-4 text-[13px] text-muted">These keep running as they are. New services use the deployment engine above.</p>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {legacy.map(({ app, live, active, state }) => {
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
                      <span>{app.framework ? (FRAMEWORKS[app.framework as keyof typeof FRAMEWORKS] ?? app.framework) : "Detecting…"}</span>
                      {url && <span className="truncate font-mono">{url.replace(/^https?:\/\//, "")}</span>}
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
