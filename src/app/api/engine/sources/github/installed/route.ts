import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { env } from "@/lib/env";
import { githubKeyName } from "@/lib/enginecore";
import { dropPending, takePending, takeState } from "@/lib/sources";

const go = (path: string) => NextResponse.redirect(new URL(path, env().PANEL_ORIGIN));

/** GitHub sends the browser here after the app is installed, or its repositories change. */
export async function GET(request: NextRequest) {
  const g = guard(request, "sources:manage");
  if (g instanceof NextResponse) return go("/login?next=/sources");
  const params = request.nextUrl.searchParams;
  const installation = Number(params.get("installation_id"));
  if (!Number.isSafeInteger(installation) || installation <= 0) return go("/sources");
  // A change to the chosen repositories comes without our state; nothing to register then.
  const appId = Number(takeState("install", params.get("state")));
  const app = Number.isSafeInteger(appId) && appId > 0 ? takePending(appId) : null;
  if (!app) return go("/sources?updated=1");
  const e = requireEngine();
  let keyUuid: string | null = null;
  try {
    keyUuid = (await e.createKey(githubKeyName(app.id), app.pem, `GitHub App ${app.name}`)).uuid;
    const created = await e.createGithubApp({
      name: app.name,
      organization: app.owner?.type === "Organization" ? app.owner.login : null,
      api_url: "https://api.github.com",
      html_url: "https://github.com",
      custom_user: "git",
      custom_port: 22,
      app_id: app.id,
      installation_id: installation,
      client_id: app.client_id,
      client_secret: app.client_secret,
      webhook_secret: app.webhook_secret ?? "",
      private_key_uuid: keyUuid,
    });
    dropPending(app.id);
    audit({ actor: g.session.user, ip: g.ip, action: "source.github_connected", target: app.name, detail: { engineId: created.id } });
    return go("/sources?connected=1");
  } catch (error) {
    if (keyUuid) await e.deleteKey(keyUuid).catch(() => {});
    const msg = error instanceof Error ? error.message : "Couldn't register the app";
    return go(`/sources?error=${encodeURIComponent(msg)}`);
  }
}
