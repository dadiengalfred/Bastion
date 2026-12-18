"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, FormError, inputClass, sendJson, useFormAction } from "@/components/forms";
import { CHANNEL_INFO, type ChannelSummary } from "@/lib/notifycore";
import { NOTIFY_EVENTS } from "@/lib/enginecore";

export function ChannelList({ channels, mailReady }: { channels: ChannelSummary[]; mailReady: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {channels.map((c) => {
        const ready = c.channel === "email" ? c.saved.smtp && c.recipients !== "" : Object.values(c.saved).every(Boolean);
        return (
          <li key={c.channel} className="px-4 py-3">
            <button type="button" onClick={() => setOpen(open === c.channel ? null : c.channel)} className="flex w-full items-center gap-3 text-left">
              <span className="flex-1 text-[14px] font-medium">{CHANNEL_INFO[c.channel].label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[12px] ${c.enabled ? "bg-[#e8f5e9] text-good" : "bg-frame text-muted"}`}
              >
                {c.enabled ? "On" : ready ? "Off" : "Not set up"}
              </span>
            </button>
            {open === c.channel && <ChannelForm summary={c} mailReady={mailReady} />}
          </li>
        );
      })}
    </ul>
  );
}

function ChannelForm({ summary, mailReady }: { summary: ChannelSummary; mailReady: boolean }) {
  const router = useRouter();
  const save = useFormAction();
  const test = useFormAction();
  const [tested, setTested] = useState(false);
  const [enabled, setEnabled] = useState(summary.enabled || !Object.values(summary.saved).some(Boolean));
  const info = CHANNEL_INFO[summary.channel];
  const isEmail = summary.channel === "email";

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const secrets: Record<string, string> = {};
    for (const s of info.secrets) secrets[s.key] = String(data.get(s.key) ?? "");
    const ok = await save.run(() =>
      sendJson(`/api/engine/notifications/${summary.channel}`, "PATCH", {
        enabled,
        secrets,
        ...(isEmail ? { recipients: String(data.get("recipients") ?? "") } : {}),
      }),
    );
    if (ok) {
      setTested(false);
      router.refresh();
    }
  }

  async function sendTest() {
    setTested(false);
    const ok = await test.run(() => sendJson(`/api/engine/notifications/${summary.channel}/test`, "POST", {}));
    if (ok) setTested(true);
  }

  if (isEmail && !mailReady) {
    return (
      <p className="mt-3 text-[13.5px] text-muted">
        Alerts by email use the panel&apos;s mail settings.{" "}
        <a href="/email" className="text-ink underline">
          Set up email
        </a>{" "}
        first.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3">
      {isEmail && (
        <Field label="Send to" hint="One or more addresses, separated by commas. Sent with the panel's mail settings.">
          <input name="recipients" defaultValue={summary.recipients} placeholder="ops@example.com" className={inputClass} />
        </Field>
      )}
      {info.secrets.map((s) => (
        <Field key={s.key} label={s.label} hint={s.help}>
          <input
            name={s.key}
            type="password"
            autoComplete="off"
            placeholder={summary.saved[s.key] ? "Saved. Leave blank to keep it." : s.placeholder}
            className={inputClass}
          />
        </Field>
      ))}
      <label className="flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Send alerts here
      </label>
      <FormError message={save.error ?? test.error} />
      {tested && <p className="text-[13px] text-good">Test sent. Check that it arrived.</p>}
      <div className="flex flex-wrap gap-2">
        <Button busy={save.busy}>Save</Button>
        {(isEmail ? summary.saved.smtp : Object.values(summary.saved).every(Boolean)) && (
          <Button type="button" tone="light" busy={test.busy} onClick={sendTest}>
            Send a test
          </Button>
        )}
      </div>
    </form>
  );
}

export function EventChoices({ chosen }: { chosen: string[] }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [picked, setPicked] = useState(new Set(chosen));
  const [saved, setSaved] = useState(false);

  function toggle(id: string) {
    setSaved(false);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(() => sendJson("/api/engine/notifications/events", "PATCH", { events: [...picked] }));
    if (ok) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {NOTIFY_EVENTS.map((e) => (
          <label key={e.id} className="flex items-start gap-2 text-[13.5px]">
            <input type="checkbox" className="mt-1" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
            {e.label}
          </label>
        ))}
      </div>
      <FormError message={error} />
      {saved && <p className="text-[13px] text-good">Saved for every channel.</p>}
      <Button busy={busy}>Save</Button>
    </form>
  );
}
