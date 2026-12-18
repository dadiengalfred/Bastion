import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { env } from "@/lib/env";
import { newState, takePending } from "@/lib/sources";

/** Resumes an app that was created on GitHub but never installed. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/sources/github/install/[appId]">) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return NextResponse.redirect(new URL("/login?next=/sources", env().PANEL_ORIGIN));
  const appId = Number((await ctx.params).appId);
  const app = Number.isSafeInteger(appId) ? takePending(appId) : null;
  if (!app) return NextResponse.redirect(new URL("/sources", env().PANEL_ORIGIN));
  return NextResponse.redirect(`${app.html_url}/installations/new?state=${newState("install", String(app.id))}`);
}
