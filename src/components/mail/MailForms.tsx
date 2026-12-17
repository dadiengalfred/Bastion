"use client";

import { Mail, MailCheck, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, FormError, formValues, inputClass, sendJson, StepUpFields, useFormAction } from "@/components/forms";
import { ALERT_TYPES, type AlertPrefs, type AlertType } from "@/lib/alertcore";
import { PROVIDERS, providerById, type Security } from "@/lib/mailcore";

export type SmtpView = {
  provider: string;
  host: string;
  port: number;
  security: Security;
  username: string;
  hasPassword: boolean;
  fromEmail: string;
  fromName: string;
} | null;

const SECURITY_LABEL: Record<Security, string> = {
  ssl: "SSL/TLS (usually port 465)",
  starttls: "STARTTLS (usually port 587)",
  none: "None (only for a server on this machine)",
};

/** Connects the server to an email provider. Saving sends a test first; nothing is saved if it fails. */
export function SmtpForm({ current, totp, defaultTestTo }: { current: SmtpView; totp: boolean; defaultTestTo: string }) {
  const router = useRouter();
  const [provider, setProvider] = useState(current?.provider ?? "resend");
  const preset = providerById(provider);
  const [host, setHost] = useState(current?.host ?? preset?.host ?? "");
  const [port, setPort] = useState(String(current?.port ?? preset?.port ?? 587));
  const [security, setSecurity] = useState<Security>(current?.security ?? preset?.security ?? "starttls");
  const [username, setUsername] = useState(current?.username ?? preset?.username ?? "");
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useFormAction();

  function pick(id: string) {
    setProvider(id);
    const p = providerById(id);
    if (!p || id === "custom") return;
    setHost(p.host);
    setPort(String(p.port));
    setSecurity(p.security);
    setUsername(p.username ?? "");
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDone(null);
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson<{ apps: string[] }>("/api/mail", "PUT", {
        provider,
        host,
        port: Number(port),
        security,
        username,
        password: v.password ?? "",
        fromEmail: v.fromEmail,
        fromName: v.fromName,
        testTo: v.testTo || undefined,
        confirmPassword: v.confirmPassword,
        code: v.code,
      }),
    );
    if (data) {
      setDone(
        `Saved${v.testTo ? ` and a test was sent to ${v.testTo}` : ""}.${
          data.apps.length ? ` Updated ${data.apps.join(", ")}: redeploy them to use the new settings.` : ""
        }`,
      );
      event.currentTarget?.reset();
      router.refresh();
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <Field label="Provider">
        <div className="flex flex-wrap gap-2">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => pick(p.id)}
              className={`rounded-full border px-3 py-1.5 text-[13px] transition ${
                provider === p.id ? "border-ink bg-ink text-white" : "border-line hover:bg-frame"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </Field>
      {preset && <p className="rounded-lg bg-frame px-3 py-2 text-[12.5px] text-muted">{preset.help}</p>}
      <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
        <Field label="SMTP host">
          <input value={host} onChange={(e) => setHost(e.target.value)} required className={inputClass} placeholder="smtp.example.com" />
        </Field>
        <Field label="Port">
          <input value={port} onChange={(e) => setPort(e.target.value)} required inputMode="numeric" className={inputClass} />
        </Field>
      </div>
      <Field label="Security">
        <select value={security} onChange={(e) => setSecurity(e.target.value as Security)} className={inputClass}>
          {(Object.keys(SECURITY_LABEL) as Security[]).map((s) => (
            <option key={s} value={s}>
              {SECURITY_LABEL[s]}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Password or API key" hint={current?.hasPassword ? "Leave empty to keep the saved one." : "Stored encrypted. Never shown again."}>
          <input name="password" type="password" autoComplete="new-password" className={inputClass} required={!current?.hasPassword} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Send from address" hint="Must be on a domain you verified with the provider.">
          <input name="fromEmail" type="email" defaultValue={current?.fromEmail ?? ""} required className={inputClass} placeholder="alerts@yourdomain.com" />
        </Field>
        <Field label="Send from name">
          <input name="fromName" defaultValue={current?.fromName ?? "Bastion"} className={inputClass} />
        </Field>
      </div>
      <Field label="Send a test to" hint="Settings are only saved if this test goes through. Leave empty to save without testing.">
        <input name="testTo" type="email" defaultValue={defaultTestTo} className={inputClass} placeholder="you@example.com" />
      </Field>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      {done && <p className="rounded-lg bg-good-soft px-3 py-2 text-[13px] text-good">{done}</p>}
      <Button type="submit" busy={busy}>
        <MailCheck size={15} /> {busy ? "Testing and saving…" : current ? "Test and save changes" : "Test and save"}
      </Button>
    </form>
  );
}

export function TestMailForm({ defaultTo }: { defaultTo: string }) {
  const [sent, setSent] = useState<string | null>(null);
  const { busy, error, run } = useFormAction();
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        setSent(null);
        const to = formValues(event.currentTarget).to ?? "";
        if (await run(() => sendJson("/api/mail/test", "POST", { to }))) setSent(to);
      }}
      className="space-y-3"
    >
      <div className="flex flex-wrap gap-2">
        <input name="to" type="email" required defaultValue={defaultTo} placeholder="you@example.com" className={`${inputClass} min-w-0 flex-1`} />
        <Button type="submit" tone="light" busy={busy}>
          <Send size={14} /> Send test
        </Button>
      </div>
      <FormError message={error} />
      {sent && <p className="text-[13px] text-good">Sent to {sent}. Check the inbox (and spam folder).</p>}
    </form>
  );
}

export function RemoveSmtpForm({ totp, linkedApps }: { totp: boolean; linkedApps: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();
  if (!open) {
    return (
      <Button type="button" tone="light" onClick={() => setOpen(true)}>
        Remove email settings
      </Button>
    );
  }
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        const v = formValues(event.currentTarget);
        if (await run(() => sendJson("/api/mail", "DELETE", { confirmPassword: v.confirmPassword, code: v.code }))) {
          setOpen(false);
          router.refresh();
        }
      }}
      className="space-y-3"
    >
      <p className="text-[13px] text-muted">
        Alerts stop{linkedApps ? `, and the mail keys are removed from ${linkedApps} connected ${linkedApps === 1 ? "app" : "apps"}` : ""}.
      </p>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" tone="danger" busy={busy}>
          Remove
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The user's own alert address: set it, prove it with a code, or remove it. */
export function AlertEmailCard({
  email,
  pending,
  totp,
  mailReady,
}: {
  email: string | null;
  pending: string | null;
  totp: boolean;
  mailReady: boolean;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<"idle" | "enter" | "code" | "remove">(pending ? "code" : "idle");
  const [target, setTarget] = useState(pending ?? "");
  const { busy, error, setError, run } = useFormAction();

  if (!mailReady) {
    return <p className="text-[13.5px] text-muted">The server can't send email yet. An admin can set it up under Email in the sidebar.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-xl bg-frame px-3.5 py-3 text-[14px]">
        <Mail size={16} className="text-muted" />
        <span className="flex-1">{email ?? "No alert email yet"}</span>
        {email && <span className="text-[12px] text-good">Verified</span>}
      </div>

      {stage === "idle" && (
        <div className="flex gap-2">
          <Button type="button" onClick={() => setStage("enter")}>
            {email ? "Change email" : "Add email"}
          </Button>
          {email && (
            <Button type="button" tone="light" onClick={() => setStage("remove")}>
              Remove
            </Button>
          )}
        </div>
      )}

      {stage === "enter" && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const v = formValues(event.currentTarget);
            const to = v.email ?? "";
            if (await run(() => sendJson("/api/account/email", "POST", { email: to, confirmPassword: v.confirmPassword, code: v.code }))) {
              setTarget(to);
              setStage("code");
            }
          }}
          className="space-y-3"
        >
          <Field label="Email address" hint="We'll send a 6-digit code there to make sure it's yours.">
            <input name="email" type="email" required className={inputClass} />
          </Field>
          <StepUpFields totp={totp} />
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" busy={busy}>
              Send code
            </Button>
            <Button type="button" tone="light" onClick={() => setStage("idle")}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {stage === "code" && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const code = formValues(event.currentTarget).emailCode ?? "";
            if (await run(() => sendJson("/api/account/email/confirm", "POST", { code }))) {
              setStage("idle");
              router.refresh();
            }
          }}
          className="space-y-3"
        >
          <Field label={`Code sent to ${target}`} hint="Valid for 15 minutes. Check the spam folder if it's not there.">
            <input name="emailCode" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${inputClass} font-mono tracking-[0.3em]`} />
          </Field>
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" busy={busy}>
              Confirm
            </Button>
            <Button
              type="button"
              tone="light"
              onClick={() => {
                setError(null);
                setStage("enter");
              }}
            >
              Use another address
            </Button>
          </div>
        </form>
      )}

      {stage === "remove" && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const v = formValues(event.currentTarget);
            if (await run(() => sendJson("/api/account/email", "DELETE", { confirmPassword: v.confirmPassword, code: v.code }))) {
              setStage("idle");
              router.refresh();
            }
          }}
          className="space-y-3"
        >
          <p className="text-[13px] text-muted">You'll stop getting alerts, including warnings about new sign-ins.</p>
          <StepUpFields totp={totp} />
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" tone="danger" busy={busy}>
              Remove email
            </Button>
            <Button type="button" tone="light" onClick={() => setStage("idle")}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Toggles for the alerts this user's role may receive. Saves on each change. */
export function AlertPrefsForm({ types, prefs, disabled }: { types: AlertType[]; prefs: AlertPrefs; disabled: boolean }) {
  const [state, setState] = useState<AlertPrefs>(prefs);
  const [saved, setSaved] = useState(false);
  const { error, run } = useFormAction();

  async function toggle(type: AlertType) {
    const next = { ...state, [type]: !(state[type] ?? ALERT_TYPES[type].defaultOn) };
    setState(next);
    setSaved(false);
    if (await run(() => sendJson("/api/account/alerts", "PUT", { alerts: next }))) setSaved(true);
  }

  return (
    <div className="space-y-2">
      {types.map((type) => {
        const on = state[type] ?? ALERT_TYPES[type].defaultOn;
        return (
          <label key={type} className={`flex items-start gap-3 rounded-xl px-3 py-2.5 ${disabled ? "opacity-60" : "hover:bg-frame"}`}>
            <input type="checkbox" checked={on} disabled={disabled} onChange={() => void toggle(type)} className="mt-1 size-4 accent-[#111]" />
            <span>
              <span className="block text-[14px]">{ALERT_TYPES[type].label}</span>
              <span className="block text-[12.5px] text-muted">{ALERT_TYPES[type].description}</span>
            </span>
          </label>
        );
      })}
      {disabled && <p className="text-[12.5px] text-muted">Add a verified email above to turn these on.</p>}
      <FormError message={error} />
      {saved && <p className="text-[12.5px] text-good">Saved.</p>}
    </div>
  );
}
