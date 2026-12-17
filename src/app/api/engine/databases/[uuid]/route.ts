import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { engineDatabase, engineStudioTarget, requireEngine } from "@/lib/engine";
import { EngineDatabaseSettings, engineFailure } from "@/lib/engineapi";
import { closeStudio } from "@/lib/studios";

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, EngineDatabaseSettings);
  if ("error" in body) return body.error;
  const s = body.data;
  if (s.isPublic && !s.publicPort) return jsonError("Choose the port to open", 400);
  try {
    const { e, db } = await engineDatabase(uuid);
    const patch: Record<string, unknown> = {};
    if (s.isPublic !== undefined) patch.is_public = s.isPublic;
    if (s.publicPort !== undefined) patch.public_port = s.publicPort;
    if (s.memoryMb !== undefined) patch.limits_memory = s.memoryMb > 0 ? `${s.memoryMb}m` : "0";
    await e.updateDatabase(uuid, patch);
    // Memory limits and the public port proxy only change when the container is recreated.
    if (s.memoryMb !== undefined || s.isPublic !== undefined) await e.restart("databases", uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "database.settings_changed", target: db.name, detail: { ...s } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

const DeleteBody = z.object({
  confirmName: z.string().max(100),
  keepData: z.boolean().default(false),
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
});

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, DeleteBody);
  if ("error" in body) return body.error;
  try {
    const db = await requireEngine().database(uuid);
    if (body.data.confirmName !== db.name) return jsonError("The name doesn't match", 400);
    const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
    if (denied) return denied;
    const target = await engineStudioTarget(uuid).catch(() => null);
    if (target) await closeStudio(target).catch(() => undefined);
    const e = requireEngine();
    // The engine leaves backup files behind when a database goes, where nothing can reach them
    // any more; deleting each run through the engine removes its file too.
    if (!body.data.keepData) {
      for (const schedule of await e.backups(uuid).catch(() => [])) {
        for (const run of await e.backupExecutions(uuid, schedule.uuid).catch(() => [])) {
          await e.deleteExecution(uuid, schedule.uuid, run.uuid).catch(() => undefined);
        }
      }
    }
    await e.deleteDatabase(uuid, body.data.keepData);
    audit({ actor: g.session.user, ip: g.ip, action: "database.deleted", target: db.name, detail: { engine: true, keepData: body.data.keepData } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
