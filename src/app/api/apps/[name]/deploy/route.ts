import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { findApp, findDeployment, queueDeploy } from "@/lib/apps";
import { audit } from "@/lib/audit";

const Body = z.object({ from: z.number().int().positive().optional() });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/deploy">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const from = body.data.from ? findDeployment(app, body.data.from) : undefined;
  if (body.data.from && !from) return jsonError("No such deployment", 404);
  try {
    const deployment = queueDeploy(app, g.session.user, g.ip, from ?? undefined);
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: from ? "app.rollback" : "app.deploy",
      target: app.name,
      detail: { deployment, from: from?.id },
    });
    return NextResponse.json({ deployment });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not start the deploy", 409);
  }
}
