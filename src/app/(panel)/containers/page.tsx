import { ContainerTable } from "@/components/ContainerTable";
import { Card, ErrorNote, PageHeader } from "@/components/ui";
import { type Container, containerMemory, listContainers } from "@/lib/docker";
import { requireSession } from "@/lib/session";

export default async function ContainersPage() {
  await requireSession();
  let list: Container[] | null = null;
  let memory = new Map<string, number | null>();
  try {
    list = await listContainers();
    const running = list.filter((c) => c.state === "running");
    memory = new Map(await Promise.all(running.map(async (c) => [c.id, await containerMemory(c.id)] as const)));
  } catch {
    list = null;
  }

  const groups = new Map<string, Container[]>();
  for (const c of list ?? []) {
    const key = c.project ?? "standalone";
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  return (
    <div>
      <PageHeader title="Containers" subtitle="Every Docker container on this server, grouped by project." />
      {!list && <ErrorNote message="Docker is not reachable." />}
      <div className="space-y-5">
        {[...groups.entries()].map(([project, items]) => (
          <Card key={project}>
            <h2 className="mb-4 text-[17px] font-medium tracking-tight">{project}</h2>
            <ContainerTable containers={items} memory={memory} />
          </Card>
        ))}
      </div>
    </div>
  );
}
