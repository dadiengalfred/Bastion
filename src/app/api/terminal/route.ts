import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { promisify } from "node:util";
import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { listContainers } from "@/lib/docker";
import { requireEngine } from "@/lib/engine";
import { hasRecentStepUp, listTerminals, openTerminal, rememberStepUp, writeLoginKey } from "@/lib/terminal";
import { knownHostsName, OpenTerminal, SshTarget, sshCommand } from "@/lib/terminalcore";
import { remoteServer } from "@/lib/terminalservers";

export async function GET(request: NextRequest) {
  const g = guard(request, "terminal:open");
  if (g instanceof NextResponse) return g;
  return NextResponse.json({ terminals: listTerminals(g.session.user.id), confirmed: hasRecentStepUp(g.session.id) });
}

/** Opens a shell. The password is asked again, then remembered for a few minutes. */
export async function POST(request: NextRequest) {
  const g = guard(request, "terminal:open");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, OpenTerminal);
  if ("error" in body) return body.error;
  const { target, cols, rows } = body.data;

  if (!hasRecentStepUp(g.session.id)) {
    if (!body.data.confirmPassword) return jsonError("Confirm your password to open a terminal", 428);
    const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
    if (denied) return denied;
    rememberStepUp(g.session.id);
  }

  let label = `${os.userInfo().username}@${os.hostname()}`;
  let command: string[] | undefined;
  let cleanup: (() => void) | undefined;
  if (target.startsWith("server:")) {
    const server = await remoteServer(target.slice("server:".length));
    if (!server) return jsonError("That server isn't there any more", 404);
    const ssh = SshTarget.safeParse({ host: server.ip, user: server.user ?? "root", port: server.port ?? 22 });
    if (!ssh.success) return jsonError(ssh.error.issues[0]?.message ?? "The server's details look wrong", 409);
    if (!server.private_key_uuid) return jsonError(`${server.name} has no SSH key`, 409);
    const privateKey = await requireEngine()
      .privateKey(server.private_key_uuid)
      .catch(() => null);
    if (!privateKey) return jsonError(`Couldn't get the SSH key for ${server.name}`, 502);
    const key = writeLoginKey(privateKey);
    if (body.data.forgetIdentity && existsSync(key.knownHosts)) {
      await promisify(execFile)("ssh-keygen", ["-R", knownHostsName(ssh.data), "-f", key.knownHosts], { timeout: 10_000 }).catch(
        () => null,
      );
      audit({ actor: g.session.user, ip: g.ip, action: "terminal.identity_forgotten", target: server.name });
    }
    command = sshCommand(ssh.data, key.path, key.knownHosts);
    cleanup = key.remove;
    label = server.name;
  } else if (target !== "host") {
    const containers = await listContainers().catch(() => []);
    const container = containers.find((c) => c.id === target || c.id.startsWith(target));
    if (!container) return jsonError("That container isn't there any more", 404);
    if (container.state !== "running") return jsonError(`${container.name} isn't running`, 409);
    label = container.name;
  }

  try {
    const terminal = openTerminal({ userId: g.session.user.id, target, label, cols, rows, command, cleanup });
    audit({ actor: g.session.user, ip: g.ip, action: "terminal.opened", target: label });
    return NextResponse.json({ terminal });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Couldn't open the terminal", 429);
  }
}
