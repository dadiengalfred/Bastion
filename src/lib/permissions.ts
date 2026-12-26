// Roles and what each may do. Pure, so pages, routes and tests share one source of truth.
import { z } from "zod";

export const ROLES = ["owner", "admin", "operator", "viewer"] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  owner: { label: "Owner", description: "Everything, including other owners and protected services." },
  admin: { label: "Admin", description: "Deploys apps, creates databases, manages users below owner." },
  operator: { label: "Operator", description: "Day-to-day operations: restart and stop apps and containers." },
  viewer: { label: "Viewer", description: "Read-only access to the dashboards." },
};

const RANK: Record<Role, number> = { owner: 3, admin: 2, operator: 1, viewer: 0 };

export const ACTIONS = {
  "panel:view": "viewer",
  "containers:restart": "operator",
  "services:operate": "operator",
  "services:deploy": "admin",
  "databases:manage": "admin",
  "servers:manage": "admin",
  "notifications:manage": "admin",
  "sources:manage": "admin",
  "databases:query": "admin",
  "studio:open": "admin",
  "users:manage": "admin",
  "sessions:manage": "admin",
  "audit:read": "admin",
  "mail:manage": "admin",
  "protection:manage": "owner",
  "terminal:open": "owner",
} as const satisfies Record<string, Role>;

export type Action = keyof typeof ACTIONS;

export function can(role: Role, action: Action): boolean {
  return RANK[role] >= RANK[ACTIONS[action]];
}

/** An actor may only manage accounts strictly below them, except owners, who manage everyone. */
export function canManage(actor: Role, target: Role): boolean {
  if (actor === "owner") return true;
  return can(actor, "users:manage") && RANK[actor] > RANK[target];
}

/** Roles an actor may hand out. Only owners create owners. */
export function assignableRoles(actor: Role): Role[] {
  return ROLES.filter((r) => canManage(actor, r));
}
