import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { githubKeyName, isRealGithubApp } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";

/** Disconnects a GitHub app. The engine refuses while services still build from it. */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/sources/github/[id]">) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return g;
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id)) return jsonError("Not found", 404);
  try {
    const e = requireEngine();
    const app = (await e.githubApps()).find((a) => a.id === id && isRealGithubApp(a));
    if (!app) return jsonError("Not found", 404);
    await e.deleteGithubApp(id);
    if (app.app_id) {
      const key = (await e.keys()).find((k) => k.name === githubKeyName(app.app_id ?? 0));
      if (key) await e.deleteKey(key.uuid).catch(() => {});
    }
    audit({ actor: g.session.user, ip: g.ip, action: "source.github_removed", target: app.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
