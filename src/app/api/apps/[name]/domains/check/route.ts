import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { findApp } from "@/lib/apps";
import { checkApp } from "@/lib/domains";
import { hit } from "@/lib/rate-limit";

// The Domains card calls this every few seconds while something is still pending.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/domains/check">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  if (!hit(`domaincheck:${app.id}`, 20, 60_000)) return jsonError("Checking too often; wait a minute", 429);
  const all = new URL(request.url).searchParams.get("all") === "1";
  const domains = await checkApp(app, { all });
  return NextResponse.json({ pending: domains.some((d) => d.status !== "valid" || !d.https) });
}
