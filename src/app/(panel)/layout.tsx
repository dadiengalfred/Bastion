import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { engine } from "@/lib/engine";
import { can } from "@/lib/permissions";
import { smtpSettings } from "@/lib/mail";
import { securityPosture } from "@/lib/posture";
import { requireSession } from "@/lib/session";
import os from "node:os";

export default async function PanelLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();

  return (
    <div className="mx-auto max-w-[1400px] p-3 sm:p-6">
      <div className="rounded-[28px] bg-frame p-4 sm:p-5">
        {!session.user.totpEnabled && (
          <Link
            href="/setup-2fa"
            className="mb-4 flex items-center gap-3 rounded-2xl bg-bad px-4 py-3 text-[14px] font-medium text-white transition hover:opacity-95"
          >
            <ShieldAlert size={18} className="shrink-0" />
            <span className="flex-1">
              Your account isn't protected by two-factor authentication. Anyone with your password can sign in.
            </span>
            <span className="shrink-0 rounded-full bg-white/20 px-3 py-1 text-[13px]">Set up 2FA</span>
          </Link>
        )}
        <TopBar username={session.user.username} role={session.user.role} hostname={os.hostname()} />
        <div className="mt-6 grid gap-5 lg:grid-cols-[230px_1fr]">
          <aside className="lg:sticky lg:top-6 lg:self-start">
            <Sidebar
              canManageUsers={can(session.user.role, "users:manage")}
              canReadAudit={can(session.user.role, "audit:read")}
              canManageMail={can(session.user.role, "mail:manage")}
              showServers={engine() !== null && can(session.user.role, "servers:manage")}
              showNotifications={engine() !== null && can(session.user.role, "notifications:manage")}
              showSources={engine() !== null && can(session.user.role, "sources:manage")}
              showTerminal={can(session.user.role, "terminal:open")}
              mailDot={smtpSettings() ? undefined : "warn"}
              securityDot={securityPosture(session.user).tone}
            />
          </aside>
          <main className="min-w-0 pb-4">{children}</main>
        </div>
      </div>
    </div>
  );
}
