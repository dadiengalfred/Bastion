import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { engineStudioTarget, requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { statusWord } from "@/lib/enginecore";
import { closeStudio, openStudio } from "@/lib/studios";

const Body = z.object({ action: z.enum(["open", "close"]) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/studio">) {
  const g = guard(request, "studio:open");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const target = await engineStudioTarget(uuid);
    if (!target) return jsonError("This database type has no studio", 400);
    if (body.data.action === "close") {
      await closeStudio(target);
      audit({ actor: g.session.user, ip: g.ip, action: "database.studio_closed", target: target.name });
      return NextResponse.json({ ok: true });
    }
    const db = await requireEngine().database(uuid);
    if (statusWord(db.status) !== "running") return jsonError("Start the database first", 409);
    const url = await openStudio(target);
    audit({ actor: g.session.user, ip: g.ip, action: "database.studio_opened", target: target.name });
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof Error && error.name !== "EngineError") return jsonError(error.message, 500);
    return engineFailure(error);
  }
}
