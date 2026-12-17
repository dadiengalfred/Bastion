import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import { QueryConsole, StudioButton } from "@/components/databases/DatabaseForms";
import {
  BackupsPanel,
  DbTypeMark,
  DeleteEngineDatabase,
  EngineConnection,
  EngineDbActions,
  EngineDbSettings,
  LogsBox,
} from "@/components/engine/EngineDatabaseForms";
import { Badge, Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { elsewhereName, engineDatabase, engineStudioTarget } from "@/lib/engine";
import { DB_TYPES, databaseWord, EngineError, maskConnectionUrl } from "@/lib/enginecore";
import { ENGINE_SPECS } from "@/lib/engines";
import { formatAgo } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { STUDIOS, studioStatus } from "@/lib/studios";

const BADGES = {
  running: { tone: "good", label: "Running" },
  unhealthy: { tone: "warn", label: "Running · unhealthy" },
  starting: { tone: "warn", label: "Starting" },
  stopped: { tone: "neutral", label: "Stopped" },
  unknown: { tone: "warn", label: "Starting" },
} as const;

const memoryOf = (limit: string | null | undefined) => {
  const m = /^(\d+)\s*m$/i.exec(limit ?? "");
  return m ? Number(m[1]) : 0;
};

export default async function EngineDatabasePage({ params }: PageProps<"/databases/db/[uuid]">) {
  const session = await requireSession();
  const { uuid } = await params;
  let found: Awaited<ReturnType<typeof engineDatabase>>;
  try {
    found = await engineDatabase(uuid);
  } catch (error) {
    if (error instanceof EngineError && error.status === 404) notFound();
    return <ErrorNote message={error instanceof Error ? error.message : "Couldn't reach the deployment engine"} />;
  }
  const { db, type, conn, here } = found;
  const elsewhere = here ? null : await elsewhereName(db);
  const spec = type ? DB_TYPES[type] : null;
  const word = databaseWord(db);
  const running = word === "running" || word === "unhealthy";
  const role = session.user.role;
  const manage = can(role, "databases:manage");
  const consoleKind = spec?.console ?? null;
  const studioKind = spec?.studio ?? null;
  const target = studioKind ? await engineStudioTarget(uuid).catch(() => null) : null;
  const studio = target ? await studioStatus(target).catch(() => ({ running: false, url: null })) : null;
  const version = db.image?.split(":")[1] ?? "";

  return (
    <div>
      {(word === "starting" || word === "unknown") && <AutoRefresh everyMs={3000} />}
      <PageHeader
        title={db.name}
        subtitle={`${spec?.label ?? "Database"} ${version}${elsewhere ? ` · on ${elsewhere}` : ""}${db.created_at ? ` · created ${formatAgo(Date.parse(db.created_at))}` : ""}`}
        action={can(role, "services:operate") ? <EngineDbActions uuid={uuid} running={running} /> : undefined}
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle title="Status" action={<Badge tone={BADGES[word].tone}>{BADGES[word].label}</Badge>} />
          <div className="flex items-center gap-4">
            <DbTypeMark type={type} size={56} />
            <dl className="grid flex-1 grid-cols-2 gap-3 text-[13.5px]">
              {conn?.dbName && (
                <div>
                  <dt className="text-muted">Database</dt>
                  <dd className="font-mono">{conn.dbName}</dd>
                </div>
              )}
              {conn?.username && (
                <div>
                  <dt className="text-muted">User</dt>
                  <dd className="font-mono">{conn.username}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted">Private address</dt>
                <dd className="truncate font-mono text-[12.5px]">{conn ? `${conn.host}:${conn.port}` : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted">Public access</dt>
                <dd>{db.is_public && db.public_port ? `On, port ${db.public_port}` : "Off"}</dd>
              </div>
            </dl>
          </div>
        </Card>
        <Card>
          <CardTitle title="Connect" subtitle="Passwords stay hidden until you confirm it's you." />
          <EngineConnection
            uuid={uuid}
            internalMasked={conn ? maskConnectionUrl(conn.url) : null}
            externalMasked={db.external_db_url ? maskConnectionUrl(db.external_db_url) : null}
            canReveal={manage}
            totp={session.user.totpEnabled}
          />
        </Card>
        {here && studioKind && can(role, "studio:open") && (
          <Card className="xl:col-span-2">
            <CardTitle
              title="Studio"
              subtitle={`Browse tables, edit rows and run queries in ${STUDIOS[studioKind].label}. It signs in to the database by itself, and only signed-in admins can reach it.`}
            />
            <StudioButton
              name={db.name}
              base={`/api/engine/databases/${uuid}`}
              label={STUDIOS[studioKind].label}
              running={!!studio?.running}
              disabled={!running}
            />
          </Card>
        )}
        {here && consoleKind && can(role, "databases:query") && (
          <Card className="xl:col-span-2">
            <CardTitle title="Console" subtitle="Runs one command at a time with the database's own client. Every run is in the audit log." />
            <QueryConsole
              name={db.name}
              base={`/api/engine/databases/${uuid}`}
              language={ENGINE_SPECS[consoleKind].console.language}
              example={ENGINE_SPECS[consoleKind].console.example}
            />
          </Card>
        )}
        {manage && spec?.backups && (
          <Card className="xl:col-span-2">
            <CardTitle title="Backups" subtitle="Scheduled dumps you can download or restore with one click." />
            <BackupsPanel uuid={uuid} name={db.name} totp={session.user.totpEnabled} local={here} />
          </Card>
        )}
        {can(role, "services:operate") && (
          <Card className="xl:col-span-2">
            <CardTitle title="Logs" subtitle="The latest output from the database." />
            <LogsBox url={`/api/engine/databases/${uuid}/logs`} />
          </Card>
        )}
        {manage && (
          <Card className="xl:col-span-2">
            <CardTitle title="Settings" />
            <EngineDbSettings
              uuid={uuid}
              isPublic={!!db.is_public}
              publicPort={db.public_port ?? null}
              memoryMb={memoryOf(db.limits_memory)}
              suggestedPort={spec ? 25000 + (spec.port % 1000) : 25432}
            />
          </Card>
        )}
        {manage && (
          <Card className="xl:col-span-2">
            <CardTitle title="Danger zone" subtitle="Removes the database's container, and its data unless you keep it." />
            <DeleteEngineDatabase uuid={uuid} name={db.name} totp={session.user.totpEnabled} />
          </Card>
        )}
      </div>
    </div>
  );
}
