import { ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/Logo";
import { TwoFactorCard } from "@/components/security/AccountForms";
import { safeNext } from "@/lib/redirects";
import { requireSession } from "@/lib/session";

// Shown after every sign-in until 2FA is on. Skippable, so nobody is locked out, but a red bar
// keeps reminding on every page until it's done.
export default async function SetupTwoFactorPage({ searchParams }: PageProps<"/setup-2fa">) {
  const session = await requireSession();
  const { next } = await searchParams;
  const target = safeNext(typeof next === "string" ? next : undefined);
  if (session.user.totpEnabled) redirect(target);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-3xl bg-frame p-2">
        <div className="rounded-[20px] bg-card p-8">
          <div className="mb-6 flex items-center gap-3">
            <LogoMark size={36} />
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Protect your account</h1>
              <p className="text-sm text-muted">Signed in as {session.user.username}</p>
            </div>
          </div>
          <div className="mb-6 flex gap-3 rounded-2xl bg-bad-soft p-4 text-[14px] text-bad">
            <ShieldCheck size={20} className="mt-0.5 shrink-0" />
            <p>
              This panel controls your whole server. Turn on two-factor authentication so a leaked password isn't enough to
              get in. It takes about a minute with Google Authenticator or any authenticator app.
            </p>
          </div>
          <TwoFactorCard enabled={false} recoveryLeft={0} doneHref={target} />
          <a href={target} className="mt-6 block text-center text-[13px] text-muted hover:text-ink">
            Skip for now. You'll be reminded at every sign-in.
          </a>
        </div>
      </div>
    </main>
  );
}
