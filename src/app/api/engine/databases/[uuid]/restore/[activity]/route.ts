import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { forgetRestoreUpload } from "@/lib/restores";

const DONE = new Set(["finished", "error", "killed", "cancelled", "closed"]);

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/restore/[activity]">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const { uuid, activity } = await ctx.params;
  const id = Number(activity);
  if (!Number.isInteger(id) || id < 1) return jsonError("No such restore", 404);
  try {
    const s = await requireEngine().importStatus(uuid, id);
    const done = DONE.has(s.status);
    // The uploaded copy was only staging; once the engine is done with it, it goes.
    if (done) forgetRestoreUpload(id);
    return NextResponse.json({
      status: s.status,
      done,
      ok: s.status === "finished" && (s.exit_code ?? 0) === 0,
      output: (s.output ?? "").slice(-8000),
    });
  } catch (error) {
    return engineFailure(error);
  }
}
