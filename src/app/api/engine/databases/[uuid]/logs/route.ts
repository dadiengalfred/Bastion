import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/logs">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  try {
    return NextResponse.json({ logs: await requireEngine().databaseLogs((await ctx.params).uuid, 300) });
  } catch (error) {
    return engineFailure(error);
  }
}
