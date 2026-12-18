import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { audit } from "@/lib/audit";
import { dropPending, takePending } from "@/lib/sources";

/** Forgets an app that was created on GitHub but never installed. */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/sources/github/pending/[appId]">) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return g;
  const appId = Number((await ctx.params).appId);
  const app = Number.isSafeInteger(appId) ? takePending(appId) : null;
  if (app) {
    dropPending(app.id);
    audit({ actor: g.session.user, ip: g.ip, action: "source.github_forgotten", target: app.name });
  }
  return NextResponse.json({ ok: true });
}
