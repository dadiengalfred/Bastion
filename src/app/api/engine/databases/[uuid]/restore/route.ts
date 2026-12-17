import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { ELSEWHERE, isHere, requireEngine } from "@/lib/engine";
import { engineFailure, RestoreRequest } from "@/lib/engineapi";
import { isEngineBackupPath } from "@/lib/enginecore";
import { rememberRestoreUpload } from "@/lib/restores";
import { uploadPath } from "@/lib/uploads";

// A restore overwrites live data, so it asks for the name and a fresh password like a delete.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/restore">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, RestoreRequest);
  if ("error" in body) return body.error;
  const input = body.data;
  try {
    const e = requireEngine();
    const db = await e.database(uuid);
    if (input.confirmName !== db.name) return jsonError("The name doesn't match", 400);
    const denied = await stepUp(g, input.confirmPassword, input.code);
    if (denied) return denied;

    let path: string | null = null;
    if (input.from === "backup") {
      for (const schedule of await e.backups(uuid)) {
        const hit = (await e.backupExecutions(uuid, schedule.uuid)).find((x) => x.uuid === input.execution);
        if (hit?.status === "success" && hit.filename) path = hit.filename;
      }
      if (!path || !isEngineBackupPath(path)) return jsonError("No such backup", 404);
    } else {
      if (!(await isHere(db))) return jsonError(ELSEWHERE, 400);
      path = uploadPath(input.upload);
      if (!path) return jsonError("No such upload", 404);
    }
    const activity = await e.importFromServer(uuid, path, { replaceExisting: input.replaceExisting });
    if (input.from === "upload") rememberRestoreUpload(activity, input.upload);
    audit({ actor: g.session.user, ip: g.ip, action: "database.restore_started", target: db.name, detail: { from: input.from } });
    return NextResponse.json({ activity });
  } catch (error) {
    return engineFailure(error);
  }
}
