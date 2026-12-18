import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { ownerKind, taskOwner } from "@/lib/taskapi";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/tasks/[kind]/[uuid]/[task]/run">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const { kind: k, uuid, task } = await ctx.params;
  const kind = ownerKind(k);
  if (!kind) return jsonError("Not found", 404);
  try {
    const owner = await taskOwner(kind, uuid);
    await requireEngine().runTask(kind, uuid, task);
    audit({ actor: g.session.user, ip: g.ip, action: "task.run", target: owner.name, detail: { task } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
