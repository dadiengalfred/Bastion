import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { deployKeys } from "@/lib/sources";

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/sources/keys/[uuid]">) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  try {
    const key = (await deployKeys()).find((k) => k.uuid === uuid);
    if (!key) return jsonError("Not found", 404);
    await requireEngine().deleteKey(uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "source.key_deleted", target: key.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
