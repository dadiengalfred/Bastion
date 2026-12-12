import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { deploymentLog, findApp, findDeployment } from "@/lib/apps";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/deployments/[id]">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const { name, id } = await ctx.params;
  const app = findApp(name);
  const deployment = app ? findDeployment(app, Number(id)) : null;
  if (!deployment) return jsonError("No such deployment", 404);
  return NextResponse.json({ status: deployment.status, error: deployment.error, log: deploymentLog(deployment.id) });
}
