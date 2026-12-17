import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { databaseState, findDatabase } from "@/lib/databases";
import { closeStudio, legacyStudioTarget, openStudio } from "@/lib/studios";

const Body = z.object({ action: z.enum(["open", "close"]) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/databases/[name]/studio">) {
  const g = guard(request, "studio:open");
  if (g instanceof NextResponse) return g;
  const d = findDatabase((await ctx.params).name);
  if (!d) return jsonError("No such database", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    if (body.data.action === "close") {
      await closeStudio(legacyStudioTarget(d));
      audit({ actor: g.session.user, ip: g.ip, action: "database.studio_closed", target: d.name });
      return NextResponse.json({ ok: true });
    }
    const state = await databaseState(d);
    if (!state?.running) return jsonError("Start the database first", 409);
    const url = await openStudio(legacyStudioTarget(d));
    audit({ actor: g.session.user, ip: g.ip, action: "database.studio_opened", target: d.name });
    return NextResponse.json({ url });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Studio failed", 500);
  }
}
