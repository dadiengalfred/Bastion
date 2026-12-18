import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createEngine,
  dbTypeOf,
  EngineError,
  fromEngineDomains,
  isEngineBackupPath,
  maskConnectionUrl,
  parseConnection,
  parseDeployLog,
  settingsToEngine,
  statusWord,
  toEngineDomains,
} from "../src/lib/enginecore.ts";

const TOKEN = "secret-token-0123456789abcdef";

function fake(status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}) {
  return async (url: string, init: RequestInit) => {
    seen.url = url;
    seen.init = init;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
}

test("sends the token, validates the reply and keeps extra fields", async () => {
  const seen: { url?: string; init?: RequestInit } = {};
  const e = createEngine({ baseUrl: "http://127.0.0.1:8100/api/v1/", token: TOKEN }, fake(200, [{ uuid: "a1", name: "shop", status: "running:healthy", extra: 1 }], seen));
  const apps = await e.applications();
  assert.equal(seen.url, "http://127.0.0.1:8100/api/v1/applications");
  assert.equal((seen.init?.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
  assert.equal(apps[0]?.name, "shop");
  assert.equal((apps[0] as Record<string, unknown>).extra, 1);
});

test("engine errors carry its message but never the token", async () => {
  const e = createEngine({ baseUrl: "http://x/api/v1", token: TOKEN }, fake(422, { message: "Bad branch" }));
  await assert.rejects(e.deploy("a1"), (err: unknown) => {
    assert.ok(err instanceof EngineError);
    assert.equal(err.status, 422);
    assert.match(err.message, /Bad branch/);
    assert.doesNotMatch(err.message, /secret-token/);
    return true;
  });
});

test("unexpected shapes and non-JSON are refused", async () => {
  await assert.rejects(createEngine({ baseUrl: "http://x", token: TOKEN }, fake(200, [{ name: "no uuid" }])).applications(), /unexpected shape/);
  await assert.rejects(createEngine({ baseUrl: "http://x", token: TOKEN }, fake(502, "<html>")).servers(), /isn't JSON/);
});

test("network failure says unreachable without leaking the request", async () => {
  const e = createEngine({ baseUrl: "http://x", token: TOKEN }, async () => {
    throw new Error(`connect ECONNREFUSED with Bearer ${TOKEN}`);
  });
  await assert.rejects(e.version(), (err: unknown) => err instanceof EngineError && /not reachable/.test(err.message) && !err.message.includes(TOKEN));
});

test("uuids are escaped into paths", async () => {
  const seen: { url?: string } = {};
  await createEngine({ baseUrl: "http://x", token: TOKEN }, fake(200, {}, seen)).restart("applications", "a/../b");
  assert.equal(seen.url, "http://x/applications/a%2F..%2Fb/restart");
});

test("status words", () => {
  assert.equal(statusWord("running:healthy"), "running");
  assert.equal(statusWord("running:unhealthy"), "unhealthy");
  assert.equal(statusWord("exited:unhealthy"), "stopped");
  assert.equal(statusWord("restarting"), "starting");
  assert.equal(statusWord(undefined), "unknown");
});

test("deploys are POSTed", async () => {
  const seen: { url?: string; init?: RequestInit } = {};
  await createEngine({ baseUrl: "http://x", token: TOKEN }, fake(200, { deployments: [{ deployment_uuid: "d1" }] }, seen)).deploy("a1", true);
  assert.equal(seen.init?.method, "POST");
  assert.equal(seen.url, "http://x/deploy?uuid=a1&force=true");
});

test("validation errors from the engine surface their first message", async () => {
  const e = createEngine({ baseUrl: "http://x", token: TOKEN }, fake(422, { message: "Validation failed.", errors: { git_branch: ["The branch is required."] } }));
  await assert.rejects(e.updateApp("a1", {}), /branch is required/);
});

test("deploy logs drop hidden plumbing and keep stderr marked", () => {
  const raw = JSON.stringify([
    { output: "Cloning", type: "stdout", timestamp: "t1", hidden: false },
    { output: "secret plumbing", type: "stdout", hidden: true },
    { output: "fatal: no branch\n", type: "stderr", timestamp: "t2", hidden: false, command: "git clone" },
    { output: "   ", type: "stdout", hidden: false },
  ]);
  assert.deepEqual(parseDeployLog(raw), [
    { at: "t1", text: "Cloning", stream: "out", command: false },
    { at: "t2", text: "fatal: no branch", stream: "err", command: true },
  ]);
  assert.deepEqual(parseDeployLog("not json"), []);
  assert.deepEqual(parseDeployLog(null), []);
});

test("addresses go to the engine as http and come back as bare hosts", () => {
  assert.equal(toEngineDomains(["shop.com", "www.shop.com"]), "http://shop.com,http://www.shop.com");
  assert.deepEqual(fromEngineDomains("http://Shop.com, https://www.shop.com:443/path"), ["shop.com", "www.shop.com"]);
  assert.deepEqual(fromEngineDomains(null), []);
});

test("an empty health check path switches the check off without sending the path", () => {
  assert.deepEqual(settingsToEngine({ healthCheckPath: "" }), { health_check_enabled: false });
  assert.deepEqual(settingsToEngine({ healthCheckPath: "/up" }), { health_check_path: "/up", health_check_enabled: true });
});

test("connection URLs split into the parts consoles and apps need", () => {
  assert.deepEqual(parseConnection("postgres://postgres:p%40ss@abc123:5432/shop", 5432), {
    host: "abc123",
    port: 5432,
    username: "postgres",
    password: "p@ss",
    dbName: "shop",
    url: "postgres://postgres:p%40ss@abc123:5432/shop",
  });
  // Redis URLs end in a database number, which isn't a name.
  assert.equal(parseConnection("redis://default:x@r1:6379/0", 6379)?.dbName, "");
  assert.equal(parseConnection("mongodb://root:x@m1/?directConnection=true", 27017)?.port, 27017);
  assert.equal(parseConnection("not a url", 1), null);
  assert.equal(parseConnection(null, 1), null);
});

test("passwords are masked in displayed URLs", () => {
  assert.equal(maskConnectionUrl("postgres://u:secret@h:5432/d"), "postgres://u:••••••@h:5432/d");
  assert.equal(maskConnectionUrl("redis://default:s3cr3t@h:6379/0"), "redis://default:••••••@h:6379/0");
});

test("only files in the engine's backup folders can be downloaded or restored", () => {
  assert.ok(isEngineBackupPath("/data/coolify/backups/databases/root-team-0/shop-abc/pg-dump-1.dmp"));
  assert.ok(!isEngineBackupPath("/etc/bastion/bastion.env"));
  assert.ok(!isEngineBackupPath("/data/coolify/backups/databases/root-team-0/../../../../etc/passwd"));
  assert.ok(!isEngineBackupPath("/data/coolify/backups/databases/a/b/c/d"));
});

test("engine database types map to the panel's types", () => {
  assert.equal(dbTypeOf({ database_type: "standalone-postgresql" }), "postgresql");
  assert.equal(dbTypeOf({ database_type: "standalone-dragonfly" }), "dragonfly");
  assert.equal(dbTypeOf({ database_type: "something-else" }), null);
});

test("a database that was just created reads as starting, not stopped", async () => {
  const { databaseWord } = await import("../src/lib/enginecore.ts");
  const now = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(databaseWord({ status: "exited", created_at: "2026-12-17T11:59:00Z" }, now), "starting");
  assert.equal(databaseWord({ status: "exited", created_at: "2026-12-17T11:00:00Z" }, now), "stopped");
  assert.equal(databaseWord({ status: "running:healthy", created_at: "2026-12-17T11:59:00Z" }, now), "running");
});

test("catalogue apps keep their internal port when given readable addresses", async () => {
  const { componentPort, planComponentHosts } = await import("../src/lib/enginecore.ts");
  assert.equal(componentPort("http://x.sslip.io:3001"), 3001);
  assert.equal(componentPort("http://x.sslip.io"), null);
  assert.deepEqual(
    planComponentHosts("wiki", "apps.example.com", [
      { uuid: "a", name: "outline", fqdn: "http://outline-1.ip.sslip.io", url: "http://outline-1.ip.sslip.io:3000" },
      { uuid: "b", name: "postgres", fqdn: null },
      { uuid: "c", name: "minio_console", fqdn: "http://m.ip.sslip.io", url: "http://m.ip.sslip.io:9001" },
    ]),
    [
      { uuid: "a", host: "wiki.apps.example.com", url: "http://wiki.apps.example.com:3000" },
      { uuid: "c", host: "wiki-minio-console.apps.example.com", url: "http://wiki-minio-console.apps.example.com:9001" },
    ],
  );
});

test("the catalogue parses the engine's templates and drops what it can't trust", async () => {
  const { parseCatalogue, catalogueName } = await import("../src/lib/enginecore.ts");
  assert.equal(catalogueName("uptime-kuma"), "Uptime Kuma");
  assert.equal(catalogueName("open-webui-ai"), "Open Webui AI");
  const list = parseCatalogue({
    "uptime-kuma": {
      slogan: " A monitoring tool. ",
      category: "Monitoring",
      tags: "['status', 'uptime']",
      logo: "svgs/uptime-kuma.svg",
      documentation: "https://github.com/louislam/uptime-kuma?utm_source=x",
    },
    "../etc": { slogan: "bad id" },
    weird: { slogan: "bad logo", logo: "svgs/../../secret", documentation: "javascript:alert(1)", category: "a,b" },
  });
  assert.deepEqual(list.map((e) => e.id), ["uptime-kuma", "weird"]);
  assert.deepEqual(list[0], {
    id: "uptime-kuma",
    name: "Uptime Kuma",
    slogan: "A monitoring tool.",
    category: "monitoring",
    tags: ["status", "uptime"],
    logo: "uptime-kuma.svg",
    docs: "https://github.com/louislam/uptime-kuma",
    outdated: false,
  });
  assert.equal(list[1].logo, null);
  assert.equal(list[1].docs, null);
  assert.equal(list[1].category, "a");
});

test("variables that point at other variables show the value they resolve to", async () => {
  const { resolveReference } = await import("../src/lib/enginecore.ts");
  const vars = new Map([
    ["SERVICE_PASSWORD_PG", "s3cret"],
    ["POSTGRES_PASSWORD", "$SERVICE_PASSWORD_PG"],
    ["LOOP_A", "$LOOP_B"],
    ["LOOP_B", "$LOOP_A"],
  ]);
  assert.equal(resolveReference("$SERVICE_PASSWORD_PG", vars), "s3cret");
  assert.equal(resolveReference("${POSTGRES_PASSWORD}", vars), "s3cret");
  assert.equal(resolveReference("$MISSING", vars), "$MISSING");
  assert.equal(resolveReference("pa$$word", vars), "pa$$word");
  assert.ok(["$LOOP_A", "$LOOP_B"].includes(resolveReference("$LOOP_A", vars)));
});

test("white-only logos are darkened; coloured ones are left alone", async () => {
  const { darkenWhiteSvg } = await import("../src/lib/enginecore.ts");
  assert.equal(darkenWhiteSvg('<svg><path fill="#fff" d="M0"/></svg>'), '<svg><path fill="#18181b" d="M0"/></svg>');
  assert.equal(darkenWhiteSvg('<svg><path style="fill:white" d="M0"/></svg>'), '<svg><path style="fill:#18181b" d="M0"/></svg>');
  const coloured = '<svg><path fill="#fff"/><path fill="#e11d48"/></svg>';
  assert.equal(darkenWhiteSvg(coloured), coloured);
  assert.equal(darkenWhiteSvg("<svg><path d='M0'/></svg>"), "<svg><path d='M0'/></svg>");
});

test("generated SSH keys are valid OpenSSH ed25519 keys whose halves match", async () => {
  const { generateSshKey } = await import("../src/lib/sshkey.ts");
  const { privateKey, publicKey } = generateSshKey("bastion@worker-1");
  assert.match(publicKey, /^ssh-ed25519 [A-Za-z0-9+/=]+ bastion@worker-1$/);
  assert.match(privateKey, /^-----BEGIN OPENSSH PRIVATE KEY-----\n[\s\S]+\n-----END OPENSSH PRIVATE KEY-----\n$/);
  const body = Buffer.from(privateKey.split("\n").slice(1, -2).join(""), "base64");
  assert.equal(body.subarray(0, 15).toString(), "openssh-key-v1\0");
  let at = 15;
  const next = () => {
    const len = body.readUInt32BE(at);
    const out = body.subarray(at + 4, at + 4 + len);
    at += 4 + len;
    return out;
  };
  assert.equal(next().toString(), "none");
  assert.equal(next().toString(), "none");
  assert.equal(next().length, 0);
  assert.equal(body.readUInt32BE(at), 1);
  at += 4;
  const publicBlob = next();
  assert.equal(publicBlob.toString("base64"), publicKey.split(" ")[1]);
  const secret = next();
  assert.equal(secret.length % 8, 0);
  assert.equal(secret.readUInt32BE(0), secret.readUInt32BE(4));
  // The private section ends with seed+public (64 bytes) whose second half is the public key.
  const pub = publicBlob.subarray(publicBlob.length - 32);
  const priv = secret.subarray(8 + 4 + 11 + 4 + 32 + 4, 8 + 4 + 11 + 4 + 32 + 4 + 64);
  assert.deepEqual(priv.subarray(32), pub);
});

test("addresses use http here and https on other servers", async () => {
  const { toEngineDomains, localEngineHosts, sslipDomain, planComponentHosts, serverOf } = await import("../src/lib/enginecore.ts");
  assert.equal(toEngineDomains(["a.example.com"]), "http://a.example.com");
  assert.equal(toEngineDomains(["a.example.com", "b.example.com"], true), "https://a.example.com,https://b.example.com");
  assert.deepEqual(localEngineHosts("http://a.example.com,https://b.example.com:443,http://c.example.com:3000"), ["a.example.com", "c.example.com"]);
  assert.equal(sslipDomain("203.0.113.7"), "203-0-113-7.sslip.io");
  assert.equal(sslipDomain("box.example.com"), null);
  assert.equal(
    planComponentHosts("wiki", "203-0-113-7.sslip.io", [{ uuid: "a", name: "app", fqdn: "x", url: "http://x:3000" }], true)[0]?.url,
    "https://wiki.203-0-113-7.sslip.io:3000",
  );
  assert.equal(serverOf({ destination: { server: { uuid: "srv1" } } }), "srv1");
  assert.equal(serverOf({ destination: null }), null);
  assert.equal(serverOf("nonsense"), null);
});

test("schedules accept presets and valid cron lines, and read as plain words", async () => {
  const { normaliseSchedule, describeSchedule } = await import("../src/lib/enginecore.ts");
  assert.equal(normaliseSchedule("daily"), "0 0 * * *");
  assert.equal(normaliseSchedule("@Hourly"), "0 * * * *");
  assert.equal(normaliseSchedule(" 0  3 * * * "), "0 3 * * *");
  assert.equal(normaliseSchedule("*/15 * * * *"), "*/15 * * * *");
  assert.equal(normaliseSchedule("0 9-17 * * 1-5"), "0 9-17 * * 1-5");
  for (const bad of ["", "0 3 * *", "61 * * * *", "0 24 * * *", "*/0 * * * *", "0 3 * * * *", "rm -rf /", "0 3 * * mon"]) {
    assert.equal(normaliseSchedule(bad), null, bad);
  }
  assert.equal(describeSchedule("daily"), "Every day at 00:00 UTC");
  assert.equal(describeSchedule("30 3 * * *"), "Every day at 03:30 UTC");
  assert.equal(describeSchedule("*/5 * * * *"), "Every 5 minutes");
  assert.equal(describeSchedule("0 * * * *"), "Every hour");
  assert.equal(describeSchedule("0 4 * * 1"), "Every Monday at 04:00 UTC");
  assert.equal(describeSchedule("0 0 1 * *"), "Monthly on day 1 at 00:00 UTC");
  assert.equal(describeSchedule("0 9-17 * * 1-5"), "0 9-17 * * 1-5");
});

test("notification settings never expose secrets and save only what was given", async () => {
  const { summarise, channelBody, missingSecret, emailFields, parseRecipients } = await import("../src/lib/notifycore.ts");
  const s = summarise("telegram", { telegram_enabled: true, telegram_token: "123:abc", telegram_chat_id: "", other: "x" });
  assert.deepEqual(s, { channel: "telegram", enabled: true, saved: { telegram_token: true, telegram_chat_id: false }, recipients: "" });
  assert.equal(JSON.stringify(s).includes("123:abc"), false);
  assert.equal(missingSecret("telegram", s.saved, {}), "Chat ID");
  assert.equal(missingSecret("telegram", s.saved, { telegram_chat_id: "-100" }), null);

  const body = channelBody("discord", { enabled: true, secrets: { discord_webhook_url: "  ", stray: "x" }, events: ["backup_failure"] });
  assert.equal(body.discord_enabled, true);
  assert.equal("discord_webhook_url" in body, false, "a blank secret keeps the saved one");
  assert.equal("stray" in body, false);
  assert.equal(body.backup_failure_discord_notifications, true);
  assert.equal(body.deployment_success_discord_notifications, false);
  assert.equal(body.traefik_outdated_discord_notifications, false);

  const mail = { host: "smtp.example.com", port: 465, security: "ssl" as const, username: "u", password: "p", fromEmail: "a@example.com", fromName: "" };
  const fields = emailFields(mail, ["x@example.com", "y@example.com"]);
  assert.equal(fields.smtp_encryption, "tls");
  assert.equal(fields.smtp_recipients, "x@example.com,y@example.com");
  assert.equal(fields.smtp_from_name, "Bastion");

  assert.deepEqual(parseRecipients("a@example.com, b@example.com;a@example.com"), ["a@example.com", "b@example.com"]);
  assert.equal(parseRecipients("not-an-address"), null);
  assert.equal(parseRecipients(""), null);
});

test("engine refusals on notification settings read plainly", async () => {
  const { readableRefusal } = await import("../src/lib/notifycore.ts");
  const engine =
    "The webhook_url points to a local or private address that is not allowed. Configure allowed internal targets: http://127.0.0.1:8100/settings/advanced#endpoint-section";
  assert.equal(readableRefusal("webhook", engine), "That address points at a private network. Use a public address.");
  assert.match(readableRefusal("email", "The SMTP host points to a local or private address that is not allowed."), /^The mail server on the Email page/);
  assert.equal(readableRefusal("discord", "The discord_webhook_url must be a valid URL."), "The Webhook URL must be a valid URL.");
  assert.equal(readableRefusal("slack", "Bad thing. Configure allowed internal targets: http://x"), "Bad thing.");
});

test("the GitHub app asks for read-only code access and sends pushes to the panel", async () => {
  const { githubManifest, githubAppName } = await import("../src/lib/sourcescore.ts");
  const m = githubManifest("https://panel.example.com/", "bastion-panel-abc123");
  assert.deepEqual(m.default_permissions, { contents: "read", metadata: "read" });
  assert.deepEqual(m.default_events, ["push"]);
  assert.equal(m.public, false);
  assert.equal(m.hook_attributes.url, "https://panel.example.com/api/engine/hooks/github");
  assert.equal(m.redirect_url, "https://panel.example.com/api/engine/sources/github/created");
  assert.equal(m.setup_url, "https://panel.example.com/api/engine/sources/github/installed");
  const name = githubAppName("panel.213-199-32-40.sslip.io", "a1b2c3");
  assert.match(name, /^bastion-[a-z0-9-]+-a1b2c3$/);
  assert.ok(name.length <= 34, "GitHub app names are limited to 34 characters");
});

test("each kind of access accepts only its own repository address", async () => {
  const { repoProblem, sshHost } = await import("../src/lib/sourcescore.ts");
  assert.equal(repoProblem("public", "https://github.com/you/shop"), null);
  assert.ok(repoProblem("public", "http://github.com/you/shop"));
  assert.ok(repoProblem("token", "git@github.com:you/shop.git"));
  assert.equal(repoProblem("github", "you/shop"), null);
  assert.ok(repoProblem("github", "https://github.com/you/shop"));
  assert.ok(repoProblem("github", "you/shop; rm -rf /"));
  assert.equal(repoProblem("key", "git@gitlab.com:you/shop.git"), null);
  assert.equal(repoProblem("key", "ssh://git@git.example.com:2222/you/shop.git"), null);
  assert.ok(repoProblem("key", "https://gitlab.com/you/shop"));
  assert.ok(repoProblem("key", "git@gitlab.com:you/shop.git && curl evil"));
  assert.equal(sshHost("git@gitlab.com:you/shop.git"), "gitlab.com");
});
