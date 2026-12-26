import "server-only";
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Writable } from "node:stream";
import { env } from "./env";
import {
  DETACHED_TTL_MS,
  IDLE_TTL_MS,
  MAX_TERMINALS_PER_USER,
  STEP_UP_TTL_MS,
  Scrollback,
  shellEnv,
  terminalCommand,
} from "./terminalcore";

export type TerminalEvent = { type: "output"; data: Buffer } | { type: "exit"; code: number | null };

type Terminal = {
  id: string;
  userId: number;
  target: string;
  label: string;
  createdAt: number;
  lastActivity: number;
  detachedAt: number | null;
  proc: ChildProcess;
  control: Writable | null;
  scrollback: Scrollback;
  listeners: Set<(e: TerminalEvent) => void>;
  exitCode: number | null | undefined;
};

export type TerminalInfo = {
  id: string;
  target: string;
  label: string;
  createdAt: number;
  running: boolean;
};

type Registry = { terminals: Map<string, Terminal>; stepUps: Map<string, number>; sweeper: NodeJS.Timeout | null };

// The dev server reloads modules; keeping the registry on globalThis stops it orphaning shells.
const g = globalThis as typeof globalThis & { __bastionTerminals?: Registry };
const registry: Registry = (g.__bastionTerminals ??= { terminals: new Map(), stepUps: new Map(), sweeper: null });

function sweep(now = Date.now()) {
  for (const t of registry.terminals.values()) {
    const detachedTooLong = t.detachedAt !== null && now - t.detachedAt > DETACHED_TTL_MS;
    const idleTooLong = now - t.lastActivity > IDLE_TTL_MS;
    if (detachedTooLong || idleTooLong) closeTerminal(t.id);
  }
  for (const [sessionId, until] of registry.stepUps) if (until < now) registry.stepUps.delete(sessionId);
  if (registry.terminals.size === 0 && registry.sweeper) {
    clearInterval(registry.sweeper);
    registry.sweeper = null;
  }
}

function info(t: Terminal): TerminalInfo {
  return { id: t.id, target: t.target, label: t.label, createdAt: t.createdAt, running: t.exitCode === undefined };
}

export function hasRecentStepUp(sessionId: string, now = Date.now()): boolean {
  return (registry.stepUps.get(sessionId) ?? 0) > now;
}

export function rememberStepUp(sessionId: string, now = Date.now()): void {
  registry.stepUps.set(sessionId, now + STEP_UP_TTL_MS);
}

export function listTerminals(userId: number): TerminalInfo[] {
  return [...registry.terminals.values()].filter((t) => t.userId === userId).map(info);
}

export function countTerminals(userId: number): number {
  return [...registry.terminals.values()].filter((t) => t.userId === userId && t.exitCode === undefined).length;
}

export function openTerminal(opts: {
  userId: number;
  target: string;
  label: string;
  cols: number;
  rows: number;
  /** Overrides the command for the target, e.g. an SSH login. */
  command?: string[];
  /** Runs once the terminal has ended (or failed to start). */
  cleanup?: () => void;
}): TerminalInfo {
  if (countTerminals(opts.userId) >= MAX_TERMINALS_PER_USER) {
    opts.cleanup?.();
    throw new Error(`You can have ${MAX_TERMINALS_PER_USER} terminals open at once. Close one first.`);
  }
  const helper = path.join(process.cwd(), "bin", "ptyhost.py");
  const env: Record<string, string> = { ...shellEnv(process.env), PTY_ROWS: String(opts.rows), PTY_COLS: String(opts.cols), PTY_CONTROL_FD: "3" };
  const proc: ChildProcess = spawn("python3", ["-I", helper, ...(opts.command ?? terminalCommand(opts.target))], {
    cwd: env.HOME && opts.target === "host" ? env.HOME : os.tmpdir(),
    env: env as NodeJS.ProcessEnv,
    stdio: ["pipe", "pipe", "pipe", "pipe"],
  });
  const now = Date.now();
  const t: Terminal = {
    id: randomBytes(12).toString("base64url"),
    userId: opts.userId,
    target: opts.target,
    label: opts.label,
    createdAt: now,
    lastActivity: now,
    detachedAt: now,
    proc,
    control: (proc.stdio[3] as Writable | null) ?? null,
    scrollback: new Scrollback(),
    listeners: new Set(),
    exitCode: undefined,
  };
  const emit = (e: TerminalEvent) => {
    for (const listener of t.listeners) listener(e);
  };
  const onOutput = (chunk: Buffer) => {
    t.lastActivity = Date.now();
    t.scrollback.push(chunk);
    emit({ type: "output", data: chunk });
  };
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    opts.cleanup?.();
  };
  proc.stdout?.on("data", onOutput);
  // The helper only writes to stderr when it can't start the command; show it in the terminal.
  proc.stderr?.on("data", onOutput);
  proc.stdin?.on("error", () => {});
  t.control?.on("error", () => {});
  proc.on("error", (err: Error) => {
    cleanup();
    onOutput(Buffer.from(`\r\nCouldn't start the terminal: ${err.message}\r\n`));
  });
  proc.on("exit", (code: number | null) => {
    cleanup();
    t.exitCode = code;
    emit({ type: "exit", code });
    // Keep the finished terminal briefly so the page can show how it ended, then drop it.
    setTimeout(() => registry.terminals.delete(t.id), 60_000).unref();
  });

  registry.terminals.set(t.id, t);
  registry.sweeper ??= setInterval(sweep, 30_000);
  registry.sweeper.unref();
  return info(t);
}

function owned(id: string, userId: number): Terminal | null {
  const t = registry.terminals.get(id);
  return t && t.userId === userId ? t : null;
}

export function terminalInfo(id: string, userId: number): TerminalInfo | null {
  const t = owned(id, userId);
  return t ? info(t) : null;
}

export function writeTerminal(id: string, userId: number, data: string): boolean {
  const t = owned(id, userId);
  if (!t || t.exitCode !== undefined || !t.proc.stdin) return false;
  t.lastActivity = Date.now();
  t.proc.stdin.write(data);
  return true;
}

export function resizeTerminal(id: string, userId: number, cols: number, rows: number): boolean {
  const t = owned(id, userId);
  if (!t || t.exitCode !== undefined || !t.control) return false;
  t.control.write(`${rows} ${cols}\n`);
  return true;
}

export function closeTerminal(id: string, userId?: number): TerminalInfo | null {
  const t = userId === undefined ? (registry.terminals.get(id) ?? null) : owned(id, userId);
  if (!t) return null;
  if (t.exitCode === undefined) {
    t.proc.kill("SIGTERM");
    // A shell that ignores the hang-up still goes.
    setTimeout(() => {
      if (t.exitCode === undefined) t.proc.kill("SIGKILL");
    }, 3000).unref();
  }
  registry.terminals.delete(t.id);
  return info(t);
}

/** Replays what the screen held so far, then streams new output until `detach` is called. */
export function attachTerminal(
  id: string,
  userId: number,
  listener: (e: TerminalEvent) => void,
): { detach: () => void } | null {
  const t = owned(id, userId);
  if (!t) return null;
  const replay = t.scrollback.read();
  if (replay.length > 0) listener({ type: "output", data: replay });
  if (t.exitCode !== undefined) {
    listener({ type: "exit", code: t.exitCode });
    return { detach: () => {} };
  }
  t.listeners.add(listener);
  t.detachedAt = null;
  return {
    detach: () => {
      t.listeners.delete(listener);
      if (t.listeners.size === 0) t.detachedAt = Date.now();
    },
  };
}

/**
 * Writes a server's SSH key where only the panel can read it, for one login. SSH reads it while
 * connecting, so it's deleted shortly after, or when the terminal ends, whichever comes first.
 */
export function writeLoginKey(privateKey: string): { path: string; knownHosts: string; remove: () => void } {
  const dir = path.join(env().BASTION_DATA_DIR, "terminal-keys");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  // Keys left behind by a crash or restart.
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    try {
      if (Date.now() - statSync(file).mtimeMs > 60_000) rmSync(file, { force: true });
    } catch {}
  }
  const file = path.join(dir, randomBytes(12).toString("hex"));
  writeFileSync(file, privateKey.endsWith("\n") ? privateKey : `${privateKey}\n`, { mode: 0o600, flag: "wx" });
  const remove = () => rmSync(file, { force: true });
  setTimeout(remove, 30_000).unref();
  return { path: file, knownHosts: knownHostsFile(), remove };
}

/** Identities of the other servers, learned on each one's first login. */
export function knownHostsFile(): string {
  return path.join(env().BASTION_DATA_DIR, "terminal_known_hosts");
}
