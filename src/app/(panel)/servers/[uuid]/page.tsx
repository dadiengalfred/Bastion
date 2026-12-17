import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CopyRow } from "@/components/databases/DatabaseForms";
import { RemoveServer, ResetHostKey, ServerMaintenance, ServerSettings, ServerSetup } from "@/components/engine/ServerForms";
import { resourceHref, serverBadge } from "@/components/engine/serverstatus";
import { Badge, Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { engine, engineContext } from "@/lib/engine";
import { EngineError, type EngineServer, serverKeyName, statusWord } from "@/lib/enginecore";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

const TYPE_LABEL = (type: string | undefined) =>
  type === "application" ? "Service" : type === "service" ? "Catalogue app" : type?.startsWith("standalone-") ? "Database" : (type ?? "");

export default async function ServerPage({ params }: PageProps<"/servers/[uuid]">) {
  const session = await requireSession();
  const e = engine();
  if (!e || !can(session.user.role, "servers:manage")) redirect("/");
  const { uuid } = await params;
  let server: EngineServer;
  try {
    server = await e.server(uuid);
  } catch (error) {
    if (error instanceof EngineError && error.status === 404) notFound();
    return <ErrorNote message={error instanceof Error ? error.message : "Couldn't reach the deployment engine"} />;
  }
  const { serverUuid } = await engineContext();
  const isLocal = uuid === serverUuid || !!server.is_coolify_host;
  const [resources, cleanup, key] = await Promise.all([
    e.serverResources(uuid).catch(() => []),
    isLocal ? Promise.resolve(null) : e.dockerCleanup(uuid).catch(() => null),
    isLocal ? Promise.resolve(null) : e.keys().then((keys) => keys.find((k) => k.name === serverKeyName(uuid)) ?? null).catch(() => null),
  ]);
  const badge = serverBadge(server);
  const usable = !!(server.is_usable ?? server.settings?.is_usable);
  const user = server.user ?? "root";
  const command = key?.publicKey
    ? `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${key.publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`
    : null;
  const totp = session.user.totpEnabled;

  return (
    <div>
      <PageHeader
        title={isLocal ? "This server" : server.name}
        subtitle={isLocal ? "The machine running the panel" : `${user}@${server.ip}${server.port && server.port !== 22 ? `:${server.port}` : ""}`}
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle title="Status" action={<Badge tone={badge.tone}>{badge.label}</Badge>} />
          {resources.length === 0 ? (
            <p className="text-[13.5px] text-muted">Nothing deployed here yet.</p>
          ) : (
            <ul className="divide-y divide-line text-[13.5px]">
              {resources.map((r) => {
                const href = resourceHref(r.type, r.uuid);
                const word = statusWord(r.status ?? undefined);
                return (
                  <li key={r.uuid} className="flex items-center justify-between gap-3 py-2">
                    {href ? (
                      <Link href={href} className="truncate hover:underline">
                        {r.name}
                      </Link>
                    ) : (
                      <span className="truncate">{r.name}</span>
                    )}
                    <span className="shrink-0 text-[12.5px] text-muted">
                      {TYPE_LABEL(r.type)} · {word === "running" ? "running" : word === "stopped" ? "stopped" : word}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {isLocal ? (
          <Card>
            <CardTitle title="Managed by Bastion" />
            <p className="text-[13.5px] text-muted">
              This machine runs the panel, its HTTPS front door and everything you set up here. Its connection and web
              proxy are configured by Bastion&apos;s installer, so they can&apos;t be changed from this page. Its
              containers are on the Containers page.
            </p>
          </Card>
        ) : (
          <Card>
            <CardTitle title={usable ? "Connection" : "Set up"} subtitle={usable ? undefined : "Two steps, a few minutes."} />
            <ServerSetup uuid={uuid} command={command} usable={usable} />
            {usable && command && (
              <details className="mt-4 text-[13px]">
                <summary className="cursor-pointer text-muted">Bastion&apos;s key for this machine</summary>
                <div className="mt-2">
                  <CopyRow label="Add-key command" value={command} />
                </div>
              </details>
            )}
            <div className="mt-4">
              <ResetHostKey uuid={uuid} totp={totp} />
            </div>
          </Card>
        )}
        {!isLocal && (
          <Card className="xl:col-span-2">
            <CardTitle title="Settings" />
            <ServerSettings
              uuid={uuid}
              name={server.name}
              description={server.description ?? ""}
              concurrentBuilds={server.settings?.concurrent_builds ?? 2}
            />
          </Card>
        )}
        {!isLocal && usable && cleanup && (
          <Card className="xl:col-span-2">
            <CardTitle title="Maintenance" subtitle="Keeps the disk from filling up with old images and build cache." />
            <ServerMaintenance
              uuid={uuid}
              frequency={cleanup.docker_cleanup_frequency ?? null}
              threshold={cleanup.docker_cleanup_threshold ?? 80}
              volumes={!!cleanup.delete_unused_volumes}
            />
          </Card>
        )}
        {!isLocal && (
          <Card className="xl:col-span-2">
            <CardTitle title="Danger zone" />
            <RemoveServer uuid={uuid} name={server.name} totp={totp} />
          </Card>
        )}
      </div>
    </div>
  );
}
