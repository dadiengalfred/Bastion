import { redirect } from "next/navigation";
import { CatalogueBrowser } from "@/components/engine/CatalogueForms";
import { ErrorNote, PageHeader } from "@/components/ui";
import { catalogue } from "@/lib/catalogue";
import { deployTargets, engine } from "@/lib/engine";
import type { CatalogueEntry } from "@/lib/enginecore";
import { env } from "@/lib/env";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

export default async function CataloguePage() {
  const session = await requireSession();
  if (!can(session.user.role, "services:deploy") || !engine()) redirect("/services");
  let entries: CatalogueEntry[] = [];
  let error: string | null = null;
  try {
    entries = await catalogue();
  } catch (e) {
    error = e instanceof Error ? e.message : "Couldn't load the catalogue";
  }
  return (
    <div>
      <PageHeader title="App catalogue" subtitle="Ready-made open-source apps, installed and started in one click." />
      {error ? <ErrorNote message={error} /> : <CatalogueBrowser entries={entries} appsDomain={env().BASTION_APPS_DOMAIN ?? null} servers={await deployTargets()} />}
    </div>
  );
}
