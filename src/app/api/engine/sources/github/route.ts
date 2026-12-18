import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { newState } from "@/lib/sources";
import { githubAppName, githubManifest } from "@/lib/sourcescore";

const Body = z.object({
  organization: z
    .string()
    .trim()
    .max(39)
    .regex(/^([A-Za-z0-9](-?[A-Za-z0-9])*)?$/, "That isn't a GitHub organization name")
    .default(""),
});

/** Starts GitHub's app-from-manifest flow: the page posts this manifest to GitHub. */
export async function POST(request: NextRequest) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const origin = env().PANEL_ORIGIN;
  const name = githubAppName(new URL(origin).hostname, randomBytes(3).toString("hex"));
  const state = newState("create", body.data.organization);
  const org = body.data.organization;
  const action = org
    ? `https://github.com/organizations/${encodeURIComponent(org)}/settings/apps/new?state=${state}`
    : `https://github.com/settings/apps/new?state=${state}`;
  audit({ actor: g.session.user, ip: g.ip, action: "source.github_started", target: name, detail: { organization: org || null } });
  return NextResponse.json({ action, manifest: JSON.stringify(githubManifest(origin, name)) });
}
