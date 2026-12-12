import { ACTION_LABELS, type AuditEvent } from "@/lib/audit";
import { formatAgo, formatDateTime } from "@/lib/format";
import { Badge } from "../ui";

function describeDetail(e: AuditEvent): string | null {
  if (!e.detail) return null;
  const d = e.detail;
  if (e.action === "user.role_changed") return `${String(d.from)} → ${String(d.to)}`;
  if (e.action === "protection.changed") return `now: ${Array.isArray(d.after) ? d.after.join(", ") || "none" : ""}`;
  if (typeof d.mfa === "string") return d.mfa === "recovery" ? "with a recovery code" : "with 2FA";
  if (typeof d.signedOut === "number" && d.signedOut > 0) return `signed out ${d.signedOut} other session(s)`;
  if (typeof d.role === "string") return `role ${d.role}`;
  return null;
}

export function AuditTable({ events, compact = false }: { events: AuditEvent[]; compact?: boolean }) {
  if (events.length === 0) return <p className="py-6 text-center text-[14px] text-muted">Nothing recorded yet.</p>;
  const now = Date.now();
  return (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className="w-full text-left text-[13.5px]">
        <thead className="bg-frame text-[12.5px] text-muted">
          <tr>
            <th className="px-4 py-2.5 font-normal">When</th>
            <th className="px-4 py-2.5 font-normal">Who</th>
            <th className="px-4 py-2.5 font-normal">What</th>
            {!compact && <th className="px-4 py-2.5 font-normal">From</th>}
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const detail = describeDetail(e);
            return (
              <tr key={e.id} className="border-t border-line align-top">
                <td className="px-4 py-2.5 whitespace-nowrap text-muted" title={formatDateTime(e.at)}>
                  {compact ? formatAgo(e.at, now) : formatDateTime(e.at)}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">{e.username ?? <span className="text-muted">unknown</span>}</td>
                <td className="px-4 py-2.5">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {!e.ok && <Badge tone="bad">Failed</Badge>}
                    {ACTION_LABELS[e.action] ?? e.action}
                    {e.target && <span className="font-medium">{e.target}</span>}
                    {detail && <span className="text-muted">({detail})</span>}
                  </span>
                </td>
                {!compact && <td className="px-4 py-2.5 font-mono text-[12.5px] whitespace-nowrap text-muted">{e.ip}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
