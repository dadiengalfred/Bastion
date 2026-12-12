import { CreateUserForm, UserTable, type UserView } from "@/components/security/UserManager";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { formatAgo } from "@/lib/format";
import { assignableRoles, canManage, ROLE_INFO, ROLES } from "@/lib/permissions";
import { listActiveSessions, requirePermission } from "@/lib/session";
import { listUsers } from "@/lib/users";

export default async function UsersPage() {
  const session = await requirePermission("users:manage");
  const actor = session.user;
  const sessionCounts = new Map<number, number>();
  for (const s of listActiveSessions(null)) sessionCounts.set(s.userId, (sessionCounts.get(s.userId) ?? 0) + 1);

  const users: UserView[] = listUsers().map((u) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    disabled: u.disabled,
    totpEnabled: u.totpEnabled,
    created: formatAgo(u.createdAt),
    self: u.id === actor.id,
    manageable: u.id !== actor.id && canManage(actor.role, u.role),
    sessions: sessionCounts.get(u.id) ?? 0,
  }));
  const roles = assignableRoles(actor.role);

  return (
    <div>
      <PageHeader title="Users" subtitle="Who can sign in to this panel, and what each person may do." />
      <div className="space-y-5">
        <Card>
          <CardTitle
            title={`${users.length} user${users.length === 1 ? "" : "s"}`}
            subtitle="Every change asks for your password and is written to the audit log."
          />
          <div className="mb-4">
            <CreateUserForm roles={roles} totp={actor.totpEnabled} />
          </div>
          <UserTable users={users} roles={roles} totp={actor.totpEnabled} />
        </Card>
        <Card>
          <CardTitle title="Roles" />
          <dl className="grid gap-3 sm:grid-cols-2">
            {ROLES.map((r) => (
              <div key={r} className="rounded-xl bg-frame p-3">
                <dt className="text-[14px] font-medium">{ROLE_INFO[r].label}</dt>
                <dd className="text-[13px] text-muted">{ROLE_INFO[r].description}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
