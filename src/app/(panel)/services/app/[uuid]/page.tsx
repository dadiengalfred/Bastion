import { ArrowUpRight, GitBranch, Package } from "lucide-react";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import {
  DeleteEngineService,
  DeployLog,
  DeploymentLink,
  type DnsHint,
  DomainsEditor,
  EngineActions,
  EngineSettings,
  EnvCard,
  RuntimeLogs,
} from "@/components/engine/EngineServiceForms";
import { ConnectDatabase } from "@/components/engine/EngineDatabaseForms";
import { TasksCard } from "@/components/engine/TaskForms";
import { engineDeployBadge, engineServiceBadge } from "@/components/services/status";
import { Badge, Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { recommendedRecords } from "@/lib/domaincore";
import { serverAddresses } from "@/lib/domains";
import { defaultHost, engine, elsewhereName } from "@/lib/engine";
import { ACTIVE_DEPLOY, DB_TYPES, dbTypeOf, EngineError, fromEngineDomains, statusWord, serverOf } from "@/lib/enginecore";
import { env } from "@/lib/env";
import { formatAgo } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

const BUILD_LABELS: Record<string, string> = {
  nixpacks: "Auto-detected (Nixpacks)",
  railpack: "Auto-detected (Railpack)",
  dockerfile: "Dockerfile",
  static: "Static site",
  dockercompose: "Docker Compose",
  dockerimage: "Docker image",
};

const when = (iso: string | null | undefined) => (iso ? formatAgo(Date.parse(iso)) : "");

export default async function EngineServicePage({ params, searchParams }: PageProps<"/services/app/[uuid]">) {
  const session = await requireSession();
  const { uuid } = await params;
  const { deployment: picked } = await searchParams;
  const e = engine();
  if (!e) notFound();

  let app: Awaited<ReturnType<typeof e.application>>;
  try {
    app = await e.application(uuid);
  } catch (error) {
    if (error instanceof EngineError && error.status === 404) notFound();
    return <ErrorNote message={error instanceof Error ? error.message : "Couldn't reach the deployment engine"} />;
  }
  const role = session.user.role;
  const canDeploy = can(role, "services:deploy");
  const canOperate = can(role, "services:operate");
  const [deployments, envs, server, databases, elsewhere] = await Promise.all([
    e.appDeployments(uuid, 20).catch(() => []),
    canDeploy ? e.envs(uuid).catch(() => []) : Promise.resolve([]),
    serverAddresses(),
    canDeploy ? e.databases().catch(() => []) : Promise.resolve([]),
    elsewhereName(app),
  ]);

  const active = deployments.find((d) => ACTIVE_DEPLOY.has(d.status)) ?? null;
  const shown = deployments.find((d) => d.deployment_uuid === picked) ?? active ?? deployments[0] ?? null;
  const word = statusWord(app.status);
  const everDeployed = deployments.some((d) => d.status === "finished");
  const badge = engineServiceBadge(word, !!active, everDeployed);
  const hosts = fromEngineDomains(app.fqdn);
  const builtIn = elsewhere ? null : defaultHost(app.name);
  const appsDomain = env().BASTION_APPS_DOMAIN;
  const hints: Record<string, DnsHint[]> = {};
  for (const h of elsewhere ? [] : hosts) {
    if (appsDomain && (h === appsDomain || h.endsWith(`.${appsDomain}`))) continue;
    hints[h] = recommendedRecords(h, server);
  }
  const isGit = app.build_pack !== "dockerimage";
  const source = isGit
    ? `${app.git_repository?.replace(/^https:\/\//, "")}${app.git_branch ? ` @ ${app.git_branch}` : ""}`
    : `${app.docker_registry_image_name ?? ""}:${app.docker_registry_image_tag ?? "latest"}`;
  const keys = [...new Set(envs.map((v) => v.key))].sort();

  return (
    <div>
      {(active || word === "starting") && !shown && <AutoRefresh everyMs={4000} />}
      <PageHeader
        title={app.name}
        subtitle={`${BUILD_LABELS[app.build_pack ?? ""] ?? app.build_pack ?? "Service"}${elsewhere ? ` · on ${elsewhere}` : ""}${app.created_at ? ` · created ${when(app.created_at)}` : ""}`}
        action={
          <EngineActions
            uuid={uuid}
            running={word === "running" || word === "unhealthy"}
            canDeploy={canDeploy}
            canOperate={canOperate}
            activeDeployment={active?.deployment_uuid ?? null}
          />
        }
      />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <CardTitle title="Status" action={<Badge tone={badge.tone}>{badge.label}</Badge>} />
          <dl className="space-y-3 text-[13.5px]">
            <div>
              <dt className="text-muted">Address</dt>
              <dd className="space-y-0.5">
                {hosts.length === 0
                  ? "No address yet"
                  : hosts.map((h) => (
                      <a key={h} href={`https://${h}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-mono underline">
                        <span className="truncate">{h}</span> <ArrowUpRight size={13} />
                      </a>
                    ))}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Source</dt>
              <dd className="flex items-center gap-1.5 truncate font-mono text-[12.5px]">
                {isGit ? <GitBranch size={13} /> : <Package size={13} />}
                <span className="truncate">{source}</span>
              </dd>
            </div>
            {app.ports_exposes && (
              <div>
                <dt className="text-muted">Port</dt>
                <dd>{app.ports_exposes}</dd>
              </div>
            )}
          </dl>
        </Card>
        <Card className="xl:col-span-2">
          <CardTitle
            title={shown ? "Deployment" : "Deployments"}
            subtitle={
              shown
                ? `${engineDeployBadge(shown.status).label} · started ${when(shown.created_at)}${shown.commit && shown.commit !== "HEAD" ? ` · ${shown.commit.slice(0, 7)}` : ""}`
                : undefined
            }
          />
          {shown ? (
            <DeployLog key={shown.deployment_uuid} deployment={shown.deployment_uuid} initialStatus={shown.status} />
          ) : (
            <p className="text-[14px] text-muted">No deployments yet. Press Deploy to build it.</p>
          )}
        </Card>
        <Card className="xl:col-span-3">
          <CardTitle title="History" subtitle="The last 20 deploys. Click one to see its log." />
          {deployments.length === 0 ? (
            <p className="text-[13.5px] text-muted">Nothing yet.</p>
          ) : (
            <div className="divide-y divide-line">
              {deployments.map((d) => {
                const b = engineDeployBadge(d.status);
                return (
                  <DeploymentLink key={d.deployment_uuid} uuid={uuid} deployment={d.deployment_uuid}>
                    <div
                      className={`flex flex-wrap items-center gap-3 rounded-lg px-2 py-2.5 text-[13.5px] hover:bg-frame ${
                        d.deployment_uuid === shown?.deployment_uuid ? "bg-frame" : ""
                      }`}
                    >
                      <Badge tone={b.tone}>{b.label}</Badge>
                      <span className="font-mono text-[12.5px] text-muted">{d.commit && d.commit !== "HEAD" ? d.commit.slice(0, 7) : ""}</span>
                      <span className="min-w-0 flex-1 truncate text-muted">
                        {d.commit_message ?? ""}
                        {d.force_rebuild ? " (clean rebuild)" : ""}
                        {d.rollback ? " (rollback)" : ""}
                      </span>
                      <span className="text-muted">{when(d.created_at)}</span>
                    </div>
                  </DeploymentLink>
                );
              })}
            </div>
          )}
        </Card>
        {canOperate && (
          <Card className="xl:col-span-3">
            <CardTitle title="Runtime logs" subtitle="The latest output from the running service." />
            <RuntimeLogs uuid={uuid} />
          </Card>
        )}
        {canOperate && (
          <Card className="xl:col-span-3">
            <CardTitle title="Scheduled tasks" subtitle="Commands that run inside the service on a timer. Times are UTC." />
            <TasksCard kind="app" uuid={uuid} containers={null} canEdit={canDeploy} />
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Environment variables" subtitle="Values stay on the server and are never shown again. Changes apply on the next deploy." />
            <EnvCard uuid={uuid} keys={keys} canEdit={canDeploy} />
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Connect a database" subtitle="Adds the connection variables for you. The password goes straight to the service." />
            <ConnectDatabase
              uuid={uuid}
              suggestLaravel={keys.includes("APP_KEY") || keys.includes("DB_CONNECTION")}
              databases={databases.filter((d) => serverOf(d) === serverOf(app)).map((d) => {
                const t = dbTypeOf(d);
                return { uuid: d.uuid, label: `${d.name} (${t ? DB_TYPES[t].label : "database"})` };
              })}
            />
          </Card>
        )}
        <Card className="xl:col-span-3">
          <CardTitle
            title="Domains"
            subtitle={`Your own domains get HTTPS automatically once their DNS points to ${elsewhere ?? "this server"}.`}
          />
          <DomainsEditor uuid={uuid} hosts={hosts} builtIn={builtIn} hints={hints} canEdit={canDeploy} />
        </Card>
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Settings" subtitle="Saved now, used from the next deploy." />
            <EngineSettings
              uuid={uuid}
              isGit={isGit}
              values={{
                branch: app.git_branch ?? "",
                buildPack: app.build_pack ?? "nixpacks",
                port: app.ports_exposes ?? "",
                baseDirectory: app.base_directory ?? "/",
                publishDirectory: app.publish_directory ?? "",
                installCommand: app.install_command ?? "",
                buildCommand: app.build_command ?? "",
                startCommand: app.start_command ?? "",
                healthCheckPath: app.health_check_enabled ? (app.health_check_path ?? "") : "",
              }}
            />
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Danger zone" subtitle="Removes the service's containers, volumes and settings." />
            <DeleteEngineService uuid={uuid} name={app.name} totp={session.user.totpEnabled} />
          </Card>
        )}
      </div>
    </div>
  );
}
