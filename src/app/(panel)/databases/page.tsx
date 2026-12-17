import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CreateDatabaseForm } from "@/components/databases/DatabaseForms";
import { CreateEngineDatabase, DbTypeMark } from "@/components/engine/EngineDatabaseForms";
import { EngineMark, stateBadge } from "@/components/databases/EngineMark";
import { SupabaseMark } from "@/components/Sidebar";
import { Badge, Card, ErrorNote, PageHeader } from "@/components/ui";
import { listContainers } from "@/lib/docker";
import { env } from "@/lib/env";
import { formatBytes } from "@/lib/format";
import { groupHealth } from "@/lib/health";
import { creationStatus, databaseState, listDatabases } from "@/lib/databases";
import { deployTargets, engine } from "@/lib/engine";
import { DB_TYPE_SLUGS, DB_TYPES, databaseWord, dbTypeOf, type EngineDatabase } from "@/lib/enginecore";
import { ENGINE_SPECS, ENGINES } from "@/lib/engines";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { supabaseOverview } from "@/lib/supabase";

async function engineDatabases(): Promise<{ list: EngineDatabase[]; error: string | null }> {
  const e = engine();
  if (!e) return { list: [], error: null };
  try {
    return { list: (await e.databases()).sort((a, b) => a.name.localeCompare(b.name)), error: null };
  } catch (error) {
    return { list: [], error: error instanceof Error ? error.message : "Couldn't reach the deployment engine" };
  }
}

const WORD_BADGE = {
  running: { tone: "good", label: "Running" },
  unhealthy: { tone: "warn", label: "Unhealthy" },
  starting: { tone: "warn", label: "Starting" },
  stopped: { tone: "neutral", label: "Stopped" },
  unknown: { tone: "warn", label: "Starting" },
} as const;

export default async function DatabasesPage() {
  const session = await requireSession();
  const connected = engine() !== null;
  const { list: engineDbs, error: engineError } = await engineDatabases();
  const managed = await Promise.all(
    listDatabases().map(async (d) => ({ d, state: await databaseState(d), job: creationStatus(d.name) })),
  );
  const engineOptions = ENGINES.map((id) => ({
    id,
    label: ENGINE_SPECS[id].label,
    blurb: ENGINE_SPECS[id].blurb,
    versions: ENGINE_SPECS[id].versions,
    defaultMemoryMb: ENGINE_SPECS[id].defaultMemoryMb,
    minMemoryMb: ENGINE_SPECS[id].minMemoryMb,
  }));
  const project = env().SUPABASE_COMPOSE_PROJECT;
  const [containers, overview] = await Promise.all([
    listContainers().catch(() => []),
    supabaseOverview().catch(() => null),
  ]);
  const services = containers.filter((c) => c.project === project);
  const health = groupHealth(services);

  const engineBusy = engineDbs.some((d) => ["starting", "unknown"].includes(databaseWord(d)));

  return (
    <div>
      {(engineBusy || managed.some(({ state, job }) => job?.state === "creating" || state?.health === "starting")) && (
        <AutoRefresh everyMs={3000} />
      )}
      <PageHeader title="Databases" subtitle="Create and manage databases on this server, each in its own container." />
      {can(session.user.role, "databases:manage") && (
        <div className="mb-5">
          {connected ? (
            <CreateEngineDatabase
              servers={await deployTargets()}
              types={DB_TYPE_SLUGS.map((id) => ({ id, label: DB_TYPES[id].label, blurb: DB_TYPES[id].blurb, images: DB_TYPES[id].images }))}
            />
          ) : (
            <CreateDatabaseForm engines={engineOptions} />
          )}
        </div>
      )}
      {engineError && (
        <div className="mb-5">
          <ErrorNote message={engineError} />
        </div>
      )}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {engineDbs.map((d) => {
          const type = dbTypeOf(d);
          const badge = WORD_BADGE[databaseWord(d)];
          return (
            <Link key={d.uuid} href={`/databases/db/${d.uuid}`} className="block">
              <Card className="flex h-full flex-col gap-4 transition hover:ring-2 hover:ring-line">
                <div className="flex items-start justify-between">
                  <DbTypeMark type={type} />
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </div>
                <div>
                  <h2 className="text-[19px] font-medium tracking-tight">{d.name}</h2>
                  <p className="text-[13px] text-muted">
                    {type ? DB_TYPES[type].label : "Database"} {d.image?.split(":")[1] ?? ""} ·{" "}
                    {d.is_public && d.public_port ? `public on port ${d.public_port}` : "private network only"}
                  </p>
                </div>
              </Card>
            </Link>
          );
        })}
        {managed.map(({ d, state, job }) => {
          const badge = stateBadge(state, job);
          return (
            <Link key={d.id} href={`/databases/${d.name}`} className="block">
              <Card className="flex h-full flex-col gap-4 transition hover:ring-2 hover:ring-line">
                <div className="flex items-start justify-between">
                  <EngineMark engine={d.engine} />
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </div>
                <div>
                  <h2 className="text-[19px] font-medium tracking-tight">{d.name}</h2>
                  <p className="text-[13px] text-muted">
                    {ENGINE_SPECS[d.engine].label} {d.version} · {d.memoryMb} MB limit · port {d.hostPort} (local only)
                    {connected && " · earlier setup"}
                  </p>
                </div>
              </Card>
            </Link>
          );
        })}
        <Card className="flex flex-col gap-5">
          <div className="flex items-start justify-between">
            <span className="grid size-12 place-items-center rounded-2xl bg-frame">
              <SupabaseMark size={24} />
            </span>
            <Badge tone={health}>{health === "good" ? "Healthy" : health === "warn" ? "Degraded" : "Down"}</Badge>
          </div>
          <div>
            <h2 className="text-[19px] font-medium tracking-tight">Supabase</h2>
            <p className="text-[13px] text-muted">Postgres {overview?.version ?? "unknown"} · self-hosted</p>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-[13px]">
            <div className="rounded-xl bg-frame p-3">
              <dt className="text-muted">Size</dt>
              <dd className="mt-1 font-medium">{overview ? formatBytes(overview.databaseBytes) : "—"}</dd>
            </div>
            <div className="rounded-xl bg-frame p-3">
              <dt className="text-muted">Tables</dt>
              <dd className="mt-1 font-medium">
                {overview ? overview.schemas.reduce((n, s) => n + s.tables, 0) : "—"}
              </dd>
            </div>
            <div className="rounded-xl bg-frame p-3">
              <dt className="text-muted">Services</dt>
              <dd className="mt-1 font-medium">{services.length}</dd>
            </div>
          </dl>
          <div className="flex gap-2">
            <Link
              href="/databases/supabase"
              className="flex-1 rounded-full bg-ink py-2.5 text-center text-[14px] font-medium text-white transition hover:bg-black"
            >
              Manage
            </Link>
            <a
              href={env().STUDIO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-line py-2.5 text-[14px] font-medium transition hover:bg-frame"
            >
              Open Studio <ArrowUpRight size={15} />
            </a>
          </div>
        </Card>
      </div>
    </div>
  );
}
