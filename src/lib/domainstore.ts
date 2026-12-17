import "server-only";
import { z } from "zod";
import { db } from "./db";
import { type AppRoutes, defaultDomain, type Redirect } from "./routes";

const DomainRow = z.object({
  id: z.number(),
  app_id: z.number(),
  hostname: z.string(),
  redirect_to: z.string().nullable(),
  status: z.enum(["pending", "misconfigured", "valid"]),
  message: z.string().nullable(),
  https: z.number(),
  checked_at: z.number().nullable(),
  verified_at: z.number().nullable(),
  created_at: z.number(),
  created_by: z.string(),
});

export type Domain = {
  id: number;
  appId: number;
  hostname: string;
  redirectTo: string | null;
  status: "pending" | "misconfigured" | "valid";
  message: string | null;
  https: boolean;
  checkedAt: number | null;
  /** Set the first time DNS pointed here. From then on the domain stays routed even if a later
   * check fails, so a DNS blip never takes a live site down. */
  verifiedAt: number | null;
  createdAt: number;
  createdBy: string;
};

function toDomain(r: z.infer<typeof DomainRow>): Domain {
  return {
    id: r.id,
    appId: r.app_id,
    hostname: r.hostname,
    redirectTo: r.redirect_to,
    status: r.status,
    message: r.message,
    https: r.https === 1,
    checkedAt: r.checked_at,
    verifiedAt: r.verified_at,
    createdAt: r.created_at,
    createdBy: r.created_by,
  };
}

export function listDomains(appId: number): Domain[] {
  return db()
    .prepare("SELECT * FROM domains WHERE app_id = ? ORDER BY id")
    .all(appId)
    .map((r) => toDomain(DomainRow.parse(r)));
}

export function allDomains(): Domain[] {
  return db()
    .prepare("SELECT * FROM domains ORDER BY id")
    .all()
    .map((r) => toDomain(DomainRow.parse(r)));
}

export function findDomain(hostname: string): Domain | null {
  const r = db().prepare("SELECT * FROM domains WHERE hostname = ?").get(hostname);
  return r ? toDomain(DomainRow.parse(r)) : null;
}

/** What Caddy should serve for an app: the primary address first, then every other verified one. */
export function appRoutes(app: { id: number; name: string; domain: string | null }): AppRoutes {
  const domains = listDomains(app.id).filter((d) => d.verifiedAt !== null);
  const builtIn = defaultDomain(app.name);
  const served = new Set<string>();
  if (app.domain) served.add(app.domain);
  if (builtIn) served.add(builtIn);
  for (const d of domains) if (!d.redirectTo) served.add(d.hostname);
  const redirects: Redirect[] = domains
    .filter((d) => d.redirectTo && served.has(d.redirectTo) && !served.has(d.hostname))
    .map((d) => ({ from: d.hostname, to: d.redirectTo ?? "" }));
  return { name: app.name, hosts: [...served], redirects };
}
