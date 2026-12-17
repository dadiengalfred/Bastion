import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { docker } from "@/lib/cli";
import { ELSEWHERE, isHere, requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { isEngineBackupPath } from "@/lib/enginecore";

async function find(uuid: string, execution: string) {
  const e = requireEngine();
  const db = await e.database(uuid);
  for (const schedule of await e.backups(uuid)) {
    const hit = (await e.backupExecutions(uuid, schedule.uuid)).find((x) => x.uuid === execution);
    if (hit) return { e, db, schedule, execution: hit };
  }
  return null;
}

// The backup folders are root-only on the host; the engine's own container mounts them, so the
// file is streamed out of it rather than loosening the folders' permissions.
const ENGINE_CONTAINER = "coolify";
const HOST_DIR = "/data/coolify/backups/";
const CONTAINER_DIR = "/var/www/html/storage/app/backups/";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/backups/[execution]">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const { uuid, execution } = await ctx.params;
  try {
    const hit = await find(uuid, execution);
    const file = hit?.execution.filename;
    if (!hit || !file || hit.execution.status !== "success") return jsonError("No such backup", 404);
    if (!isEngineBackupPath(file)) return jsonError("That backup isn't in the engine's backup folder", 400);
    if (!(await isHere(await requireEngine().database(uuid)))) return jsonError(ELSEWHERE, 400);
    const inside = CONTAINER_DIR + file.slice(HOST_DIR.length);
    // The engine's container runs as www-data, but the backup folders are root's, so read as root.
    // Checked first: a failed cat mid-stream would hand the browser an empty "backup".
    const readable = await docker(["exec", "-u", "root", ENGINE_CONTAINER, "test", "-r", inside], { timeoutMs: 15_000 });
    if (readable.code !== 0) return jsonError("The backup file is missing on the server", 404);
    const child = spawn("docker", ["exec", "-u", "root", ENGINE_CONTAINER, "cat", "--", inside], { stdio: ["ignore", "pipe", "ignore"] });
    request.signal.addEventListener("abort", () => child.kill());
    audit({ actor: g.session.user, ip: g.ip, action: "database.backup_downloaded", target: hit.db.name, detail: { backup: execution } });
    const name = file.split("/").pop() ?? "backup";
    return new Response(Readable.toWeb(child.stdout) as ReadableStream, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${hit.db.name}-${name.replace(/[^A-Za-z0-9._-]/g, "")}"`,
        ...(hit.execution.size ? { "Content-Length": String(hit.execution.size) } : {}),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return engineFailure(error);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/backups/[execution]">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const { uuid, execution } = await ctx.params;
  try {
    const hit = await find(uuid, execution);
    if (!hit) return jsonError("No such backup", 404);
    await hit.e.deleteExecution(uuid, hit.schedule.uuid, execution);
    audit({ actor: g.session.user, ip: g.ip, action: "database.backup_deleted", target: hit.db.name, detail: { backup: execution } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
