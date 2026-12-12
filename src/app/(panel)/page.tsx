import { Cpu, HardDrive, MemoryStick, Timer } from "lucide-react";
import Link from "next/link";
import { ContainerTable } from "@/components/ContainerTable";
import { Greeting } from "@/components/Greeting";
import { SupabaseMark } from "@/components/Sidebar";
import { Badge, Card, CardTitle, ErrorNote, Meter } from "@/components/ui";
import { type Container, containerMemory, listContainers } from "@/lib/docker";
import { env } from "@/lib/env";
import { formatBytes, formatDuration, percent } from "@/lib/format";
import { groupHealth } from "@/lib/health";
import { requireSession } from "@/lib/session";
import { systemStats } from "@/lib/system";

async function loadContainers(): Promise<{ list: Container[]; memory: Map<string, number | null> } | null> {
  try {
    const list = await listContainers();
    const running = list.filter((c) => c.state === "running");
    const mem = await Promise.all(running.map(async (c) => [c.id, await containerMemory(c.id)] as const));
    return { list, memory: new Map(mem) };
  } catch {
    return null;
  }
}

function StatTile({
  label,
  value,
  sub,
  meter,
  icon,
  featured = false,
}: {
  label: string;
  value: string;
  sub: string;
  meter?: number;
  icon: React.ReactNode;
  featured?: boolean;
}) {
  return (
    <div
      className={`flex flex-col justify-between gap-5 rounded-[18px] p-4 ${
        featured ? "bg-gradient-to-br from-[#f47148] to-[#e8501d] text-white" : "bg-frame"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className={`text-[14px] ${featured ? "text-white/90" : "text-ink"}`}>{label}</span>
        <span
          className={`grid size-8 place-items-center rounded-full ${featured ? "bg-white/20" : "bg-card"}`}
        >
          {icon}
        </span>
      </div>
      <div>
        <p className="text-[30px] leading-none font-medium tracking-tight">{value}</p>
        <p className={`mt-2 text-[12.5px] ${featured ? "text-white/80" : "text-muted"}`}>{sub}</p>
        {meter !== undefined && (
          <div className="mt-3">
            <Meter value={meter} accent={featured} />
          </div>
        )}
      </div>
    </div>
  );
}

function MemoryChart({ items }: { items: { label: string; bytes: number }[] }) {
  const max = Math.max(...items.map((i) => i.bytes), 1);
  return (
    <div className="rounded-2xl bg-frame p-4">
      <div className="mb-3 flex items-center justify-between text-[13px]">
        <span className="font-medium">Memory by container</span>
        <span className="flex items-center gap-1.5 text-muted">
          <span className="size-2 rounded-sm bg-accent" /> Highest
          <span className="ml-2 size-2 rounded-sm bg-ink" /> Others
        </span>
      </div>
      <div className="flex h-[180px] items-end gap-2">
        {items.map((item, i) => (
          <div key={item.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
            <div
              title={`${item.label}: ${formatBytes(item.bytes)}`}
              className={`w-full max-w-[34px] rounded-lg ${i === 0 ? "hatch" : "bg-ink"}`}
              style={{ height: `${Math.max(4, (item.bytes / max) * 100)}%` }}
            />
            <span className="w-full truncate text-center text-[11px] text-muted" title={item.label}>
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default async function OverviewPage() {
  const session = await requireSession();
  const [sys, containers] = await Promise.all([systemStats(), loadContainers()]);
  const project = env().SUPABASE_COMPOSE_PROJECT;
  const supabase = containers?.list.filter((c) => c.project === project) ?? [];
  const supabaseHealth = groupHealth(supabase);
  const healthy = supabase.filter((c) => c.state === "running" && c.health !== "unhealthy").length;

  const memItems = containers
    ? containers.list
        .filter((c) => c.state === "running")
        .map((c) => ({ label: c.service ?? c.name, bytes: containers.memory.get(c.id) ?? 0 }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 10)
    : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[34px] leading-tight font-medium tracking-tight">
          <Greeting name={session.user.username} />
        </h1>
        <p className="mt-1 text-[15px] text-muted">Server health, databases and services at a glance.</p>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <StatTile
              featured
              label="CPU"
              value={`${sys.cpuPercent}%`}
              sub={`${sys.cores} cores · load ${sys.load[0].toFixed(2)}`}
              meter={sys.cpuPercent}
              icon={<Cpu size={15} />}
            />
            <StatTile
              label="Memory"
              value={formatBytes(sys.memUsed)}
              sub={`of ${formatBytes(sys.memTotal)} · swap ${formatBytes(sys.swapUsed)}`}
              meter={percent(sys.memUsed, sys.memTotal)}
              icon={<MemoryStick size={15} />}
            />
            <StatTile
              label="Disk"
              value={formatBytes(sys.diskUsed)}
              sub={`of ${formatBytes(sys.diskTotal)} used`}
              meter={percent(sys.diskUsed, sys.diskTotal)}
              icon={<HardDrive size={15} />}
            />
            <StatTile
              label="Uptime"
              value={formatDuration(sys.uptimeSeconds)}
              sub={`${sys.platform} · ${sys.kernel}`}
              icon={<Timer size={15} />}
            />
          </div>
        </Card>

        <Card>
          <CardTitle title="Resources" subtitle="Live memory use of running containers" />
          {containers ? <MemoryChart items={memItems} /> : <ErrorNote message="Docker is not reachable." />}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
        <Card>
          <CardTitle title="Databases" subtitle="Engines running on this server" />
          <Link
            href="/databases/supabase"
            className="flex items-center gap-3 rounded-2xl bg-frame p-4 transition hover:bg-[#efefef]"
          >
            <span className="grid size-10 place-items-center rounded-xl bg-card">
              <SupabaseMark size={20} />
            </span>
            <div className="flex-1">
              <p className="font-medium">Supabase</p>
              <p className="text-[13px] text-muted">
                {healthy}/{supabase.length} services up
              </p>
            </div>
            <Badge tone={supabaseHealth}>
              {supabaseHealth === "good" ? "Healthy" : supabaseHealth === "warn" ? "Degraded" : "Down"}
            </Badge>
          </Link>
        </Card>

        <Card>
          <CardTitle title="Containers" subtitle={`${containers?.list.length ?? 0} on this server`} />
          {containers ? (
            <ContainerTable compact containers={containers.list} memory={containers.memory} />
          ) : (
            <ErrorNote message="Docker is not reachable." />
          )}
        </Card>
      </div>
    </div>
  );
}
