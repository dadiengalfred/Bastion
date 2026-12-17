import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { deleteDatabase, findDatabase } from "@/lib/databases";
import { closeStudio, legacyStudioTarget } from "@/lib/studios";

const Body = z.object({
  confirmName: z.string(),
  keepData: z.boolean(),
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
});

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/databases/[name]">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const d = findDatabase((await ctx.params).name);
  if (!d) return jsonError("No such database", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  if (body.data.confirmName !== d.name) return jsonError("Type the database name exactly to confirm", 400);
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  await closeStudio(legacyStudioTarget(d));
  await deleteDatabase(d, body.data.keepData);
  audit({
    actor: g.session.user,
    ip: g.ip,
    action: "database.deleted",
    target: d.name,
    detail: { engine: d.engine, keptData: body.data.keepData },
  });
  return NextResponse.json({ ok: true });
}
