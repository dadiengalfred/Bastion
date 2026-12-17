import { smtpSettings } from "@/lib/mail";
import { mailKeys, wantsMail } from "@/lib/mailcore";
import { ArrowUpRight } from "lucide-react";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DomainsCard, type DomainView } from "@/components/services/DomainsCard";
import { recommendedRecords } from "@/lib/domaincore";
import { serverAddresses } from "@/lib/domains";
import { listDomains } from "@/lib/domainstore";
import { env } from "@/lib/env";
import { defaultDomain } from "@/lib/routes";
import {
  DeleteService,
  DeploymentLog,
  RollbackButton,
  ServiceActions,
  ServiceSettings,
} from "@/components/services/ServiceForms";
import { EnvEditor, RedeployBanner } from "@/components/services/EnvForms";
import { deploymentBadge, serviceBadge } from "@/components/services/status";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import {
  activeDeployment,
  appLogs,
  appState,
  appUrl,
  currentDeployment,
  deploymentLog,
  envKeys,
  envNeedsRedeploy,
  findApp,
  listDeployments,
} from "@/lib/apps";
import { listDatabases } from "@/lib/databases";
import { ENGINE_SPECS } from "@/lib/engines";
import { missingKeys } from "@/lib/envtemplate";
import { FRAMEWORKS } from "@/lib/frameworks";
import { formatAgo } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

export default async function ServicePage({ params, searchParams }: PageProps<"/services/[name]">) {
  const session = await requireSession();
  const app = findApp((await params).name);
  if (!app) notFound();
  const { deployment: picked } = await searchParams;
  const role = session.user.role;
  const live = currentDeployment(app);
  const active = activeDeployment(app);
  const deployments = listDeployments(app);
  const [state, runtimeLogs] = await Promise.all([appState(app), appLogs(app, 100).catch(() => "")]);
  const badge = serviceBadge(state, !!live, !!active);
  const url = appUrl(app, live);
  const shown =
    deployments.find((d) => String(d.number) === picked) ?? active ?? deployments[0] ?? null;
  const canDeploy = can(role, "services:deploy");
  const server = await serverAddresses();
  const routingOn = !!env().BASTION_PROXY_DIR;
  const domainViews: DomainView[] = listDomains(app.id).map((d) => ({
    hostname: d.hostname,
    redirectTo: d.redirectTo,
    status: d.status,
    message: d.message,
    https: d.https,
    verified: d.verifiedAt !== null,
    checked: d.checkedAt ? formatAgo(d.checkedAt) : null,
    records: recommendedRecords(d.hostname, server),
  }));
  const canOperate = can(role, "services:operate");
  const keys = envKeys(app);
  const examples = new Map(app.envTemplate?.entries ?? []);
  const templateKeys = app.envTemplate?.entries.map(([k]) => k) ?? [];
  const missing = missingKeys(app.envTemplate?.entries ?? null, keys, app.framework).map((key) => ({
    key,
    example: examples.get(key) ?? "",
  }));
  const framework = app.framework ? (FRAMEWORKS[app.framework as keyof typeof FRAMEWORKS] ?? app.framework) : null;

  return (
    <div>
      {state?.running === false && active && <AutoRefresh everyMs={4000} />}
      <PageHeader
        title={app.name}
        subtitle={`${framework ?? "Not built yet"} · created ${formatAgo(app.createdAt)} by ${app.createdBy}`}
        action={
          <ServiceActions
            name={app.name}
            running={!!state?.running}
            hasLive={!!live}
            canDeploy={canDeploy}
            canOperate={canOperate}
            deploying={!!active}
          />
        }
      />
      {canDeploy && !active && envNeedsRedeploy(app) && <RedeployBanner name={app.name} />}
      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <CardTitle title="Status" action={<Badge tone={badge.tone}>{badge.label}</Badge>} />
          <dl className="space-y-3 text-[13.5px]">
            <div>
              <dt className="text-muted">Address</dt>
              <dd>
                {url ? (
                  url.startsWith("https://") ? (
                    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono underline">
                      {url.replace("https://", "")} <ArrowUpRight size={13} />
                    </a>
                  ) : (
                    <span className="font-mono">{url.replace("http://", "")}</span>
                  )
                ) : (
                  "Available once the first deploy is live"
                )}
                {url && !url.startsWith("https://") && (
                  <p className="text-[12px] text-muted">On this server only until a domain is routed.</p>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Source</dt>
              <dd className="truncate font-mono text-[12.5px]">
                {app.source === "git" ? `${app.repoUrl}${app.branch ? ` @ ${app.branch}` : ""}` : app.image}
              </dd>
            </div>
            {live?.commitSha && (
              <div>
                <dt className="text-muted">Live commit</dt>
                <dd className="font-mono text-[12.5px]">{live.commitSha.slice(0, 10)}</dd>
              </div>
            )}
            <div>
              <dt className="text-muted">Limits</dt>
              <dd>
                {app.memoryMb} MB memory · {app.cpus} CPU
              </dd>
            </div>
          </dl>
        </Card>
        <Card className="xl:col-span-2">
          <CardTitle
            title={shown ? `Deployment #${shown.number}` : "Deployments"}
            subtitle={shown ? `${deploymentBadge(shown.status).label} · started ${formatAgo(shown.createdAt)} by ${shown.createdBy}` : undefined}
          />
          {shown && canOperate ? (
            <DeploymentLog
              key={shown.id}
              name={app.name}
              id={shown.id}
              initial={{ status: shown.status, error: shown.error, log: deploymentLog(shown.id) }}
            />
          ) : (
            <p className="text-[14px] text-muted">No deployments yet.</p>
          )}
        </Card>
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle
              title="Environment variables"
              subtitle="Encrypted at rest and handed to the app through a private file, never the command line. Changes apply on the next deploy."
            />
            <EnvEditor
              name={app.name}
              keys={keys}
              totp={session.user.totpEnabled}
              framework={app.framework}
              missing={missing}
              canRedeploy={!active && deployments.length > 0}
              mail={{
                ready: smtpSettings() !== null,
                linked: app.mailLinked,
                suggested: wantsMail(app.framework, templateKeys),
                keys: mailKeys(app.framework, templateKeys),
              }}
              databases={listDatabases().map((d) => ({
                name: d.name,
                engine: d.engine,
                label: `${d.name} (${ENGINE_SPECS[d.engine].label})`,
              }))}
            />
          </Card>
        )}
        <Card className="xl:col-span-3">
          <CardTitle title="History" subtitle="The last 20 deploys. The newest three images are kept for instant rollback." />
          <div className="divide-y divide-line">
            {deployments.map((d) => {
              const b = deploymentBadge(d.status);
              return (
                <div key={d.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13.5px]">
                  <a href={`?deployment=${d.number}`} className="w-14 font-mono hover:underline">
                    #{d.number}
                  </a>
                  <Badge tone={b.tone}>{b.label}</Badge>
                  <span className="font-mono text-[12.5px] text-muted">{d.commitSha?.slice(0, 7) ?? ""}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{d.error ?? ""}</span>
                  <span className="text-muted">
                    {formatAgo(d.createdAt)} · {d.createdBy}
                  </span>
                  {canDeploy && d.status === "superseded" && d.imageTag && !active && (
                    <RollbackButton name={app.name} id={d.id} number={d.number} />
                  )}
                </div>
              );
            })}
          </div>
        </Card>
        {live && canOperate && (
          <Card className="xl:col-span-3">
            <CardTitle title="Runtime logs" subtitle="Last 100 lines from the live version." />
            <pre className="max-h-80 overflow-auto rounded-xl bg-[#141414] p-3.5 font-mono text-[12px] whitespace-pre-wrap text-white/85">
              {runtimeLogs || "No output yet."}
            </pre>
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Domains" subtitle="Your own domains, with HTTPS set up automatically once DNS points here." />
            <DomainsCard
              name={app.name}
              builtIn={defaultDomain(app.name)}
              primary={app.domain}
              domains={domainViews}
              serverIp={server.ipv4[0] ?? null}
              routing={routingOn}
              live={!!live?.hostPort}
            />
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Settings" subtitle="Saved now, used from the next deploy." />
            <ServiceSettings
              name={app.name}
              source={app.source}
              values={{
                branch: app.branch,
                rootDir: app.rootDir,
                image: app.image,
                port: app.port,
                installCommand: app.installCommand,
                buildCommand: app.buildCommand,
                startCommand: app.startCommand,
                memoryMb: app.memoryMb,
                cpus: app.cpus,
              }}
            />
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-3">
            <CardTitle title="Danger zone" subtitle="Removes every container and image of this service." />
            <DeleteService name={app.name} totp={session.user.totpEnabled} />
          </Card>
        )}
      </div>
    </div>
  );
}
