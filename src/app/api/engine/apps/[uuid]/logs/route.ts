import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]/logs">) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const lines = Math.min(2000, Math.max(10, Number(request.nextUrl.searchParams.get("lines")) || 200));
  try {
    return NextResponse.json({ logs: await requireEngine().appLogs(uuid, lines) });
  } catch (error) {
    return engineFailure(error);
  }
}
