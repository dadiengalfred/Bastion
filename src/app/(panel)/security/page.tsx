import { CheckCircle2, ChevronRight, XCircle } from "lucide-react";
import Link from "next/link";
import { AuditTable } from "@/components/security/AuditTable";
import { ProtectionForm } from "@/components/security/ProtectionForm";
import { SessionList } from "@/components/security/SessionList";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { listAudit } from "@/lib/audit";
import { listContainers } from "@/lib/docker";
import { can } from "@/lib/permissions";
import { securityPosture } from "@/lib/posture";
import { listActiveSessions, requireSession } from "@/lib/session";
import { toSessionViews } from "@/lib/session-view";
import { protectedProjects } from "@/lib/settings";

function ScoreRing({ score, tone }: { score: number; tone: "good" | "warn" | "bad" }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const color = { good: "var(--color-good)", warn: "var(--color-warn)", bad: "var(--color-bad)" }[tone];
  return (
    <svg viewBox="0 0 120 120" className="size-36" role="img" aria-label={`Security score ${score} out of 100`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-frame)" strokeWidth="12" />
      <circle
        cx="60"
        cy="60"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={`${(score / 100) * c} ${c}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" textAnchor="middle" className="fill-ink text-[30px] font-medium">
        {score}
      </text>
      <text x="60" y="78" textAnchor="middle" className="fill-muted text-[11px]">
        out of 100
      </text>
    </svg>
  );
}

export default async function SecurityPage() {
  const session = await requireSession();
  const { user } = session;
  const posture = securityPosture(user);
  const seeAll = can(user.role, "sessions:manage");
  const sessions = toSessionViews(listActiveSessions(seeAll ? null : user.id), session);
  const events = can(user.role, "audit:read") ? listAudit({ limit: 8 }) : null;
  let projects: string[] = [];
  try {
    projects = [...new Set((await listContainers()).map((c) => c.project).filter((p): p is string => !!p))];
  } catch {
    // Docker unreachable: the protection list still shows what is stored.
  }
  const failing = posture.checks.filter((c) => !c.ok);

  return (
    <div>
      <PageHeader title="Security center" subtitle="How hard this server's panel is to break into, and who is using it." />
      <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
        <Card className="flex flex-col items-center text-center">
          <ScoreRing score={posture.score} tone={posture.tone} />
          <p className="mt-3 text-[17px] font-medium">
            {posture.tone === "good" ? "Locked down" : posture.tone === "warn" ? "Almost there" : "Needs attention"}
          </p>
          <p className="mt-1 text-[13px] text-muted">
            {failing.length === 0 ? "Every check passes." : `${failing.length} of ${posture.checks.length} checks need work.`}
          </p>
        </Card>
        <Card>
          <CardTitle title="Checklist" subtitle="Each item reads the live state of this panel." />
          <ul className="divide-y divide-line">
            {posture.checks.map((c) => (
              <li key={c.id} className="flex items-start gap-3 py-3">
                {c.ok ? (
                  <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-good" />
                ) : (
                  <XCircle size={18} className={`mt-0.5 shrink-0 ${c.severity === "high" ? "text-bad" : "text-warn"}`} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium">
                    {c.title}{" "}
                    {!c.ok && <Badge tone={c.severity === "high" ? "bad" : "warn"}>{c.severity}</Badge>}
                  </p>
                  <p className="text-[13px] text-muted">{c.detail}</p>
                </div>
                {!c.ok && c.fixHref && (
                  <Link href={c.fixHref} className="inline-flex shrink-0 items-center text-[13px] font-medium hover:underline">
                    Fix <ChevronRight size={14} />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="xl:col-span-2">
          <div id="protection" />
          <CardTitle
            title="Protected services"
            subtitle="Compose projects the panel will never stop or restart, whoever asks. Changing this needs your password."
          />
          <ProtectionForm
            projects={projects}
            protectedNow={protectedProjects()}
            editable={can(user.role, "protection:manage")}
            totp={user.totpEnabled}
          />
        </Card>
        <Card className="xl:col-span-2">
          <CardTitle
            title={seeAll ? "Everyone signed in" : "Where you're signed in"}
            subtitle="Sessions end after 2 hours idle or 12 hours in total."
          />
          <SessionList sessions={sessions} showUser={seeAll} />
        </Card>
        {events && (
          <Card className="xl:col-span-2">
            <CardTitle
              title="Recent activity"
              action={
                <Link href="/security/audit" className="text-[13px] font-medium hover:underline">
                  Full audit log
                </Link>
              }
            />
            <AuditTable events={events} compact />
          </Card>
        )}
      </div>
    </div>
  );
}
