import { notFound } from "next/navigation";
import {
  ConnectionCard,
  DatabaseActions,
  DeleteDatabase,
  QueryConsole,
  StudioButton,
} from "@/components/databases/DatabaseForms";
import { EngineMark, stateBadge } from "@/components/databases/EngineMark";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Badge, Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { connectionInfo, creationStatus, databaseLogs, databaseState, findDatabase } from "@/lib/databases";
import { ENGINE_SPECS } from "@/lib/engines";
import { env } from "@/lib/env";
import { formatAgo } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { legacyStudioTarget, STUDIOS, studioStatus } from "@/lib/studios";

export default async function DatabasePage({ params }: PageProps<"/databases/[name]">) {
  const session = await requireSession();
  const { name } = await params;
  const d = findDatabase(name);
  if (!d) notFound();
  const spec = ENGINE_SPECS[d.engine];
  const [state, logs, studio] = await Promise.all([
    databaseState(d),
    databaseLogs(d, 80).catch(() => ""),
    studioStatus(legacyStudioTarget(d)).catch(() => ({ running: false, url: null })),
  ]);
  const ready = !!state?.running && state.health === "healthy";
  const job = creationStatus(d.name);
  const badge = stateBadge(state, job);
  const role = session.user.role;
  const host = new URL(env().PANEL_ORIGIN).hostname.replace(/^panel\./, "");
  const tunnel = `ssh -N -L ${d.hostPort}:127.0.0.1:${d.hostPort} you@${host}`;

  return (
    <div>
      {(job?.state === "creating" || state?.health === "starting") && <AutoRefresh everyMs={3000} />}
      <PageHeader
        title={d.name}
        subtitle={`${spec.label} ${d.version} · created ${formatAgo(d.createdAt)} by ${d.createdBy}`}
        action={
          can(role, "services:operate") && !job ? <DatabaseActions name={d.name} running={!!state?.running} /> : undefined
        }
      />
      {job?.state === "failed" && <ErrorNote message={`It didn't start: ${job.error ?? "unknown error"}`} />}
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle title="Status" action={<Badge tone={badge.tone}>{badge.label}</Badge>} />
          <div className="flex items-center gap-4">
            <EngineMark engine={d.engine} size={56} />
            <dl className="grid flex-1 grid-cols-2 gap-3 text-[13.5px]">
              <div>
                <dt className="text-muted">Database</dt>
                <dd className="font-mono">{d.dbName}</dd>
              </div>
              <div>
                <dt className="text-muted">User</dt>
                <dd className="font-mono">{d.username}</dd>
              </div>
              <div>
                <dt className="text-muted">Memory limit</dt>
                <dd>{d.memoryMb} MB</dd>
              </div>
              <div>
                <dt className="text-muted">Port</dt>
                <dd>127.0.0.1:{d.hostPort} only</dd>
              </div>
            </dl>
          </div>
        </Card>
        <Card>
          <CardTitle title="Connect" subtitle="The password stays hidden until you confirm it's you." />
          <ConnectionCard
            name={d.name}
            masked={connectionInfo(d, false)}
            canReveal={can(role, "databases:manage")}
            totp={session.user.totpEnabled}
            tunnel={tunnel}
          />
        </Card>
        {can(role, "studio:open") && (
          <Card className="xl:col-span-2">
            <CardTitle
              title="Studio"
              subtitle={`Browse tables, edit rows and run queries in ${STUDIOS[d.engine].label}. It signs in to the database by itself, and only signed-in admins can reach it.`}
              action={studio.running ? <Badge tone="good">Running</Badge> : <Badge tone="neutral">Closed</Badge>}
            />
            <StudioButton
              name={d.name}
              label={STUDIOS[d.engine].label}
              running={studio.running}
              disabled={!ready || !!job}
            />
            {!ready && <p className="mt-2 text-[13px] text-muted">The studio opens once the database is running and healthy.</p>}
            {studio.running && <p className="mt-2 text-[12.5px] text-muted">Uses up to 256 MB while open. Close it when you're done.</p>}
          </Card>
        )}
        {can(role, "databases:query") && (
          <Card className="xl:col-span-2">
            <CardTitle
              title="Console"
              subtitle={`Runs through ${spec.label}'s own CLI inside the container. Every command is written to the audit log.`}
            />
            {state?.running && state.health === "healthy" && !job ? (
              <QueryConsole name={d.name} language={spec.console.language} example={spec.console.example} />
            ) : (
              <p className="text-[14px] text-muted">
                {job?.state === "creating" || state?.health === "starting"
                  ? "Not ready yet. The console opens once the database passes its health check."
                  : "Start the database to use the console."}
              </p>
            )}
          </Card>
        )}
        <Card className="xl:col-span-2">
          <CardTitle title="Logs" subtitle="Last 80 lines." />
          <pre className="max-h-80 overflow-auto rounded-xl bg-[#141414] p-3.5 font-mono text-[12px] whitespace-pre-wrap text-white/85">
            {logs || "No logs yet."}
          </pre>
        </Card>
        {can(role, "databases:manage") && (
          <Card className="xl:col-span-2">
            <CardTitle title="Danger zone" subtitle="Deleting removes the container. You choose whether the data goes too." />
            <DeleteDatabase name={d.name} totp={session.user.totpEnabled} />
          </Card>
        )}
      </div>
    </div>
  );
}
