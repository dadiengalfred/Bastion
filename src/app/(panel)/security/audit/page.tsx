import Link from "next/link";
import { AuditTable } from "@/components/security/AuditTable";
import { Card, PageHeader } from "@/components/ui";
import { listAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/session";

const FILTERS = [
  { key: "", label: "Everything" },
  { key: "auth", label: "Sign-ins" },
  { key: "user", label: "Users" },
  { key: "account", label: "Account changes" },
  { key: "container", label: "Containers" },
  { key: "protection", label: "Protection" },
] as const;

const PAGE = 50;

export default async function AuditPage({ searchParams }: PageProps<"/security/audit">) {
  await requirePermission("audit:read");
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const filter = FILTERS.find((f) => f.key === one(params.type))?.key ?? "";
  const failedOnly = one(params.failed) === "1";
  const before = Number(one(params.before)) || undefined;
  const events = listAudit({ limit: PAGE, before, action: filter ? `${filter}.` : undefined, failedOnly });

  const href = (changes: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = { type: filter || undefined, failed: failedOnly ? "1" : undefined, ...changes };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    const s = q.toString();
    return `/security/audit${s ? `?${s}` : ""}`;
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-[13px] transition ${active ? "bg-ink text-white" : "bg-frame hover:bg-line"}`;

  return (
    <div>
      <PageHeader title="Audit log" subtitle="Every sign-in and every change made through this panel. Entries can't be edited." />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link key={f.key} href={href({ type: f.key || undefined, before: undefined })} className={chip(filter === f.key)}>
              {f.label}
            </Link>
          ))}
          <Link href={href({ failed: failedOnly ? undefined : "1", before: undefined })} className={chip(failedOnly)}>
            Failures only
          </Link>
        </div>
        <AuditTable events={events} />
        <div className="mt-4 flex justify-between text-[13px]">
          {before ? <Link href={href({ before: undefined })} className="font-medium hover:underline">Newest</Link> : <span />}
          {events.length === PAGE && (
            <Link href={href({ before: String(events[events.length - 1]?.id) })} className="font-medium hover:underline">
              Older entries
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
