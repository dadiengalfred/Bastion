import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { BackupPlan, engineFailure } from "@/lib/engineapi";
import { BACKUP_FREQUENCIES, DB_TYPES, dbTypeOf } from "@/lib/enginecore";

// One schedule per database is all the panel offers; the engine allows more, so take the first.
async function current(uuid: string) {
  const e = requireEngine();
  const db = await e.database(uuid);
  const type = dbTypeOf(db);
  if (!type || !DB_TYPES[type].backups) throw Object.assign(new Error("Backups aren't available for this database type"), { status: 400 });
  const schedule = (await e.backups(uuid))[0] ?? null;
  return { e, db, schedule };
}

function failure(error: unknown) {
  if (error instanceof Error && "status" in error && error.status === 400 && error.name !== "EngineError") return jsonError(error.message, 400);
  return engineFailure(error);
}

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/backups">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  try {
    const { e, schedule } = await current((await ctx.params).uuid);
    const executions = schedule ? await e.backupExecutions((await ctx.params).uuid, schedule.uuid) : [];
    return NextResponse.json({
      schedule: schedule
        ? {
            enabled: schedule.enabled,
            frequency: schedule.frequency,
            keep: schedule.database_backup_retention_amount_locally ?? 0,
          }
        : null,
      // File paths stay on the server; the browser refers to a backup by its id.
      backups: executions.map((x) => ({
        uuid: x.uuid,
        status: x.status,
        size: x.size ?? null,
        message: x.status === "failed" ? (x.message ?? null) : null,
        createdAt: x.created_at ?? null,
      })),
    });
  } catch (error) {
    return failure(error);
  }
}

/** Saves the schedule: creates it the first time, updates it after. */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/backups">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, BackupPlan);
  if ("error" in body) return body.error;
  const { uuid } = await ctx.params;
  try {
    const { e, db, schedule } = await current(uuid);
    const fields = {
      frequency: BACKUP_FREQUENCIES[body.data.frequency].cron,
      enabled: body.data.enabled,
      database_backup_retention_amount_locally: body.data.keep,
    };
    if (schedule) await e.updateBackup(uuid, schedule.uuid, fields);
    else await e.createBackup(uuid, fields);
    audit({ actor: g.session.user, ip: g.ip, action: "database.backup_schedule", target: db.name, detail: { ...body.data } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

const RunBody = z.object({ action: z.literal("run") });

/** Backs up now. A database without a schedule gets a paused one, so its backups have a home. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/backups">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, RunBody);
  if ("error" in body) return body.error;
  const { uuid } = await ctx.params;
  try {
    const { e, db, schedule } = await current(uuid);
    if (schedule) await e.updateBackup(uuid, schedule.uuid, { backup_now: true });
    else
      await e.createBackup(uuid, {
        frequency: BACKUP_FREQUENCIES.daily.cron,
        enabled: false,
        database_backup_retention_amount_locally: 7,
        backup_now: true,
      });
    audit({ actor: g.session.user, ip: g.ip, action: "database.backup_started", target: db.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
