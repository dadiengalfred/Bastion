import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { findApp, linkMail, unlinkMail } from "@/lib/apps";
import { audit } from "@/lib/audit";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env/mail">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  try {
    const keys = linkMail(app);
    audit({ actor: g.session.user, ip: g.ip, action: "app.mail_linked", target: app.name });
    return NextResponse.json({ keys });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not connect email", 400);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env/mail">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const keys = unlinkMail(app);
  audit({ actor: g.session.user, ip: g.ip, action: "app.mail_unlinked", target: app.name });
  return NextResponse.json({ keys });
}
