import assert from "node:assert/strict";
import { test } from "node:test";
import { assignableRoles, can, canManage } from "../src/lib/permissions.ts";

test("roles grant actions by rank", () => {
  assert.equal(can("viewer", "panel:view"), true);
  assert.equal(can("viewer", "containers:restart"), false);
  assert.equal(can("operator", "containers:restart"), true);
  assert.equal(can("operator", "studio:open"), false);
  assert.equal(can("admin", "users:manage"), true);
  assert.equal(can("admin", "protection:manage"), false);
  assert.equal(can("owner", "protection:manage"), true);
});

test("admins manage only those below them; owners manage everyone", () => {
  assert.equal(canManage("admin", "operator"), true);
  assert.equal(canManage("admin", "admin"), false);
  assert.equal(canManage("admin", "owner"), false);
  assert.equal(canManage("operator", "viewer"), false);
  assert.equal(canManage("owner", "owner"), true);
  assert.deepEqual(assignableRoles("admin"), ["operator", "viewer"]);
  assert.deepEqual(assignableRoles("owner"), ["owner", "admin", "operator", "viewer"]);
});
