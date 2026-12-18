import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { convertManifest, holdPending, newState, takeState } from "@/lib/sources";

const back = (msg: string) => NextResponse.redirect(new URL(`/sources?error=${encodeURIComponent(msg)}`, env().PANEL_ORIGIN));

/** GitHub sends the browser here after the app is created on github.com. */
export async function GET(request: NextRequest) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return NextResponse.redirect(new URL("/login?next=/sources", env().PANEL_ORIGIN));
  const params = request.nextUrl.searchParams;
  if (takeState("create", params.get("state")) === null) return back("That setup link expired or wasn't started here. Start again.");
  try {
    const app = await convertManifest(params.get("code") ?? "");
    holdPending(app);
    audit({ actor: g.session.user, ip: g.ip, action: "source.github_created", target: app.name, detail: { appId: app.id } });
    const state = newState("install", String(app.id));
    return NextResponse.redirect(`${app.html_url}/installations/new?state=${state}`);
  } catch (error) {
    return back(error instanceof Error ? error.message : "Couldn't finish creating the app");
  }
}
