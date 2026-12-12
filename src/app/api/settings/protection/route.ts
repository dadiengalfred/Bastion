import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { ProjectList, protectedProjects, setProtectedProjects } from "@/lib/settings";

const Body = z.object({ projects: ProjectList, confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

export async function PUT(request: NextRequest) {
  const g = guard(request, "protection:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;

  const before = protectedProjects();
  setProtectedProjects(body.data.projects);
  audit({
    actor: g.session.user,
    ip: g.ip,
    action: "protection.changed",
    detail: { before, after: protectedProjects() },
  });
  return NextResponse.json({ projects: protectedProjects() });
}
