import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { isRealGithubApp } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/sources/github/[id]/repos">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id)) return jsonError("Not found", 404);
  try {
    if (!(await requireEngine().githubApps()).some((a) => a.id === id && isRealGithubApp(a))) return jsonError("Not found", 404);
    const { repositories } = await requireEngine().githubRepos(id);
    return NextResponse.json({
      repos: repositories.map((r) => ({ fullName: r.full_name, private: r.private ?? false, defaultBranch: r.default_branch ?? "main" })),
    });
  } catch (error) {
    return engineFailure(error);
  }
}
