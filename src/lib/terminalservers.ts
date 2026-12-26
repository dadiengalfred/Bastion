import "server-only";
import { engine, engineContext } from "./engine";
import type { EngineServer } from "./enginecore";

export type TerminalServer = { uuid: string; name: string; address: string; reachable: boolean | null };

function isRemote(server: EngineServer, localUuid: string | null): boolean {
  return server.uuid !== localUuid && !server.is_coolify_host;
}

/** Machines added under Servers. This one is left out: it already has "This server". */
export async function terminalServers(): Promise<TerminalServer[] | null> {
  const e = engine();
  if (!e) return [];
  try {
    const [servers, ctx] = await Promise.all([e.servers(), engineContext()]);
    return servers
      .filter((s) => isRemote(s, ctx.serverUuid))
      .map((s) => ({
        uuid: s.uuid,
        name: s.name,
        address: `${s.user ?? "root"}@${s.ip}${s.port && s.port !== 22 ? `:${s.port}` : ""}`,
        reachable: s.settings?.is_reachable ?? s.is_reachable ?? null,
      }));
  } catch {
    return null;
  }
}

/** The engine's record of a remote server, or null for this machine or one that's gone. */
export async function remoteServer(uuid: string): Promise<EngineServer | null> {
  const e = engine();
  if (!e) return null;
  const [server, ctx] = await Promise.all([e.server(uuid).catch(() => null), engineContext()]);
  return server && isRemote(server, ctx.serverUuid) ? server : null;
}
