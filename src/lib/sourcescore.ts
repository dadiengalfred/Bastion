// Pure pieces of Git sources: the GitHub App manifest, and which repository addresses each kind of
// access accepts. No I/O, so it's testable.

export const DEPLOY_KEY_PREFIX = "bastion-deploy-";

/** The app Bastion asks GitHub to create: read-only code access, push events to the panel. */
export function githubManifest(panelOrigin: string, name: string) {
  const base = panelOrigin.replace(/\/+$/, "");
  return {
    name,
    url: base,
    hook_attributes: { url: `${base}/api/engine/hooks/github`, active: true },
    redirect_url: `${base}/api/engine/sources/github/created`,
    setup_url: `${base}/api/engine/sources/github/installed`,
    setup_on_update: true,
    public: false,
    default_permissions: { contents: "read", metadata: "read" },
    default_events: ["push"],
  };
}

/** GitHub App names are global on GitHub, so each panel gets its own suffix. */
export function githubAppName(panelHost: string, suffix: string): string {
  const host = panelHost.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return `bastion-${host}`.slice(0, 26).replace(/-+$/, "") + `-${suffix}`;
}

export const OWNER_REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
export const SSH_REPO = /^(ssh:\/\/)?[A-Za-z0-9_.-]+@[A-Za-z0-9.-]+(:\d{1,5})?[:/][A-Za-z0-9_./~-]+$/;

export type Access = "public" | "token" | "github" | "key";

/** Null when the address fits the access; otherwise what to type instead. */
export function repoProblem(access: Access, repo: string): string | null {
  if (access === "github") return OWNER_REPO.test(repo) ? null : "Pick a repository from the list";
  if (access === "key") return SSH_REPO.test(repo) ? null : "Use the SSH address, like git@github.com:you/shop.git";
  try {
    const u = new URL(repo);
    return u.protocol === "https:" ? null : "Use the https:// link of the repository";
  } catch {
    return "Paste the repository's https:// link";
  }
}

/** The host a deploy key is added to, for the hint on the page. */
export function sshHost(repo: string): string | null {
  const m = /^(?:ssh:\/\/)?[^@]+@([A-Za-z0-9.-]+)/.exec(repo);
  return m?.[1] ?? null;
}
