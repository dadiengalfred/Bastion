import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { deleteApp, findApp, rerouteApp, UpdateApp, updateApp } from "@/lib/apps";
import { audit } from "@/lib/audit";

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/apps/[name]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, UpdateApp);
  if ("error" in body) return body.error;
  try {
    updateApp(app, body.data);
    const updated = findApp(app.name);
    if (updated && updated.domain !== app.domain) {
      try {
        await rerouteApp(updated);
      } catch (error) {
        // Keep the address that was working rather than leave the app unreachable.
        updateApp(updated, { ...body.data, domain: app.domain });
        throw error;
      }
    }
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not save", 400);
  }
  audit({ actor: g.session.user, ip: g.ip, action: "app.updated", target: app.name, detail: { domain: body.data.domain ?? null } });
  return NextResponse.json({ ok: true });
}

const DeleteBody = z.object({
  confirmName: z.string(),
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
});

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/apps/[name]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, DeleteBody);
  if ("error" in body) return body.error;
  if (body.data.confirmName !== app.name) return jsonError("Type the app name exactly to confirm", 400);
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  await deleteApp(app);
  audit({ actor: g.session.user, ip: g.ip, action: "app.deleted", target: app.name });
  return NextResponse.json({ ok: true });
}
