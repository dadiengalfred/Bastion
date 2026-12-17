import Link from "next/link";
import { RemoveSmtpForm, SmtpForm, TestMailForm } from "@/components/mail/MailForms";
import { Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { listApps } from "@/lib/apps";
import { formatAgo } from "@/lib/format";
import { smtpSettings } from "@/lib/mail";
import { providerById } from "@/lib/mailcore";
import { requirePermission } from "@/lib/session";
import { listUsers } from "@/lib/users";

export default async function EmailPage() {
  const session = await requirePermission("mail:manage");
  const smtp = smtpSettings();
  const linked = listApps().filter((a) => a.mailLinked);
  const withEmail = listUsers().filter((u) => u.email && !u.disabled).length;
  const me = session.user.email ?? "";

  return (
    <div>
      <PageHeader
        title="Email"
        subtitle="Connect an email provider once. Bastion uses it for alerts, and your apps can send through it (password resets, receipts)."
      />
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardTitle
            title={smtp ? "Email provider" : "Connect an email provider"}
            subtitle={
              smtp
                ? `Last changed ${formatAgo(smtp.updatedAt)} by ${smtp.updatedBy}.`
                : "Sending straight from a server's IP usually lands in spam, so Bastion sends through a provider. Most have a free tier."
            }
            action={smtp ? <Badge tone="good">Connected</Badge> : <Badge tone="warn">Not set up</Badge>}
          />
          <SmtpForm
            current={
              smtp
                ? {
                    provider: smtp.provider,
                    host: smtp.host,
                    port: smtp.port,
                    security: smtp.security,
                    username: smtp.username,
                    hasPassword: smtp.hasPassword,
                    fromEmail: smtp.fromEmail,
                    fromName: smtp.fromName,
                  }
                : null
            }
            totp={session.user.totpEnabled}
            defaultTestTo={me}
          />
        </Card>
        <div className="space-y-5">
          {smtp && (
            <Card>
              <CardTitle title="Status" />
              <dl className="grid grid-cols-2 gap-3 text-[14px]">
                <div>
                  <dt className="text-muted">Provider</dt>
                  <dd>{providerById(smtp.provider)?.label ?? smtp.provider}</dd>
                </div>
                <div>
                  <dt className="text-muted">Server</dt>
                  <dd className="font-mono text-[13px] break-all">
                    {smtp.host}:{smtp.port}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Sends from</dt>
                  <dd className="break-all">{smtp.fromEmail}</dd>
                </div>
                <div>
                  <dt className="text-muted">Users getting alerts</dt>
                  <dd>{withEmail}</dd>
                </div>
              </dl>
            </Card>
          )}
          {smtp && (
            <Card>
              <CardTitle title="Send a test" subtitle="Checks the saved settings end to end." />
              <TestMailForm defaultTo={me} />
            </Card>
          )}
          <Card>
            <CardTitle title="Apps sending through it" subtitle="Connect an app from its page, under Environment variables." />
            {linked.length ? (
              <ul className="divide-y divide-line">
                {linked.map((a) => (
                  <li key={a.id} className="py-2 text-[14px]">
                    <Link href={`/services/${a.name}`} className="hover:underline">
                      {a.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13.5px] text-muted">None yet.</p>
            )}
          </Card>
          <Card>
            <CardTitle title="Your alerts" subtitle="Each person picks their own alerts and address." />
            <p className="text-[13.5px] text-muted">
              {me ? `Yours go to ${me}. ` : "You haven't added an alert email yet. "}
              <Link href="/account" className="text-ink underline">
                Change it in your account
              </Link>
              .
            </p>
          </Card>
          {smtp && (
            <Card>
              <CardTitle title="Disconnect" />
              <RemoveSmtpForm totp={session.user.totpEnabled} linkedApps={linked.length} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
