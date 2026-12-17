import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]/logs">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const component = request.nextUrl.searchParams.get("component") ?? "";
  try {
    const e = requireEngine();
    const service = await e.service(uuid);
    const app = service.applications?.find((c) => c.uuid === component);
    const db = service.databases?.find((c) => c.uuid === component);
    if (!app && !db) return jsonError("No such part of this app", 404);
    const logs = await e.serviceLogs(uuid, component, app ? "applications" : "databases", 300);
    return NextResponse.json({ logs });
  } catch (error) {
    if (error instanceof Error && /Container not found/i.test(error.message)) return NextResponse.json({ logs: "" });
    return engineFailure(error);
  }
}
