import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { knownHostsName, OpenTerminal, Scrollback, SshTarget, shellEnv, sseEvent, sshCommand, terminalCommand } from "../src/lib/terminalcore.ts";

test("scrollback keeps only the newest bytes", () => {
  const s = new Scrollback(10);
  s.push(Buffer.from("hello "));
  s.push(Buffer.from("world"));
  assert.equal(s.read().toString(), "hello world".slice(-10));
  s.push(Buffer.from("0123456789abcdef"));
  assert.equal(s.read().toString(), "6789abcdef");
});

test("the shell never inherits the panel's secrets", () => {
  const env = shellEnv({ PATH: "/bin", HOME: "/h", COOLIFY_API_TOKEN: "secret", SESSION_SECRET: "x" });
  assert.equal(env.PATH, "/bin");
  assert.equal(env.HOME, "/h");
  assert.equal(env.TERM, "xterm-256color");
  assert.equal(env.COOLIFY_API_TOKEN, undefined);
  assert.equal(env.SESSION_SECRET, undefined);
});

test("targets are this server or a container id, nothing else", () => {
  const ok = { cols: 80, rows: 24 };
  assert.ok(OpenTerminal.safeParse({ target: "host", ...ok }).success);
  assert.ok(OpenTerminal.safeParse({ target: "a".repeat(64), ...ok }).success);
  assert.ok(!OpenTerminal.safeParse({ target: "host; rm -rf /", ...ok }).success);
  assert.ok(!OpenTerminal.safeParse({ target: "--privileged", ...ok }).success);
  assert.ok(!OpenTerminal.safeParse({ target: "host", cols: 0, rows: 24 }).success);
  assert.deepEqual(terminalCommand("host"), ["bash", "-l"]);
  assert.equal(terminalCommand("abc123abc123")[5], "abc123abc123");
  assert.equal(sseEvent("output", "aGk="), "event: output\ndata: aGk=\n\n");
});

test("the pty helper runs a command in a real terminal and reports its size", async () => {
  const helper = path.join(import.meta.dirname, "..", "bin", "ptyhost.py");
  const proc: ChildProcess = spawn("python3", ["-I", helper, "sh", "-c", "stty size; test -t 0 && echo tty; exit 3"], {
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PTY_ROWS: "33", PTY_COLS: "101", NODE_ENV: "test" },
    stdio: ["pipe", "pipe", "pipe", "pipe"],
  });
  let out = "";
  proc.stdout?.on("data", (c: Buffer) => {
    out += c.toString();
  });
  const code = await new Promise<number | null>((resolve) => proc.on("exit", (c: number | null) => resolve(c)));
  assert.equal(code, 3);
  assert.match(out, /33 101/);
  assert.match(out, /tty/);
});

test("the pty helper resizes the terminal through its control pipe", async () => {
  const helper = path.join(import.meta.dirname, "..", "bin", "ptyhost.py");
  const proc: ChildProcess = spawn("python3", ["-I", helper, "sh", "-c", "sleep 0.5; stty size"], {
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PTY_ROWS: "24", PTY_COLS: "80", PTY_CONTROL_FD: "3", NODE_ENV: "test" },
    stdio: ["pipe", "pipe", "pipe", "pipe"],
  });
  let out = "";
  proc.stdout?.on("data", (c: Buffer) => {
    out += c.toString();
  });
  (proc.stdio[3] as NodeJS.WritableStream).write("41 123\n");
  await new Promise((resolve) => proc.on("exit", resolve));
  assert.match(out, /41 123/);
});

test("other servers are reached over SSH with only their own key", () => {
  const ok = { cols: 80, rows: 24 };
  assert.ok(OpenTerminal.safeParse({ target: "server:ab12cd34ef56gh78", ...ok }).success);
  assert.ok(!OpenTerminal.safeParse({ target: "server:../../etc", ...ok }).success);

  assert.ok(SshTarget.safeParse({ host: "203.0.113.9", user: "root", port: 22 }).success);
  assert.ok(SshTarget.safeParse({ host: "box.example.com", user: "deploy", port: 2222 }).success);
  // Anything that ssh could read as an option is refused.
  assert.ok(!SshTarget.safeParse({ host: "-oProxyCommand=touch /tmp/x", user: "root", port: 22 }).success);
  assert.ok(!SshTarget.safeParse({ host: "a b", user: "root", port: 22 }).success);
  assert.ok(!SshTarget.safeParse({ host: "box", user: "-l", port: 22 }).success);
  assert.ok(!SshTarget.safeParse({ host: "box", user: "root", port: 70000 }).success);

  const cmd = sshCommand({ host: "203.0.113.9", user: "deploy", port: 2222 }, "/k/key", "/k/known");
  assert.equal(cmd[0], "ssh");
  assert.deepEqual(cmd.slice(-2), ["--", "deploy@203.0.113.9"]);
  assert.ok(cmd.includes("StrictHostKeyChecking=accept-new"));
  assert.ok(cmd.includes("UserKnownHostsFile=/k/known"));
  assert.ok(cmd.includes("IdentitiesOnly=yes"));
  assert.equal(cmd[cmd.indexOf("-i") + 1], "/k/key");
  assert.equal(cmd[cmd.indexOf("-p") + 1], "2222");
  assert.equal(knownHostsName({ host: "203.0.113.9", port: 22 }), "203.0.113.9");
  assert.equal(knownHostsName({ host: "203.0.113.9", port: 2222 }), "[203.0.113.9]:2222");
});
