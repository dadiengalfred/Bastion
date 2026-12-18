import { notFound } from "next/navigation";
import { AddDeployKey, ConnectGithub, DeployKeyRow, GithubAppRow, PendingAppRow } from "@/components/engine/SourceForms";
import { Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { engine, requireEngine } from "@/lib/engine";
import { isRealGithubApp } from "@/lib/enginecore";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { deployKeys, pendingApps } from "@/lib/sources";

export default async function SourcesPage(props: PageProps<"/sources">) {
  const session = await requireSession();
  if (!engine() || !can(session.user.role, "sources:manage")) notFound();
  const query = await props.searchParams;
  const flash = typeof query.error === "string" ? query.error.slice(0, 300) : null;
  let failed: string | null = null;
  const [apps, keys] = await Promise.all([
    requireEngine()
      .githubApps()
      .then((a) => a.filter(isRealGithubApp))
      .catch((e: unknown) => {
        failed = e instanceof Error ? e.message : "Couldn't reach the deployment engine";
        return [];
      }),
    deployKeys().catch(() => []),
  ]);
  const pending = pendingApps();

  return (
    <div className="space-y-5">
      <PageHeader title="Git sources" subtitle="Connect private repositories once, then pick them when you create a service." />
      {flash && <ErrorNote message={flash} />}
      {failed && <ErrorNote message={failed} />}
      {query.connected && <p className="rounded-xl bg-[#e8f5e9] px-4 py-3 text-[13.5px] text-good">GitHub is connected. Pick its repositories when you create a service.</p>}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle
            title="GitHub"
            subtitle="Bastion creates a private GitHub app for you with read-only access to the repositories you choose. Pushes deploy automatically."
          />
          {(apps.length > 0 || pending.length > 0) && (
            <ul className="mb-4 divide-y divide-line rounded-xl border border-line">
              {apps.map((a) => (
                <GithubAppRow key={a.id} id={a.id} name={a.name} owner={a.organization || "Your account"} />
              ))}
              {pending.map((p) => (
                <PendingAppRow key={p.appId} appId={p.appId} name={p.name} />
              ))}
            </ul>
          )}
          <ConnectGithub />
        </Card>
        <Card>
          <CardTitle
            title="Deploy keys"
            subtitle="For GitLab, Bitbucket, Gitea or any Git server. Bastion makes the key; you add its public half to the repository."
          />
          {keys.length > 0 && (
            <ul className="mb-4 divide-y divide-line rounded-xl border border-line">
              {keys.map((k) => (
                <DeployKeyRow key={k.uuid} uuid={k.uuid} name={k.name} publicKey={k.publicKey ?? "(no public key)"} />
              ))}
            </ul>
          )}
          <AddDeployKey />
        </Card>
      </div>
    </div>
  );
}
