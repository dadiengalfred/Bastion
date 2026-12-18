import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { deployKeys } from "@/lib/sources";
import { DEPLOY_KEY_PREFIX } from "@/lib/sourcescore";
import { generateSshKey } from "@/lib/sshkey";

const Body = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{0,38}$/, "Use lowercase letters, numbers and dashes"),
});

/** Makes a key pair; only the public half is ever shown, to add to the repository. */
export async function POST(request: NextRequest) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    if ((await deployKeys()).some((k) => k.name === body.data.name)) return jsonError("A key with that name already exists", 409);
    const key = generateSshKey(`bastion-deploy-${body.data.name}`);
    const created = await requireEngine().createKey(`${DEPLOY_KEY_PREFIX}${body.data.name}`, key.privateKey, "Deploy key made by Bastion");
    audit({ actor: g.session.user, ip: g.ip, action: "source.key_created", target: body.data.name });
    return NextResponse.json({ uuid: created.uuid, publicKey: key.publicKey });
  } catch (error) {
    return engineFailure(error);
  }
}
