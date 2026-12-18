import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { sendTest } from "@/lib/notify";
import { type Channel, CHANNELS, EngineError } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";
import { env } from "@/lib/env";

const isChannel = (c: string): c is Channel => (CHANNELS as readonly string[]).includes(c);

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/notifications/[channel]/test">) {
  const g = guard(request, "notifications:manage");
  if (g instanceof NextResponse) return g;
  const { channel } = await ctx.params;
  if (!isChannel(channel)) return jsonError("Not found", 404);
  try {
    await sendTest(channel, new URL(env().PANEL_ORIGIN).host);
    audit({ actor: g.session.user, ip: g.ip, action: "notify.test", target: channel, ok: true });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof EngineError) return engineFailure(error);
    audit({ actor: g.session.user, ip: g.ip, action: "notify.test", target: channel, ok: false });
    return jsonError(error instanceof Error ? error.message : "The test didn't go through", 400);
  }
}
