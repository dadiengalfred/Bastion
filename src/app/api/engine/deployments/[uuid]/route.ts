import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { parseDeployLog } from "@/lib/enginecore";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/deployments/[uuid]">) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  try {
    const d = await requireEngine().deployment(uuid);
    return NextResponse.json({ status: d.status, lines: parseDeployLog(d.logs) });
  } catch (error) {
    return engineFailure(error);
  }
}
