import { notFound } from "next/navigation";
import { ChannelList, EventChoices } from "@/components/engine/NotifyForms";
import { Card, CardTitle, ErrorNote, PageHeader } from "@/components/ui";
import { engine } from "@/lib/engine";
import { smtpSettings } from "@/lib/mail";
import { channelSummaries, chosenEvents } from "@/lib/notify";
import { can } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

export default async function NotificationsPage() {
  const session = await requireSession();
  if (!engine() || !can(session.user.role, "notifications:manage")) notFound();
  let channels: Awaited<ReturnType<typeof channelSummaries>> | null = null;
  let failed: string | null = null;
  try {
    channels = await channelSummaries();
  } catch (error) {
    failed = error instanceof Error ? error.message : "Couldn't reach the deployment engine";
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        subtitle="Where to hear about deploys, crashes, backups, scheduled tasks and servers. Your own sign-in and security emails are on your Account page."
      />
      {failed && <ErrorNote message={failed} />}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardTitle title="Where to send them" subtitle="Turn on as many as you like. Secrets stay on the server." />
          {channels && <ChannelList channels={channels} mailReady={smtpSettings() !== null} />}
        </Card>
        <Card>
          <CardTitle title="What to send" subtitle="Applies to every channel that's on." />
          <EventChoices chosen={chosenEvents()} />
        </Card>
      </div>
    </div>
  );
}
