import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { findApp, parseEnvText, setEnv } from "@/lib/apps";
import { audit } from "@/lib/audit";

const Body = z.object({ text: z.string().max(100_000) });

// Replaces the whole set. Takes effect on the next deploy, like every other host does.
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const parsed = parseEnvText(body.data.text);
  if ("error" in parsed) return jsonError(parsed.error, 400);
  setEnv(app, parsed.vars);
  audit({
    actor: g.session.user,
    ip: g.ip,
    action: "app.env_updated",
    target: app.name,
    detail: { keys: Object.keys(parsed.vars) },
  });
  return NextResponse.json({ keys: Object.keys(parsed.vars) });
}
