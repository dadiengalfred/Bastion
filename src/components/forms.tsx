"use client";

import { useState } from "react";

export const inputClass =
  "w-full rounded-xl border border-line bg-frame px-3.5 py-2.5 text-[14px] outline-none transition focus:border-ink focus:bg-card";

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-muted">{hint}</span>}
    </label>
  );
}

/** Password (and 2FA code, when on) asked again before a sensitive change. */
export function StepUpFields({ totp, passwordName = "confirmPassword" }: { totp: boolean; passwordName?: string }) {
  return (
    <div className="space-y-3 rounded-xl border border-dashed border-line p-3">
      <p className="text-[12px] text-muted">Confirm it's you</p>
      <Field label="Your password">
        <input name={passwordName} type="password" autoComplete="current-password" required className={inputClass} />
      </Field>
      {totp && (
        <Field label="2FA code">
          <input name="code" autoComplete="one-time-code" inputMode="numeric" required className={inputClass} />
        </Field>
      )}
    </div>
  );
}

export function Button({
  children,
  tone = "dark",
  busy = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "dark" | "light" | "danger"; busy?: boolean }) {
  const tones = {
    dark: "bg-ink text-white hover:bg-black",
    light: "border border-line text-ink hover:bg-frame",
    danger: "bg-bad text-white hover:opacity-90",
  };
  return (
    <button
      {...props}
      disabled={busy || props.disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-medium transition disabled:opacity-60 ${tones[tone]} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function sendJson<T = Record<string, unknown>>(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<Result<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return res.ok ? { ok: true, data } : { ok: false, error: data.error ?? `Request failed (${res.status})` };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

/** Submits a form as JSON, tracking busy and error state. */
export function useFormAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(action: () => Promise<Result<T>>): Promise<T | null> {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    return result.data;
  }
  return { busy, error, setError, run };
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{message}</p>;
}

export function formValues(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of new FormData(form)) if (typeof value === "string") out[key] = value;
  return out;
}

/** Recovery codes, shown once with a copy button. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3 rounded-xl bg-warn-soft p-4">
      <p className="text-[13px] font-medium text-warn">
        Save these recovery codes somewhere safe. Each works once if you lose your phone. They won't be shown again.
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1.5 font-mono text-[13px]">
        {codes.map((c) => (
          <span key={c} className="rounded-md bg-card px-2 py-1 text-center whitespace-nowrap">
            {c}
          </span>
        ))}
      </div>
      <Button
        type="button"
        tone="light"
        onClick={() => {
          void navigator.clipboard.writeText(codes.join("\n"));
          setCopied(true);
        }}
      >
        {copied ? "Copied" : "Copy codes"}
      </Button>
    </div>
  );
}
