import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { refuseLocal } from "@/lib/serverapi";

const FREQUENCIES = { daily: "0 0 * * *", weekly: "0 0 * * 0", hourly: "0 * * * *" } as const;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run") }),
  z.object({
    action: z.literal("save"),
    frequency: z.enum(["hourly", "daily", "weekly"]),
    threshold: z.coerce.number().int().min(10).max(99),
    volumes: z.boolean().default(false),
  }),
]);

/** Prunes unused images and build cache on another server; volumes only when explicitly asked. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]/cleanup">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const refused = await refuseLocal(uuid);
    if (refused) return refused;
    const e = requireEngine();
    const server = await e.server(uuid);
    if (body.data.action === "run") {
      await e.runDockerCleanup(uuid);
    } else {
      await e.updateDockerCleanup(uuid, {
        docker_cleanup_frequency: FREQUENCIES[body.data.frequency],
        docker_cleanup_threshold: body.data.threshold,
        delete_unused_volumes: body.data.volumes,
      });
    }
    audit({ actor: g.session.user, ip: g.ip, action: `server.cleanup_${body.data.action}`, target: server.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
