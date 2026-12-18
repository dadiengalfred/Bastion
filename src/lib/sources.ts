import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { requireEngine } from "./engine";
import { isRealGithubApp } from "./enginecore";
import { DEPLOY_KEY_PREFIX } from "./sourcescore";

const PURPOSE = "github-app-pending";
const STATE_TTL = 60 * 60_000;

function put(key: string, value: string) {
  db().prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}
function get(key: string): string | null {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}
function drop(key: string) {
  db().prepare("DELETE FROM settings WHERE key = ?").run(key);
}

/** A one-time token that ties GitHub's redirect back to a setup this panel started. */
export function newState(kind: "create" | "install", value: string): string {
  const rows = db().prepare("SELECT key, value FROM settings WHERE key LIKE 'gh_state:%'").all() as { key: string; value: string }[];
  for (const r of rows) {
    const at = Number((JSON.parse(r.value) as { at?: unknown }).at);
    if (!(Date.now() - at <= STATE_TTL)) drop(r.key);
  }
  const state = randomBytes(24).toString("base64url");
  put(`gh_state:${kind}:${state}`, JSON.stringify({ value, at: Date.now() }));
  return state;
}

export function takeState(kind: "create" | "install", state: string | null): string | null {
  if (!state || !/^[A-Za-z0-9_-]{20,64}$/.test(state)) return null;
  const key = `gh_state:${kind}:${state}`;
  const raw = get(key);
  if (!raw) return null;
  drop(key);
  const parsed = z.object({ value: z.string(), at: z.number() }).safeParse(JSON.parse(raw));
  if (!parsed.success || Date.now() - parsed.data.at > STATE_TTL) return null;
  return parsed.data.value;
}

const Converted = z.looseObject({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  client_id: z.string(),
  client_secret: z.string(),
  webhook_secret: z.string().nullable(),
  pem: z.string(),
  html_url: z.string(),
  owner: z.looseObject({ login: z.string(), type: z.string() }).nullable().optional(),
});
export type PendingApp = z.infer<typeof Converted>;

/** Swaps the code GitHub hands back for the new app's credentials. */
export async function convertManifest(code: string): Promise<PendingApp> {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(code)) throw new Error("GitHub sent back an invalid code");
  const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`GitHub refused to finish creating the app (${res.status}). Start again.`);
  return Converted.parse(await res.json());
}

/** Held until GitHub says where the app was installed; the engine needs that to register it. */
export function holdPending(app: PendingApp) {
  put(`gh_pending:${app.id}`, encrypt(JSON.stringify(app), PURPOSE));
}

export function takePending(appId: number): PendingApp | null {
  const raw = get(`gh_pending:${appId}`);
  if (!raw) return null;
  const parsed = Converted.safeParse(JSON.parse(decrypt(raw, PURPOSE)));
  return parsed.success ? parsed.data : null;
}

export function dropPending(appId: number) {
  drop(`gh_pending:${appId}`);
}

/** Apps created on GitHub but not installed yet, for the page. Names only. */
export function pendingApps(): { appId: number; name: string; installUrl: string }[] {
  const rows = db().prepare("SELECT key FROM settings WHERE key LIKE 'gh_pending:%'").all() as { key: string }[];
  const out: { appId: number; name: string; installUrl: string }[] = [];
  for (const r of rows) {
    const app = takePending(Number(r.key.slice("gh_pending:".length)));
    if (app) out.push({ appId: app.id, name: app.name, installUrl: `${app.html_url}/installations/new` });
  }
  return out;
}

export async function deployKeys() {
  const keys = await requireEngine().keys();
  return keys
    .filter((k) => k.name.startsWith(DEPLOY_KEY_PREFIX))
    .map((k) => ({ uuid: k.uuid, name: k.name.slice(DEPLOY_KEY_PREFIX.length), publicKey: k.publicKey }));
}

/** What the create form offers: connected GitHub apps and deploy keys, names only. */
export async function gitSources(): Promise<{ github: { id: number; name: string }[]; keys: { uuid: string; name: string }[] }> {
  try {
    const [apps, keys] = await Promise.all([requireEngine().githubApps(), deployKeys()]);
    return {
      github: apps.filter((a) => isRealGithubApp(a) && a.installation_id).map((a) => ({ id: a.id, name: a.organization || a.name })),
      keys: keys.map((k) => ({ uuid: k.uuid, name: k.name })),
    };
  } catch {
    return { github: [], keys: [] };
  }
}
