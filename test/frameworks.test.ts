import assert from "node:assert/strict";
import { test } from "node:test";
import { detect, type Tree } from "../src/lib/frameworks.ts";

function tree(files: Record<string, string>): Tree {
  return {
    has: (p) => p in files || Object.keys(files).some((f) => f.startsWith(`${p}/`)),
    read: (p) => files[p] ?? null,
    list: (dir) => {
      const prefix = dir === "." ? "" : `${dir}/`;
      return [...new Set(Object.keys(files).filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length).split("/")[0] ?? ""))];
    },
  };
}
const pkg = (o: object) => JSON.stringify(o);

test("a repository's own Dockerfile wins, with its EXPOSE port", () => {
  const plan = detect(tree({ Dockerfile: "FROM x\nEXPOSE 5000", "package.json": pkg({ dependencies: { next: "15" } }) }));
  assert.equal(plan.framework, "dockerfile");
  assert.equal(plan.port, 5000);
  assert.equal(plan.dockerfile, null);
});

test("Next.js uses the lockfile's package manager", () => {
  const plan = detect(tree({ "package.json": pkg({ dependencies: { next: "15" } }), "pnpm-lock.yaml": "" }));
  assert.equal(plan.framework, "nextjs");
  assert.match(plan.dockerfile ?? "", /pnpm install/);
  assert.match(plan.dockerfile ?? "", /pnpm run build/);
});

test("Vite apps are built and served by nginx on port 80", () => {
  const plan = detect(tree({ "package.json": pkg({ scripts: { build: "vite build" }, devDependencies: { vite: "7" } }) }));
  assert.equal(plan.framework, "vite");
  assert.equal(plan.port, 80);
  assert.ok(plan.files?.["bastion-nginx.conf"]?.includes("try_files"));
  assert.doesNotMatch(plan.dockerfile ?? "", /\$uri/);
});

test("Laravel, Rust, Go, FastAPI, Hardhat, Foundry and plain HTML are recognised", () => {
  assert.equal(detect(tree({ artisan: "", "composer.json": "{}" })).framework, "laravel");
  const rust = detect(tree({ "Cargo.toml": '[package]\nname = "api-server"\nversion = "0.1.0"' }));
  assert.equal(rust.framework, "rust");
  assert.match(rust.dockerfile ?? "", /target\/release\/api-server/);
  assert.equal(detect(tree({ "go.mod": "module x" })).framework, "go");
  const fast = detect(tree({ "requirements.txt": "fastapi\n", "app/main.py": "app = FastAPI()" }));
  assert.equal(fast.framework, "fastapi");
  assert.match(fast.dockerfile ?? "", /uvicorn app\.main:app/);
  const hh = detect(tree({ "package.json": pkg({}), "hardhat.config.js": "", "scripts/deploy.js": "" }));
  assert.equal(hh.framework, "hardhat");
  assert.equal(hh.port, 8545);
  assert.match(hh.dockerfile ?? "", /scripts\/deploy\.js --network localhost/);
  assert.equal(detect(tree({ "foundry.toml": "" })).framework, "foundry");
  assert.equal(detect(tree({ "index.html": "<h1>hi</h1>" })).framework, "static");
});

test("custom commands replace the defaults", () => {
  const plan = detect(tree({ "package.json": pkg({ scripts: { start: "node a.js" } }) }), { start: "node dist/server.js" });
  assert.match(plan.dockerfile ?? "", /node dist\/server\.js/);
});

test("CodeIgniter 4 is served from public/ and CodeIgniter 3 from the root", () => {
  const ci4 = detect(
    tree({ spark: "", "composer.json": pkg({ require: { "codeigniter4/framework": "^4.6" } }), "public/index.php": "" }),
  );
  assert.equal(ci4.framework, "codeigniter");
  assert.equal(ci4.port, 80);
  assert.match(ci4.dockerfile ?? "", /APACHE_DOCUMENT_ROOT=\/var\/www\/html\/public/);
  assert.match(ci4.dockerfile ?? "", /php spark migrate/);
  assert.match(ci4.dockerfile ?? "", /variables_order/);
  const ci3 = detect(tree({ "index.php": "", "system/core/CodeIgniter.php": "", "application/config/config.php": "" }));
  assert.equal(ci3.framework, "codeigniter3");
  assert.match(ci3.dockerfile ?? "", /php:8\.2-apache/);
  assert.doesNotMatch(ci3.dockerfile ?? "", /APACHE_DOCUMENT_ROOT/);
  // A plain PHP site with composer is still plain PHP.
  assert.equal(detect(tree({ "composer.json": "{}", "index.php": "" })).framework, "php");
});

test("an unknown project gets a clear error", () => {
  assert.throws(() => detect(tree({ "README.md": "hi" })), /Couldn't tell what kind of project/);
});
