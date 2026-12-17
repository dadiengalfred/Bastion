import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { serverKeyName } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";
import { CreateServer } from "@/lib/serverapi";
import { generateSshKey } from "@/lib/sshkey";

/**
 * Registers another machine. Bastion makes a fresh SSH key for it; the user adds the public half to
 * the machine, then asks Bastion to connect and set it up.
 */
export async function POST(request: NextRequest) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, CreateServer);
  if ("error" in body) return body.error;
  const input = body.data;
  const e = requireEngine();
  let keyUuid: string | null = null;
  try {
    const servers = await e.servers();
    if (servers.some((s) => s.name.toLowerCase() === input.name.toLowerCase())) return jsonError(`A server called ${input.name} already exists`, 409);
    if (servers.some((s) => s.ip.toLowerCase() === input.ip)) return jsonError(`${input.ip} is already added`, 409);
    const key = generateSshKey(`bastion@${input.name.replace(/\s+/g, "-")}`);
    keyUuid = (await e.createKey(`bastion-new-${Date.now()}`, key.privateKey, `Bastion key for ${input.ip}`)).uuid;
    const created = await e.createServer({
      name: input.name,
      description: input.description ?? "",
      ip: input.ip,
      port: input.port,
      user: input.user,
      private_key_uuid: keyUuid,
      proxy_type: "traefik",
      instant_validate: false,
    });
    await e.renameKey(keyUuid, serverKeyName(created.uuid));
    audit({ actor: g.session.user, ip: g.ip, action: "server.added", target: input.name, detail: { address: input.ip, port: input.port, user: input.user } });
    return NextResponse.json({ uuid: created.uuid });
  } catch (error) {
    if (keyUuid) await e.deleteKey(keyUuid).catch(() => undefined);
    return engineFailure(error);
  }
}
