import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { badContainer, ownerKind, TaskPatch, taskOwner } from "@/lib/taskapi";

/** The task's recent runs with their output. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/tasks/[kind]/[uuid]/[task]">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const { kind: k, uuid, task } = await ctx.params;
  const kind = ownerKind(k);
  if (!kind) return jsonError("Not found", 404);
  try {
    const runs = await requireEngine().taskRuns(kind, uuid, task);
    return NextResponse.json({
      runs: runs.slice(0, 20).map((r) => ({
        status: r.status,
        at: r.finished_at ?? r.started_at ?? r.created_at ?? null,
        seconds: r.duration ?? null,
        output: (r.message ?? "").slice(-8000),
      })),
    });
  } catch (error) {
    return engineFailure(error);
  }
}

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/engine/tasks/[kind]/[uuid]/[task]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { kind: k, uuid, task } = await ctx.params;
  const kind = ownerKind(k);
  if (!kind) return jsonError("Not found", 404);
  const body = await parseBody(request, TaskPatch);
  if ("error" in body) return body.error;
  try {
    const owner = await taskOwner(kind, uuid);
    if (body.data.container !== undefined) {
      const bad = badContainer(owner.containers, body.data.container);
      if (bad) return bad;
    }
    const { name, command, schedule, container, timeout, enabled } = body.data;
    const patch: Record<string, unknown> = {
      ...(name !== undefined ? { name } : {}),
      ...(command !== undefined ? { command } : {}),
      ...(schedule !== undefined ? { frequency: schedule } : {}),
      ...(container ? { container } : {}),
      ...(timeout !== undefined ? { timeout } : {}),
      ...(enabled !== undefined ? { enabled } : {}),
    };
    if (Object.keys(patch).length === 0) return jsonError("Nothing to change", 400);
    await requireEngine().updateTask(kind, uuid, task, patch);
    audit({ actor: g.session.user, ip: g.ip, action: "task.changed", target: owner.name, detail: { task, changed: Object.keys(patch) } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/tasks/[kind]/[uuid]/[task]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { kind: k, uuid, task } = await ctx.params;
  const kind = ownerKind(k);
  if (!kind) return jsonError("Not found", 404);
  try {
    const owner = await taskOwner(kind, uuid);
    await requireEngine().deleteTask(kind, uuid, task);
    audit({ actor: g.session.user, ip: g.ip, action: "task.deleted", target: owner.name, detail: { task } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
