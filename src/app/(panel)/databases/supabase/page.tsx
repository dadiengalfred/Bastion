import { ArrowUpRight } from "lucide-react";
import { ContainerTable } from "@/components/ContainerTable";
import { Card, CardTitle, ErrorNote, Meter, PageHeader } from "@/components/ui";
import { listContainers } from "@/lib/docker";
import { env } from "@/lib/env";
import { formatBytes, formatNumber, percent } from "@/lib/format";
import { requireSession } from "@/lib/session";
import { supabaseOverview } from "@/lib/supabase";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-[18px] bg-frame p-4">
      <p className="text-[14px]">{label}</p>
      <p className="mt-4 text-[28px] leading-none font-medium tracking-tight">{value}</p>
      {sub && <p className="mt-2 text-[12.5px] text-muted">{sub}</p>}
    </div>
  );
}

export default async function SupabasePage() {
  await requireSession();
  const { SUPABASE_COMPOSE_PROJECT: project, STUDIO_URL, SUPABASE_API_URL } = env();
  const [containers, overview] = await Promise.all([
    listContainers()
      .then((l) => l.filter((c) => c.project === project))
      .catch(() => null),
    supabaseOverview().catch((err: unknown) => (err instanceof Error ? err : new Error(String(err)))),
  ]);
  const ov = overview instanceof Error ? null : overview;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Supabase"
        subtitle={`Self-hosted Supabase · Postgres ${ov?.version ?? ""}`}
        action={
          <a
            href={STUDIO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[14px] font-medium text-white transition hover:bg-black"
          >
            Open Supabase Studio <ArrowUpRight size={16} />
          </a>
        }
      />

      {overview instanceof Error && <ErrorNote message="Could not query the database. Is the pooler running?" />}

      {ov && (
        <Card>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[18px] bg-gradient-to-br from-[#f47148] to-[#e8501d] p-4 text-white">
              <p className="text-[14px] text-white/90">Database size</p>
              <p className="mt-4 text-[28px] leading-none font-medium tracking-tight">
                {formatBytes(ov.databaseBytes)}
              </p>
              <p className="mt-2 text-[12.5px] text-white/80">postgres database</p>
            </div>
            <Stat
              label="Tables"
              value={formatNumber(ov.schemas.reduce((n, s) => n + s.tables, 0))}
              sub={`across ${ov.schemas.length} schemas`}
            />
            <Stat label="Auth users" value={formatNumber(ov.authUsers)} sub="in auth.users" />
            <div className="rounded-[18px] bg-frame p-4">
              <p className="text-[14px]">Connections</p>
              <p className="mt-4 text-[28px] leading-none font-medium tracking-tight">{ov.connections}</p>
              <p className="mt-2 mb-3 text-[12.5px] text-muted">of {ov.maxConnections} allowed</p>
              <Meter value={percent(ov.connections, ov.maxConnections)} />
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <Card>
          <CardTitle title="Largest tables" subtitle="By total size including indexes" />
          {ov ? (
            <div className="overflow-x-auto rounded-2xl border border-line">
              <table className="w-full min-w-[480px] text-left text-[14px]">
                <thead className="bg-frame text-[13px] text-muted">
                  <tr>
                    <th className="px-4 py-3 font-normal">Table</th>
                    <th className="px-4 py-3 text-right font-normal">Rows</th>
                    <th className="px-4 py-3 text-right font-normal">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {ov.largestTables.map((t) => (
                    <tr key={`${t.schema}.${t.name}`} className="border-t border-line">
                      <td className="px-4 py-3">
                        <span className="text-muted">{t.schema}.</span>
                        <span className="font-medium">{t.name}</span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatNumber(t.rows)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted">{formatBytes(t.bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[14px] text-muted">Unavailable.</p>
          )}
        </Card>

        <Card>
          <CardTitle title="Endpoints" subtitle="How apps reach this Supabase" />
          <dl className="space-y-3 text-[13.5px]">
            <div className="rounded-xl bg-frame p-3">
              <dt className="text-muted">API URL (public)</dt>
              <dd className="mt-1 font-mono text-[12.5px] break-all">{SUPABASE_API_URL}</dd>
            </div>
            <div className="rounded-xl bg-frame p-3">
              <dt className="text-muted">Postgres (server only)</dt>
              <dd className="mt-1 font-mono text-[12.5px]">127.0.0.1:5432 · pooler 6543</dd>
            </div>
            <div className="rounded-xl bg-frame p-3">
              <dt className="text-muted">Studio</dt>
              <dd className="mt-1 font-mono text-[12.5px] break-all">{STUDIO_URL}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[12.5px] text-muted">
            Postgres is not exposed to the internet. Keys live in /opt/supabase/.env on the server.
          </p>
        </Card>
      </div>

      <Card>
        <CardTitle title="Services" subtitle={`Containers in the ${project} compose project`} />
        {containers ? <ContainerTable containers={containers} /> : <ErrorNote message="Docker is not reachable." />}
      </Card>
    </div>
  );
}
