import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { findApp, mergeEnv, parseEnvText, removeEnvKey, setEnv } from "@/lib/apps";
import { audit } from "@/lib/audit";

const Body = z.object({ text: z.string().max(100_000) });
const Key = z.object({ key: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/) });

async function load(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return { error: g } as const;
  const app = findApp((await ctx.params).name);
  if (!app) return { error: jsonError("No such app", 404) } as const;
  return { g, app } as const;
}

// Replaces the whole set (after the values were revealed with step-up). Applies on the next deploy.
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env">) {
  const l = await load(request, ctx);
  if ("error" in l) return l.error;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const parsed = parseEnvText(body.data.text);
  if ("error" in parsed) return jsonError(parsed.error, 400);
  setEnv(l.app, parsed.vars);
  audit({ actor: l.g.session.user, ip: l.g.ip, action: "app.env_updated", target: l.app.name, detail: { keys: Object.keys(parsed.vars) } });
  return NextResponse.json({ keys: Object.keys(parsed.vars) });
}

// Adds or overwrites the pasted keys without revealing the others, so no step-up is needed.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env">) {
  const l = await load(request, ctx);
  if ("error" in l) return l.error;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const parsed = parseEnvText(body.data.text);
  if ("error" in parsed) return jsonError(parsed.error, 400);
  if (!Object.keys(parsed.vars).length) return jsonError("Add at least one KEY=value line", 400);
  try {
    const keys = mergeEnv(l.app, parsed.vars);
    audit({ actor: l.g.session.user, ip: l.g.ip, action: "app.env_updated", target: l.app.name, detail: { set: Object.keys(parsed.vars) } });
    return NextResponse.json({ keys });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Couldn't save", 400);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env">) {
  const l = await load(request, ctx);
  if ("error" in l) return l.error;
  const body = await parseBody(request, Key);
  if ("error" in body) return body.error;
  const keys = removeEnvKey(l.app, body.data.key);
  audit({ actor: l.g.session.user, ip: l.g.ip, action: "app.env_updated", target: l.app.name, detail: { removed: body.data.key } });
  return NextResponse.json({ keys });
}
