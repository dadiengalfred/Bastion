import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { randomBytes } from "node:crypto";
import { listApps, parseEnvText } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { ENVIRONMENT, engineTarget, forgetServedHosts, hostTaken, requireEngine } from "@/lib/engine";
import { CreateService, engineFailure } from "@/lib/engineapi";
import { isRealGithubApp, toEngineDomains } from "@/lib/enginecore";
import { smtpConfig } from "@/lib/mail";
import { mailVars } from "@/lib/mailcore";
import { RESERVED_NAMES } from "@/lib/routes";
import { deployKeys } from "@/lib/sources";

export async function POST(request: NextRequest) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, CreateService);
  if ("error" in body) return body.error;
  const input = body.data;
  const parsed = parseEnvText(input.envText);
  if ("error" in parsed) return jsonError(parsed.error, 400);
  const vars = parsed.vars;
  // Laravel refuses to boot without a key; make one rather than ship the template's empty value.
  if (input.framework === "laravel" && !vars.APP_KEY) vars.APP_KEY = `base64:${randomBytes(32).toString("base64")}`;
  if (input.mail) {
    const smtp = smtpConfig();
    if (!smtp) return jsonError("Set up the server's email first (Email page), or untick it", 400);
    Object.assign(vars, mailVars(input.framework, smtp, Object.keys(vars)));
  }
  try {
    const e = requireEngine();
    if (RESERVED_NAMES.has(input.name) || input.name.startsWith("studio-")) return jsonError(`"${input.name}" is reserved for the panel`, 400);
    const apps = await e.applications();
    if (apps.some((a) => a.name === input.name) || listApps().some((a) => a.name === input.name)) {
      return jsonError(`A service called ${input.name} already exists`, 409);
    }
    const target = await engineTarget(input.server);
    const host = target.domain ? `${input.name}.${target.domain}` : null;
    if (host) {
      const taken = await hostTaken(host, null);
      if (taken) return jsonError(taken, 409);
    }
    const { projectUuid, serverUuid } = target;
    const common = {
      project_uuid: projectUuid,
      server_uuid: serverUuid,
      environment_name: ENVIRONMENT,
      name: input.name,
      ports_exposes: input.port,
      domains: host ? toEngineDomains([host], !target.local) : undefined,
      // Here Caddy in front does TLS and the http→https redirect; elsewhere that server's proxy does.
      is_force_https_enabled: !target.local,
      instant_deploy: false,
    };
    let created: { uuid: string };
    if (input.source === "git") {
      const git = {
        ...common,
        git_repository: input.repo,
        git_branch: input.branch,
        build_pack: input.buildPack,
        base_directory: input.baseDirectory ?? "/",
      };
      if (input.access === "github") {
        const app = (await e.githubApps()).find((a) => a.id === input.githubApp && isRealGithubApp(a) && a.installation_id);
        if (!app) return jsonError("That GitHub app isn't connected any more. Check the Git sources page.", 400);
        created = await e.createGithubService({ ...git, github_app_uuid: app.uuid });
      } else if (input.access === "key") {
        if (!(await deployKeys()).some((k) => k.uuid === input.deployKey)) {
          return jsonError("That deploy key doesn't exist any more. Check the Git sources page.", 400);
        }
        created = await e.createDeployKeyService({ ...git, private_key_uuid: input.deployKey });
      } else {
        created = await e.createGitApp({
          ...git,
          ...(input.access === "token" && input.gitToken
            ? { git_https_username: input.gitUsername || "x-access-token", git_https_password: input.gitToken }
            : {}),
        });
      }
    } else {
      created = await e.createImageApp({
        ...common,
        docker_registry_image_name: input.image.split(":")[0],
        docker_registry_image_tag: input.image.includes(":") ? input.image.split(":").slice(1).join(":") : "latest",
      });
    }
    forgetServedHosts();
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "app.created",
      target: input.name,
      detail: { engine: true, source: input.source, access: input.source === "git" ? input.access : null, envKeys: Object.keys(vars), mail: input.mail },
    });
    // The service exists from here on: a later failure must not look like nothing happened, or a
    // retry would only hit "already exists". The page shows what's missing and can deploy again.
    try {
      for (const [key, value] of Object.entries(vars)) await e.setEnv(created.uuid, key, value);
      const deploy = await e.deploy(created.uuid);
      return NextResponse.json({ uuid: created.uuid, deployment: deploy.deployments[0]?.deployment_uuid ?? null });
    } catch (error) {
      console.error("[engine] after create", error instanceof Error ? error.message : error);
      return NextResponse.json({ uuid: created.uuid, deployment: null });
    }
  } catch (error) {
    return engineFailure(error);
  }
}
