"use client";

import { useRef, useState } from "react";
import { CodeBoxes } from "@/components/CodeBoxes";

const input =
  "w-full rounded-xl border border-line bg-frame px-4 py-3 text-[15px] outline-none transition focus:border-ink focus:bg-card";

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data: { next?: string; error?: string; mfa?: boolean; restart?: boolean } = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export function LoginForm({ next }: { next?: string }) {
  const [step, setStep] = useState<"password" | "code">("password");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const codeForm = useRef<HTMLFormElement>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError("Could not reach the server");
    } finally {
      setBusy(false);
    }
  }

  function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const { ok, data } = await post("/api/auth/login", {
        username: form.get("username"),
        password: form.get("password"),
        next,
      });
      if (!ok) return setError(data.error ?? "Sign in failed");
      if (data.mfa) return setStep("code");
      window.location.assign(data.next ?? "/");
    });
  }

  function onCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "");
    if (code.replace(/-/g, "").length < (useRecovery ? 12 : 6)) return setError("Fill in every box first");
    void run(async () => {
      const { ok, data } = await post("/api/auth/mfa", { code: form.get("code"), next });
      if (!ok) {
        if (data.restart) setStep("password");
        return setError(data.error ?? "Sign in failed");
      }
      window.location.assign(data.next ?? "/");
    });
  }

  const errorNote = error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>;
  const submit = (label: string, busyLabel: string) => (
    <button
      type="submit"
      disabled={busy}
      className="w-full rounded-full bg-ink py-3 text-[15px] font-medium text-white transition hover:bg-black disabled:opacity-60"
    >
      {busy ? busyLabel : label}
    </button>
  );

  if (step === "code") {
    return (
      <form ref={codeForm} onSubmit={onCode} className="space-y-4">
        <div>
          <span className="mb-1.5 block text-sm text-muted">
            {useRecovery
              ? "Recovery code. Paste one, or your whole saved list and the first code is used."
              : "6-digit code from your authenticator app"}
          </span>
          <CodeBoxes
            key={useRecovery ? "recovery" : "totp"}
            name="code"
            groups={useRecovery ? [4, 4, 4] : [6]}
            kind={useRecovery ? "alnum" : "digits"}
            autoFocus
            disabled={busy}
            onComplete={() => codeForm.current?.requestSubmit()}
          />
        </div>
        {errorNote}
        {submit("Verify", "Checking…")}
        <button
          type="button"
          onClick={() => {
            setUseRecovery((v) => !v);
            setError(null);
          }}
          className="w-full text-center text-[13px] text-muted hover:text-ink"
        >
          {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={onPassword} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm text-muted">Username</span>
        <input name="username" autoComplete="username" required className={input} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm text-muted">Password</span>
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {errorNote}
      {submit("Sign in", "Signing in…")}
    </form>
  );
}
