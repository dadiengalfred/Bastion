// Pure parts of the browser terminal, shared by the routes and the tests.
import { z } from "zod";

export const MAX_TERMINALS_PER_USER = 6;
/** Output kept per terminal so a reload or a dropped connection can redraw the screen. */
export const SCROLLBACK_BYTES = 256 * 1024;
/** A terminal nobody is watching is closed after this long. */
export const DETACHED_TTL_MS = 15 * 60 * 1000;
/** A terminal with no keystrokes and no output is closed after this long. */
export const IDLE_TTL_MS = 2 * 60 * 60 * 1000;
/** How long one password confirmation lets the owner open more terminals. */
export const STEP_UP_TTL_MS = 15 * 60 * 1000;

const Size = { cols: z.number().int().min(2).max(1000), rows: z.number().int().min(2).max(500) };

export const OpenTerminal = z.object({
  // "host", a container id, or "server:<engine uuid>" for another machine reached over SSH.
  target: z.string().regex(/^(host|[a-f0-9]{12,64}|server:[a-z0-9]{8,64})$/, "Pick where to open the terminal"),
  ...Size,
  confirmPassword: z.string().max(200).optional(),
  code: z.string().max(20).optional(),
  /** For a rebuilt server: drop its old identity before logging in. */
  forgetIdentity: z.boolean().optional(),
});

export const TerminalInput = z.object({ data: z.string().min(1).max(64 * 1024) });
export const TerminalResize = z.object(Size);

/** Keeps the newest `limit` bytes of output. */
export class Scrollback {
  private chunks: Buffer[] = [];
  private size = 0;
  private readonly limit: number;
  constructor(limit = SCROLLBACK_BYTES) {
    this.limit = limit;
  }

  push(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.size += chunk.length;
    while (this.size > this.limit) {
      const first = this.chunks[0];
      if (!first) break;
      const excess = this.size - this.limit;
      if (first.length <= excess) {
        this.chunks.shift();
        this.size -= first.length;
      } else {
        this.chunks[0] = first.subarray(excess);
        this.size -= excess;
      }
    }
  }

  read(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

/** One server-sent event. Output is base64 so any byte survives the text framing. */
export function sseEvent(event: string, data: string): string {
  return `event: ${event}\ndata: ${data}\n\n`;
}

/**
 * The shell's environment. Built from scratch, never copied from the panel's own, which holds
 * the engine token and other secrets.
 */
export function shellEnv(from: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = {
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    LANG: from.LANG || "C.UTF-8",
    PATH: from.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  };
  for (const key of ["HOME", "USER", "LOGNAME", "SHELL", "DOCKER_CONFIG", "DOCKER_HOST", "TZ"]) {
    const value = from[key];
    if (value) env[key] = value;
  }
  return env;
}

/** The command a terminal runs: a login shell here, or the best shell inside a container. */
export function terminalCommand(target: string): string[] {
  if (target === "host") return ["bash", "-l"];
  return [
    "docker",
    "exec",
    "-it",
    "-e",
    "TERM=xterm-256color",
    target,
    "sh",
    "-c",
    "if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi",
  ];
}

/** What an SSH login needs, checked again here because it ends up on a command line. */
export const SshTarget = z.object({
  host: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/, "The server's address looks wrong"),
  user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/, "The server's user name looks wrong"),
  port: z.number().int().min(1).max(65535),
});
export type SshTarget = z.infer<typeof SshTarget>;

/**
 * An interactive SSH login with only the given key. A server's identity is learned on the first
 * login and checked on every later one, so a machine pretending to be it is refused.
 */
export function sshCommand(target: SshTarget, keyFile: string, knownHosts: string): string[] {
  return [
    "ssh",
    "-tt",
    "-F",
    "/dev/null",
    "-i",
    keyFile,
    "-p",
    String(target.port),
    "-o",
    "IdentitiesOnly=yes",
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    `UserKnownHostsFile=${knownHosts}`,
    "-o",
    "ConnectTimeout=15",
    "-o",
    "ServerAliveInterval=30",
    "--",
    `${target.user}@${target.host}`,
  ];
}

/** How a server is written in known_hosts: bare on port 22, "[host]:port" otherwise. */
export function knownHostsName(target: Pick<SshTarget, "host" | "port">): string {
  return target.port === 22 ? target.host : `[${target.host}]:${target.port}`;
}
