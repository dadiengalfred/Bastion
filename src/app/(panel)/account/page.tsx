import { AlertEmailCard, AlertPrefsForm } from "@/components/mail/MailForms";
import { ChangePasswordForm, TwoFactorCard } from "@/components/security/AccountForms";
import { SessionList } from "@/components/security/SessionList";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { formatAgo } from "@/lib/format";
import { ALERT_KEYS, ALERT_TYPES } from "@/lib/alertcore";
import { smtpSettings } from "@/lib/mail";
import { ROLE_INFO } from "@/lib/permissions";
import { listActiveSessions, requireSession } from "@/lib/session";
import { toSessionViews } from "@/lib/session-view";
import { unusedRecoveryCodes } from "@/lib/users";

export default async function AccountPage() {
  const session = await requireSession();
  const { user } = session;
  const sessions = toSessionViews(listActiveSessions(user.id), session);

  return (
    <div>
      <PageHeader title="Your account" subtitle="Sign-in settings and the devices signed in as you." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle title={user.username} subtitle={ROLE_INFO[user.role].description} action={<Badge tone="neutral">{ROLE_INFO[user.role].label}</Badge>} />
          <dl className="grid grid-cols-2 gap-3 text-[14px]">
            <div>
              <dt className="text-muted">Password changed</dt>
              <dd>{formatAgo(user.passwordChangedAt)}</dd>
            </div>
            <div>
              <dt className="text-muted">Two-factor</dt>
              <dd>{user.totpEnabled ? <Badge tone="good">On</Badge> : <Badge tone="bad">Off</Badge>}</dd>
            </div>
          </dl>
        </Card>
        <Card>
          <CardTitle title="Two-factor authentication" subtitle="A code from your phone at every sign-in." />
          <TwoFactorCard enabled={user.totpEnabled} recoveryLeft={user.totpEnabled ? unusedRecoveryCodes(user.id) : 0} />
        </Card>
        <Card>
          <CardTitle title="Alert email" subtitle="Where Bastion warns you about sign-ins, failed deploys and anything that stops." />
          <AlertEmailCard email={user.email} pending={user.emailPending} totp={user.totpEnabled} mailReady={smtpSettings() !== null} />
        </Card>
        <Card>
          <CardTitle title="What to email you about" />
          <AlertPrefsForm
            types={ALERT_KEYS.filter((t) => ALERT_TYPES[t].allowed(user.role))}
            prefs={user.alerts}
            disabled={!user.email}
          />
        </Card>
        <Card>
          <CardTitle title="Change password" subtitle="Signs out every other device." />
          <ChangePasswordForm totp={user.totpEnabled} />
        </Card>
        <Card>
          <CardTitle title="Where you're signed in" subtitle="Sign out anything you don't recognise." />
          <SessionList sessions={sessions} />
        </Card>
      </div>
    </div>
  );
}
