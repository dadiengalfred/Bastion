import "server-only";
import { execFile, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";

export type RunResult = { code: number; stdout: string; stderr: string; timedOut: boolean };

/**
 * Runs a program with an argument array and no shell, so nothing a user typed is ever
 * interpreted as shell syntax. Output is capped to keep a runaway command from eating memory.
 */
export function run(
  file: string,
  args: string[],
  opts: { timeoutMs?: number; maxBytes?: number; env?: NodeJS.ProcessEnv; cwd?: string; input?: string } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      {
        timeout: opts.timeoutMs ?? 30_000,
        maxBuffer: opts.maxBytes ?? 512 * 1024,
        env: opts.env ?? process.env,
        cwd: opts.cwd,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        const err = error as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
        resolve({
          code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
          stdout: stdout ?? "",
          stderr: stderr ?? (err?.message || ""),
          timedOut: !!err?.killed,
        });
      },
    );
    if (opts.input !== undefined) {
      child.stdin?.end(opts.input);
    }
  });
}

/** Like `run`, but streams combined output into a log file; for builds that take minutes. */
export function runLogged(
  file: string,
  args: string[],
  logPath: string,
  opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv; cwd?: string } = {},
): Promise<number> {
  return new Promise((resolve) => {
    const log = createWriteStream(logPath, { flags: "a" });
    log.write(`$ ${file} ${args.map((a) => (a.includes(" ") ? JSON.stringify(a) : a)).join(" ")}\n`);
    const child = spawn(file, args, { env: opts.env ?? process.env, cwd: opts.cwd, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      log.write(`\nTimed out after ${Math.round((opts.timeoutMs ?? 0) / 1000)}s; stopping.\n`);
      child.kill("SIGKILL");
    }, opts.timeoutMs ?? 20 * 60_000);
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("close", (code) => {
      clearTimeout(timer);
      log.end(`\n`);
      resolve(code ?? 1);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      log.end(`\n${error.message}\n`);
      resolve(1);
    });
  });
}

export function docker(args: string[], opts: Parameters<typeof run>[2] = {}): Promise<RunResult> {
  return run("docker", args, opts);
}

/** Every container and volume the panel creates lives on this network and carries this label. */
export const NETWORK = "bastion";
export const MANAGED_LABEL = "dev.bastion.managed=true";

export async function ensureNetwork(): Promise<void> {
  const exists = await docker(["network", "inspect", NETWORK], { timeoutMs: 10_000 });
  if (exists.code === 0) return;
  const created = await docker(["network", "create", "--label", MANAGED_LABEL, NETWORK], { timeoutMs: 15_000 });
  if (created.code !== 0 && !created.stderr.includes("already exists")) {
    throw new Error(`Could not create the ${NETWORK} network: ${created.stderr.trim()}`);
  }
}

export type ContainerState = { running: boolean; status: string; health: string | null; startedAt: string | null };

export async function containerState(name: string): Promise<ContainerState | null> {
  const r = await docker(["inspect", "--format", "{{json .State}}", name], { timeoutMs: 10_000 });
  if (r.code !== 0) return null;
  try {
    const s = JSON.parse(r.stdout) as {
      Running?: boolean;
      Status?: string;
      StartedAt?: string;
      Health?: { Status?: string };
    };
    return {
      running: !!s.Running,
      status: s.Status ?? "unknown",
      health: s.Health?.Status ?? null,
      startedAt: s.StartedAt ?? null,
    };
  } catch {
    return null;
  }
}

/** A free localhost port in the given range that no managed container already holds. */
export async function freePort(from: number, to: number, taken: Set<number>): Promise<number> {
  const { createServer } = await import("node:net");
  for (let port = from; port <= to; port++) {
    if (taken.has(port)) continue;
    const ok = await new Promise<boolean>((resolve) => {
      const srv = createServer();
      srv.once("error", () => resolve(false));
      srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
    });
    if (ok) return port;
  }
  throw new Error("No free port left in the range");
}

export const NAME_RULE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
