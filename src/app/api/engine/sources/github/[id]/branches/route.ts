import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { requireEngine } from "@/lib/engine";
import { isRealGithubApp } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";
import { OWNER_REPO } from "@/lib/sourcescore";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/sources/github/[id]/branches">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const id = Number((await ctx.params).id);
  const repo = request.nextUrl.searchParams.get("repo") ?? "";
  if (!Number.isSafeInteger(id) || !OWNER_REPO.test(repo)) return jsonError("Not found", 404);
  const [owner, name] = repo.split("/") as [string, string];
  try {
    if (!(await requireEngine().githubApps()).some((a) => a.id === id && isRealGithubApp(a))) return jsonError("Not found", 404);
    const { branches } = await requireEngine().githubBranches(id, owner, name);
    return NextResponse.json({ branches: branches.map((b) => b.name) });
  } catch (error) {
    return engineFailure(error);
  }
}
