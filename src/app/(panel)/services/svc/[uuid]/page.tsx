import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import {
  AddressRow,
  AppLogo,
  CatalogueAppActions,
  CatalogueEnv,
  ComponentLogs,
  DeleteCatalogueApp,
} from "@/components/engine/CatalogueForms";
import { TasksCard } from "@/components/engine/TaskForms";
import { Badge, Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { catalogueEntry } from "@/lib/catalogue";
import { serverAddresses } from "@/lib/domains";
import { elsewhereName, requireEngine } from "@/lib/engine";
import { ADDRESS_VAR, type EngineService, EngineError, fromEngineDomains, statusWord } from "@/lib/enginecore";
import { formatAgo } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

const BADGES = {
  running: { tone: "good", label: "Running" },
  unhealthy: { tone: "warn", label: "Running · unhealthy" },
  starting: { tone: "warn", label: "Starting" },
  stopped: { tone: "neutral", label: "Stopped" },
  unknown: { tone: "warn", label: "Starting" },
} as const;

/** A freshly installed app reads "exited" until its first start finishes downloading. */
function appWord(s: EngineService) {
  const word = statusWord(s.status);
  const fresh = s.created_at ? Date.now() - Date.parse(s.created_at) < 10 * 60_000 : false;
  return word === "stopped" && fresh ? "starting" : word;
}

const label = (c: { name: string; human_name?: string | null }) => c.human_name || c.name;

export default async function CatalogueAppPage({ params, searchParams }: PageProps<"/services/svc/[uuid]">) {
  const session = await requireSession();
  const { uuid } = await params;
  const { warning } = await searchParams;
  const e = requireEngine();
  let service: EngineService;
  try {
    service = await e.service(uuid);
  } catch (error) {
    if (error instanceof EngineError && error.status === 404) notFound();
    return <ErrorNote message={error instanceof Error ? error.message : "Couldn't reach the deployment engine"} />;
  }
  const role = session.user.role;
  const canDeploy = can(role, "services:deploy");
  const [entry, envs, server, elsewhere] = await Promise.all([
    service.service_type ? catalogueEntry(service.service_type).catch(() => null) : null,
    canDeploy ? e.serviceEnvs(uuid).catch(() => []) : Promise.resolve([]),
    serverAddresses(),
    elsewhereName(service),
  ]);
  const word = appWord(service);
  // While it starts, offer stop and restart rather than a second start.
  const running = word !== "stopped";
  const components = [...(service.applications ?? []), ...(service.databases ?? [])];
  const web = (service.applications ?? []).filter((c) => (c.fqdn ?? "").trim() !== "");
  const keys = [...new Set(envs.map((v) => v.key).filter((k) => !ADDRESS_VAR.test(k)))].sort();

  return (
    <div>
      {(word === "starting" || word === "unknown") && <AutoRefresh everyMs={4000} />}
      <PageHeader
        title={service.name}
        subtitle={`${entry?.name ?? service.service_type ?? "App"}${elsewhere ? ` · on ${elsewhere}` : ""}${service.created_at ? ` · installed ${formatAgo(Date.parse(service.created_at))}` : ""}`}
        action={can(role, "services:operate") ? <CatalogueAppActions uuid={uuid} running={running} /> : undefined}
      />
      {typeof warning === "string" && (
        <div className="mb-5">
          <ErrorNote message={`It was installed, but setup didn't finish: ${warning}`} />
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle title="Status" action={<Badge tone={BADGES[word].tone}>{BADGES[word].label}</Badge>} />
          <div className="flex items-start gap-4">
            <AppLogo logo={entry?.logo ?? null} name={entry?.name ?? service.name} size={56} />
            <div className="min-w-0 flex-1 space-y-2">
              {entry?.slogan && <p className="text-[13.5px] text-muted">{entry.slogan}</p>}
              <ul className="space-y-1 text-[13px]">
                {components.map((c) => {
                  const w = statusWord(c.status);
                  return (
                    <li key={c.uuid} className="flex items-center justify-between gap-3">
                      <span className="truncate">
                        {label(c)} <span className="font-mono text-[12px] text-muted">{c.image}</span>
                      </span>
                      <span className="text-muted">{BADGES[w === "stopped" && word === "starting" ? "starting" : w].label}</span>
                    </li>
                  );
                })}
              </ul>
              {entry?.docs && (
                <a href={entry.docs} target="_blank" rel="noreferrer noopener" className="inline-block text-[13px] hover:underline">
                  Documentation
                </a>
              )}
            </div>
          </div>
        </Card>
        <Card>
          <CardTitle title="Addresses" subtitle="Served over HTTPS; the certificate is issued on the first visit." />
          {web.length === 0 ? (
            <p className="text-[13.5px] text-muted">This app has no web address.</p>
          ) : (
            <div className="divide-y divide-line">
              {web.map((c) => (
                <AddressRow
                  key={c.uuid}
                  uuid={uuid}
                  component={c.uuid}
                  label={label(c)}
                  host={fromEngineDomains(c.fqdn)[0] ?? null}
                  canEdit={canDeploy}
                  serverIp={elsewhere ? null : (server.ipv4[0] ?? null)}
                />
              ))}
            </div>
          )}
        </Card>
        {canDeploy && (
          <Card className="xl:col-span-2">
            <CardTitle
              title="Settings and logins"
              subtitle="Generated passwords, admin logins and other variables. Values stay hidden until you confirm it's you."
            />
            <CatalogueEnv uuid={uuid} keys={keys} canEdit={canDeploy} totp={session.user.totpEnabled} />
          </Card>
        )}
        {can(role, "services:operate") && (
          <Card className="xl:col-span-2">
            <CardTitle title="Logs" subtitle="The latest output from each part of the app." />
            <ComponentLogs uuid={uuid} components={components.map((c) => ({ uuid: c.uuid, label: label(c) }))} />
          </Card>
        )}
        {can(role, "services:operate") && (
          <Card className="xl:col-span-2">
            <CardTitle title="Scheduled tasks" subtitle="Commands that run inside one part of the app on a timer. Times are UTC." />
            <TasksCard kind="svc" uuid={uuid} containers={components.map((c) => c.name)} canEdit={canDeploy} />
          </Card>
        )}
        {canDeploy && (
          <Card className="xl:col-span-2">
            <CardTitle title="Danger zone" subtitle="Removes the app's containers, and its data unless you keep it." />
            <DeleteCatalogueApp uuid={uuid} name={service.name} totp={session.user.totpEnabled} />
          </Card>
        )}
      </div>
    </div>
  );
}
