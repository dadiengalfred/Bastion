import assert from "node:assert/strict";
import { test } from "node:test";
import {
  databaseKeys,
  databaseVars,
  expandRefs,
  missingKeys,
  parseTemplate,
  productionEnv,
  readEnvTemplate,
} from "../src/lib/envtemplate.ts";

const LARAVEL_EXAMPLE = `APP_NAME=Laravel
APP_ENV=local
APP_KEY=
APP_DEBUG=true
APP_URL=http://localhost
LOG_LEVEL=debug
DB_CONNECTION=sqlite
# DB_HOST=127.0.0.1
MAIL_FROM_ADDRESS="hello@example.com"
MAIL_FROM_NAME="\${APP_NAME}"
not a line
1BAD=x
`;

test("parses a template leniently, keeping order and stripping quotes", () => {
  const entries = parseTemplate(LARAVEL_EXAMPLE);
  assert.deepEqual(entries.map(([k]) => k), [
    "APP_NAME", "APP_ENV", "APP_KEY", "APP_DEBUG", "APP_URL", "LOG_LEVEL", "DB_CONNECTION", "MAIL_FROM_ADDRESS", "MAIL_FROM_NAME",
  ]);
  assert.equal(new Map(entries).get("MAIL_FROM_ADDRESS"), "hello@example.com");
});

test("finds the first template file the repository has", () => {
  const files: Record<string, string> = { ".env.sample": "A=1" };
  const tree = { read: (p: string) => files[p] ?? null, has: (p: string) => p in files, list: () => [] };
  assert.deepEqual(readEnvTemplate(tree), { file: ".env.sample", entries: [["A", "1"]] });
  assert.equal(readEnvTemplate({ ...tree, read: () => null }), null);
});

test("Laravel's local defaults are made safe for production, and a committed key is never reused", () => {
  const out = new Map(productionEnv("laravel", [...parseTemplate(LARAVEL_EXAMPLE), ["APP_KEY", "base64:leaked"]], "https://shop.example.com"));
  assert.equal(out.get("APP_ENV"), "production");
  assert.equal(out.get("APP_DEBUG"), "false");
  assert.equal(out.get("APP_URL"), "https://shop.example.com");
  assert.equal(out.get("LOG_LEVEL"), "error");
  assert.equal(out.has("APP_KEY"), false);
});

test("missing keys skip what the platform provides", () => {
  const t = parseTemplate("APP_KEY=\nPORT=3000\nSTRIPE_KEY=\nDB_HOST=");
  assert.deepEqual(missingKeys(t, ["DB_HOST"], "laravel"), ["STRIPE_KEY"]);
  assert.deepEqual(missingKeys(null, [], null), []);
});

test("references to other variables resolve like dotenv", () => {
  assert.deepEqual(expandRefs({ APP_NAME: "Shop", MAIL_FROM_NAME: "${APP_NAME}", X: "${NOPE}" }), {
    APP_NAME: "Shop",
    MAIL_FROM_NAME: "Shop",
    X: "${NOPE}",
  });
});

test("a database link gives Laravel its DB_* keys and everyone else one URL", () => {
  const c = { dbName: "shop", username: "shop_user", password: "p@ss" };
  assert.deepEqual(databaseVars("laravel", "postgres", c, "bastion-db-shop", 5432, "postgresql://x"), {
    DB_CONNECTION: "pgsql",
    DB_HOST: "bastion-db-shop",
    DB_PORT: "5432",
    DB_DATABASE: "shop",
    DB_USERNAME: "shop_user",
    DB_PASSWORD: "p@ss",
  });
  assert.equal(databaseVars("laravel", "mariadb", c, "h", 3306, "u").DB_CONNECTION, "mariadb");
  assert.deepEqual(databaseKeys("laravel", "redis"), ["REDIS_HOST", "REDIS_PORT", "REDIS_PASSWORD"]);
  assert.deepEqual(databaseVars("nextjs", "postgres", c, "h", 5432, "postgresql://u"), { DATABASE_URL: "postgresql://u" });
  assert.deepEqual(databaseKeys("nextjs", "mongodb"), ["MONGODB_URI"]);
  assert.deepEqual(databaseKeys(null, "mysql", "PRIMARY_DB"), ["PRIMARY_DB"]);
});
