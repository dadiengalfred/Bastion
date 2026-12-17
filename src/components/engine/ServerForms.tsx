"use client";

import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CopyRow } from "@/components/databases/DatabaseForms";
import { Button, Field, FormError, formValues, inputClass, sendJson, StepUpFields, useFormAction } from "@/components/forms";

const api = (uuid: string) => `/api/engine/servers/${encodeURIComponent(uuid)}`;

export function AddServer() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await run(() => sendJson<{ uuid: string }>("/api/engine/servers", "POST", formValues(event.currentTarget)));
    if (data) router.push(`/servers/${data.uuid}`);
  }

  if (!open) return <Button onClick={() => setOpen(true)}>Add a server</Button>;
  return (
    <form onSubmit={onSubmit} className="w-full space-y-4 rounded-2xl border border-line bg-card p-5">
      <p className="text-[13.5px] text-muted">
        Any Linux machine you can reach over SSH: a VPS, a cloud instance or a box at home. Bastion makes a new key for
        it; the next page shows the one line to run on the machine.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input name="name" required placeholder="worker-1" className={inputClass} />
        </Field>
        <Field label="IP address or hostname">
          <input name="ip" required placeholder="203.0.113.7" className={`${inputClass} font-mono`} />
        </Field>
        <Field label="SSH port">
          <input name="port" type="number" min={1} max={65535} defaultValue={22} className={inputClass} />
        </Field>
        <Field label="SSH user" hint="root, or a user with password-less sudo.">
          <input name="user" defaultValue="root" className={`${inputClass} font-mono`} />
        </Field>
      </div>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>
          Add server
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function ServerSetup({ uuid, command, usable }: { uuid: string; command: string | null; usable: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!checking) return;
    let stop = false;
    const started = Date.now();
    async function tick() {
      if (stop) return;
      const res = await fetch(api(uuid), { cache: "no-store" }).catch(() => null);
      const data = res?.ok ? ((await res.json()) as { reachable: boolean; usable: boolean }) : null;
      if (stop) return;
      if (data?.usable) {
        setChecking(false);
        setNote("Ready. You can now deploy services and databases to this server.");
        router.refresh();
      } else if (Date.now() - started > 8 * 60_000) {
        setChecking(false);
        setNote(
          data?.reachable
            ? "Connected, but setup hasn't finished. Docker may still be installing; check again in a minute."
            : "Couldn't connect. Check that the key line was added for the right user, the address and port are right, and SSH is open in the firewall.",
        );
        router.refresh();
      } else {
        setTimeout(tick, 5000);
      }
    }
    void tick();
    return () => {
      stop = true;
    };
  }, [checking, uuid, router]);

  async function connect() {
    setNote(null);
    const ok = await run(() => sendJson(`${api(uuid)}/validate`, "POST", {}));
    if (ok) setChecking(true);
  }

  return (
    <div className="space-y-4">
      {command && !usable && (
        <ol className="list-decimal space-y-3 pl-5 text-[13.5px]">
          <li>
            On the new machine, run this as the SSH user. It lets Bastion in with its key and nothing else:
            <div className="mt-2">
              <CopyRow label="" value={command} />
            </div>
          </li>
          <li>Then connect. Bastion installs Docker if it&apos;s missing and starts the machine&apos;s web proxy, which takes a few minutes.</li>
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button busy={busy || checking} onClick={connect}>
          {checking ? "Setting up…" : usable ? "Check connection again" : "Connect and set up"}
        </Button>
        {note && <span className="text-[13px] text-muted">{note}</span>}
      </div>
      <FormError message={error} />
    </div>
  );
}

export function ServerSettings({ uuid, name, description, concurrentBuilds }: { uuid: string; name: string; description: string; concurrentBuilds: number }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(() => sendJson(api(uuid), "PATCH", formValues(event.currentTarget)));
    if (ok) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name">
          <input name="name" defaultValue={name} required className={inputClass} />
        </Field>
        <Field label="Note">
          <input name="description" defaultValue={description} placeholder="What it's for" className={inputClass} />
        </Field>
        <Field label="Builds at once" hint="How many apps it may build at the same time.">
          <input name="concurrentBuilds" type="number" min={1} max={16} defaultValue={concurrentBuilds} className={inputClass} />
        </Field>
      </div>
      <FormError message={error} />
      <div className="flex items-center gap-3">
        <Button busy={busy}>Save</Button>
        {saved && <span className="text-[13px] text-muted">Saved.</span>}
      </div>
    </form>
  );
}

const FREQ_OF: Record<string, string> = { "0 * * * *": "hourly", "0 0 * * *": "daily", "0 0 * * 0": "weekly" };

export function ServerMaintenance({
  uuid,
  frequency,
  threshold,
  volumes,
}: {
  uuid: string;
  frequency: string | null;
  threshold: number;
  volumes: boolean;
}) {
  const save = useFormAction();
  const action = useFormAction();
  const [note, setNote] = useState<string | null>(null);

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await save.run(() =>
      sendJson(`${api(uuid)}/cleanup`, "POST", { action: "save", frequency: v.frequency, threshold: v.threshold, volumes: v.volumes === "on" }),
    );
    if (ok) setNote("Cleanup schedule saved.");
  }

  async function act(what: "cleanup" | "proxy") {
    const ok = await action.run(() =>
      what === "cleanup" ? sendJson(`${api(uuid)}/cleanup`, "POST", { action: "run" }) : sendJson(`${api(uuid)}/proxy`, "POST", {}),
    );
    if (ok) setNote(what === "cleanup" ? "Cleanup started." : "Web proxy restarting.");
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSave} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Clean up unused images">
            <select name="frequency" defaultValue={FREQ_OF[frequency ?? ""] ?? "daily"} className={inputClass}>
              <option value="hourly">Every hour</option>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
            </select>
          </Field>
          <Field label="Only when the disk is over (%)">
            <input name="threshold" type="number" min={10} max={99} defaultValue={threshold} className={inputClass} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-[13.5px]">
            <input type="checkbox" name="volumes" defaultChecked={volumes} /> Also delete unused volumes (their data is lost)
          </label>
        </div>
        <FormError message={save.error} />
        <Button busy={save.busy}>Save schedule</Button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <Button tone="light" busy={action.busy} onClick={() => act("cleanup")}>
          Clean up now
        </Button>
        <Button tone="light" busy={action.busy} onClick={() => act("proxy")}>
          <RotateCw size={14} /> Restart web proxy
        </Button>
        {note && <span className="text-[13px] text-muted">{note}</span>}
      </div>
      <FormError message={action.error} />
    </div>
  );
}

export function ResetHostKey({ uuid, totp }: { uuid: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(() => sendJson(`${api(uuid)}/host-key`, "POST", formValues(event.currentTarget)));
    if (ok) {
      setOpen(false);
      setDone(true);
      router.refresh();
    }
  }

  if (done) return <p className="text-[13px] text-muted">Forgotten. The next connection remembers the machine&apos;s new identity.</p>;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[13px] hover:underline">
        The machine was reinstalled and now refuses to connect?
      </button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <p className="text-[13px] text-muted">
        Bastion remembers each machine&apos;s identity so nobody can impersonate it. Forget it only if you reinstalled or
        replaced the machine yourself.
      </p>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button tone="danger" busy={busy}>
          Forget its identity
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function RemoveServer({ uuid, name, totp }: { uuid: string; name: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(() => sendJson(api(uuid), "DELETE", formValues(event.currentTarget)));
    if (ok) {
      router.push("/servers");
      router.refresh();
    }
  }

  if (!open)
    return (
      <Button tone="danger" onClick={() => setOpen(true)}>
        Remove server
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <p className="text-[13px] text-muted">
        Bastion forgets the machine and its key. Nothing on the machine is deleted. Remove its services and databases
        first.
      </p>
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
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

export function ServerPicker({ servers, name = "server" }: { servers: { uuid: string; label: string }[]; name?: string }) {
  if (servers.length < 2) return null;
  return (
    <Field label="Server">
      <select name={name} defaultValue={servers[0]?.uuid} className={inputClass}>
        {servers.map((s) => (
          <option key={s.uuid} value={s.uuid}>
            {s.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
