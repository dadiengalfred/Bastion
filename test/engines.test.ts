import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_SPECS, ENGINES, isEngine, splitArgs } from "../src/lib/engines.ts";

const creds = { dbName: "shop", username: "shop_user", password: "s3cret" };

test("splitArgs keeps quoted words together", () => {
  assert.deepEqual(splitArgs(`SET greeting "hello world"`), ["SET", "greeting", "hello world"]);
  assert.deepEqual(splitArgs(`  GET   'a b'  `), ["GET", "a b"]);
  assert.deepEqual(splitArgs(`SET k ""`), ["SET", "k", ""]);
});

test("console input is passed as one argument, never through a shell", () => {
  for (const engine of ENGINES.filter((e) => e !== "redis")) {
    const { argv } = ENGINE_SPECS[engine].exec(creds, "SELECT 1; $(rm -rf /)");
    assert.equal(argv.at(-1), "SELECT 1; $(rm -rf /)", engine);
  }
});

test("MySQL-family passwords go through the environment, not argv", () => {
  for (const engine of ["mysql", "mariadb"] as const) {
    const { env, argv } = ENGINE_SPECS[engine].exec(creds, "SELECT 1");
    assert.equal(env.MYSQL_PWD, "s3cret");
    assert.ok(!argv.some((a) => a.includes("s3cret")), engine);
  }
});

test("every engine has a default version and a connection string", () => {
  for (const engine of ENGINES) {
    const spec = ENGINE_SPECS[engine];
    assert.ok(spec.versions.length > 0);
    assert.match(spec.image(spec.versions[0] ?? ""), /:/);
    assert.ok(spec.url(creds, "host", spec.port).includes("host"));
  }
  assert.equal(isEngine("postgres"), true);
  assert.equal(isEngine("oracle"), false);
});
