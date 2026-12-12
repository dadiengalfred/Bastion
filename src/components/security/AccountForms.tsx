"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Button,
  Field,
  FormError,
  formValues,
  inputClass,
  RecoveryCodes,
  sendJson,
  StepUpFields,
  useFormAction,
} from "@/components/forms";

export function ChangePasswordForm({ totp }: { totp: boolean }) {
  const { busy, error, setError, run } = useFormAction();
  const [done, setDone] = useState<number | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const v = formValues(form);
    if (v.newPassword !== v.repeat) return setError("The new passwords don't match");
    const data = await run(() =>
      sendJson<{ signedOut: number }>("/api/account/password", "POST", {
        currentPassword: v.currentPassword,
        code: v.code,
        newPassword: v.newPassword,
      }),
    );
    if (data) {
      form.reset();
      setDone(data.signedOut);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label="Current password">
        <input name="currentPassword" type="password" autoComplete="current-password" required className={inputClass} />
      </Field>
      {totp && (
        <Field label="2FA code">
          <input name="code" autoComplete="one-time-code" inputMode="numeric" required className={inputClass} />
        </Field>
      )}
      <Field label="New password" hint="At least 12 characters. A short sentence is easiest to remember.">
        <input name="newPassword" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
      </Field>
      <Field label="New password again">
        <input name="repeat" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
      </Field>
      <FormError message={error} />
      {done !== null && (
        <p className="rounded-lg bg-good-soft px-3 py-2 text-[13px] text-good">
          Password changed.{done > 0 ? ` Signed out ${done} other session${done === 1 ? "" : "s"}.` : ""}
        </p>
      )}
      <Button type="submit" busy={busy}>
        {busy ? "Saving…" : "Change password"}
      </Button>
    </form>
  );
}

export function TwoFactorCard({
  enabled,
  recoveryLeft,
  doneHref,
}: {
  enabled: boolean;
  recoveryLeft: number;
  /** Where to go once the recovery codes are saved; stays on the page when omitted. */
  doneHref?: string;
}) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [setup, setSetup] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"idle" | "disable" | "regenerate">("idle");

  async function start() {
    const data = await run(() => sendJson<{ secret: string; qrSvg: string }>("/api/account/2fa/setup", "POST"));
    if (data) setSetup(data);
  }

  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await run(() =>
      sendJson<{ recoveryCodes: string[] }>("/api/account/2fa/enable", "POST", formValues(event.currentTarget)),
    );
    if (data) {
      setSetup(null);
      setCodes(data.recoveryCodes);
      // On the sign-in setup screen a refresh would redirect away before the codes are saved.
      if (!doneHref) router.refresh();
    }
  }

  async function stepUpAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const body = { password: v.confirmPassword, code: v.code };
    if (mode === "disable") {
      const data = await run(() => sendJson("/api/account/2fa/disable", "POST", body));
      if (data) {
        setMode("idle");
        router.refresh();
      }
    } else {
      const data = await run(() => sendJson<{ recoveryCodes: string[] }>("/api/account/2fa/recovery", "POST", body));
      if (data) {
        setMode("idle");
        setCodes(data.recoveryCodes);
        router.refresh();
      }
    }
  }

  if (codes) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-good">2FA is on.</p>
        <RecoveryCodes codes={codes} />
        <Button
          type="button"
          tone={doneHref ? "dark" : "light"}
          onClick={() => (doneHref ? window.location.assign(doneHref) : setCodes(null))}
        >
          {doneHref ? "I've saved them, continue" : "I've saved them"}
        </Button>
      </div>
    );
  }

  if (setup) {
    return (
      <form onSubmit={confirm} className="space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-[14px] text-muted">
          <li>Open an authenticator app (Google Authenticator, 1Password, Authy, Bitwarden).</li>
          <li>Scan this code, or type the key below.</li>
          <li>Enter the 6-digit code it shows.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-5">
          {/* The SVG is generated on our server from our own secret, never from user input. */}
          <div className="size-44 rounded-xl bg-white p-2" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
          <code className="rounded-lg bg-frame px-3 py-2 font-mono text-[13px] break-all">{setup.secret}</code>
        </div>
        <Field label="Code from the app">
          <input name="code" autoComplete="one-time-code" inputMode="numeric" required autoFocus className={inputClass} />
        </Field>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" busy={busy}>
            Turn on 2FA
          </Button>
          <Button type="button" tone="light" onClick={() => setSetup(null)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  if (!enabled) {
    return (
      <div className="space-y-3">
        <p className="text-[14px] text-muted">
          Ask for a code from your phone at every sign-in, so a stolen password isn't enough.
        </p>
        <FormError message={error} />
        <Button type="button" busy={busy} onClick={start}>
          Set up 2FA
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[14px]">
        <span className="font-medium text-good">2FA is on.</span>{" "}
        <span className="text-muted">
          {recoveryLeft} recovery code{recoveryLeft === 1 ? "" : "s"} left.
        </span>
      </p>
      {mode === "idle" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" tone="light" onClick={() => setMode("regenerate")}>
            New recovery codes
          </Button>
          <Button type="button" tone="light" onClick={() => setMode("disable")}>
            Turn off 2FA
          </Button>
        </div>
      ) : (
        <form onSubmit={stepUpAction} className="space-y-3">
          <StepUpFields totp />
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" busy={busy} tone={mode === "disable" ? "danger" : "dark"}>
              {mode === "disable" ? "Turn off 2FA" : "Make new codes"}
            </Button>
            <Button type="button" tone="light" onClick={() => setMode("idle")}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
