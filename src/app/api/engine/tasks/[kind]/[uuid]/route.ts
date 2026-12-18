import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { badContainer, ownerKind, TaskInput, taskOwner } from "@/lib/taskapi";

/** Tasks with their latest run, for the task card. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/tasks/[kind]/[uuid]">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const { kind: k, uuid } = await ctx.params;
  const kind = ownerKind(k);
  if (!kind) return jsonError("Not found", 404);
  try {
    const e = requireEngine();
    const tasks = await e.tasks(kind, uuid);
    const withLast = await Promise.all(
      tasks.map(async (t) => {
        const runs = await e.taskRuns(kind, uuid, t.uuid).catch(() => []);
        const last = runs[0] ?? null;
        return {
          uuid: t.uuid,
          name: t.name,
          command: t.command,
          schedule: t.frequency,
          container: t.container ?? null,
          timeout: t.timeout ?? 300,
          enabled: t.enabled !== false,
          last: last ? { status: last.status, at: last.finished_at ?? last.started_at ?? last.created_at ?? null } : null,
        };
      }),
    );
    return NextResponse.json({ tasks: withLast });
  } catch (error) {
    return engineFailure(error);
  }
}

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/tasks/[kind]/[uuid]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { kind: k, uuid } = await ctx.params;
  const kind = ownerKind(k);
  if (!kind) return jsonError("Not found", 404);
  const body = await parseBody(request, TaskInput);
  if ("error" in body) return body.error;
  try {
    const owner = await taskOwner(kind, uuid);
    const bad = badContainer(owner.containers, body.data.container);
    if (bad) return bad;
    const { name, command, schedule, container, timeout, enabled } = body.data;
    const created = await requireEngine().createTask(kind, uuid, {
      name,
      command,
      frequency: schedule,
      timeout,
      enabled,
      ...(container ? { container } : {}),
    });
    audit({ actor: g.session.user, ip: g.ip, action: "task.created", target: owner.name, detail: { task: name, schedule } });
    return NextResponse.json({ uuid: created.uuid });
  } catch (error) {
    return engineFailure(error);
  }
}
