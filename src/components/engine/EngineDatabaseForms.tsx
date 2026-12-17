"use client";

import { Download, Play, RotateCw, Square, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CopyRow } from "@/components/databases/DatabaseForms";
import { ServerPicker } from "@/components/engine/ServerForms";
import { Button, Field, FormError, formValues, inputClass, sendJson, StepUpFields, useFormAction } from "@/components/forms";

const api = (uuid: string) => `/api/engine/databases/${encodeURIComponent(uuid)}`;

const MARKS: Record<string, { text: string; bg: string; fg: string }> = {
  postgresql: { text: "Pg", bg: "#e6eef8", fg: "#336791" },
  mysql: { text: "My", bg: "#e7f1f5", fg: "#00758f" },
  mariadb: { text: "Ma", bg: "#f3ece6", fg: "#a2693c" },
  mongodb: { text: "Mo", bg: "#e8f5e9", fg: "#13aa52" },
  redis: { text: "Rd", bg: "#fbe9e7", fg: "#d82c20" },
  keydb: { text: "Kd", bg: "#fdeee6", fg: "#c4501b" },
  dragonfly: { text: "Df", bg: "#efeafb", fg: "#6b46c1" },
  clickhouse: { text: "Ch", bg: "#fdf8dc", fg: "#8a6d00" },
};

export function DbTypeMark({ type, size = 48 }: { type: string | null; size?: number }) {
  const m = (type && MARKS[type]) || { text: "Db", bg: "#efefef", fg: "#555" };
  return (
    <span
      className="grid place-items-center rounded-2xl text-[15px] font-semibold"
      style={{ width: size, height: size, background: m.bg, color: m.fg }}
    >
      {m.text}
    </span>
  );
}

type TypeOption = { id: string; label: string; blurb: string; images: string[] };

const versionLabel = (image: string) => image.split(":")[1] ?? "latest";

export function CreateEngineDatabase({ types, servers = [] }: { types: TypeOption[]; servers?: { uuid: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(types[0]?.id ?? "postgresql");
  const { busy, error, run } = useFormAction();
  const spec = types.find((t) => t.id === type) ?? types[0];

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson<{ uuid: string }>("/api/engine/databases", "POST", {
        type,
        name: v.name,
        image: v.image,
        memoryMb: v.memoryMb || "0",
        server: v.server || null,
      }),
    );
    if (data) router.push(`/databases/db/${data.uuid}`);
  }

  if (!open) return <Button onClick={() => setOpen(true)}>New database</Button>;
  return (
    <form onSubmit={onSubmit} className="w-full space-y-4 rounded-2xl border border-line bg-card p-5">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {types.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setType(t.id)}
            className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
              type === t.id ? "border-ink bg-frame" : "border-line hover:bg-frame"
            }`}
          >
            <DbTypeMark type={t.id} size={34} />
            <span>
              <span className="block text-[14px] font-medium">{t.label}</span>
              <span className="mt-0.5 block text-[12px] text-muted">{t.blurb}</span>
            </span>
          </button>
        ))}
      </div>
      {spec && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" hint="Lowercase letters, numbers and dashes.">
            <input name="name" required pattern="[a-z][a-z0-9-]{0,38}[a-z0-9]" placeholder="shop-db" className={inputClass} />
          </Field>
          <Field label="Version">
            <select key={spec.id} name="image" defaultValue={spec.images[0]} className={inputClass}>
              {spec.images.map((image, i) => (
                <option key={image} value={image}>
                  {versionLabel(image)}
                  {i === 0 ? " (recommended)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Memory limit (MB)" hint="Empty or 0 means no limit.">
            <input name="memoryMb" type="number" min={0} max={65536} step={64} placeholder="No limit" className={inputClass} />
          </Field>
          <ServerPicker servers={servers} />
        </div>
      )}
      <p className="text-[12.5px] text-muted">
        Gets a generated password and runs on the server&apos;s private network, where your services reach it by name. It
        isn&apos;t reachable from the internet unless you turn on public access.
      </p>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>
          {busy ? "Creating…" : "Create database"}
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function EngineDbActions({ uuid, running }: { uuid: string; running: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [which, setWhich] = useState<string | null>(null);

  async function act(action: "start" | "stop" | "restart") {
    setWhich(action);
    const ok = await run(() => sendJson(`${api(uuid)}/action`, "POST", { action }));
    setWhich(null);
    if (ok) setTimeout(() => router.refresh(), 2500);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {running ? (
          <>
            <Button tone="light" busy={busy && which === "restart"} onClick={() => act("restart")}>
              <RotateCw size={15} /> Restart
            </Button>
            <Button tone="light" busy={busy && which === "stop"} onClick={() => act("stop")}>
              <Square size={15} /> Stop
            </Button>
          </>
        ) : (
          <Button busy={busy && which === "start"} onClick={() => act("start")}>
            <Play size={15} /> Start
          </Button>
        )}
      </div>
      <FormError message={error} />
    </div>
  );
}

type Revealed = { internalUrl: string; externalUrl: string | null; password: string };

export function EngineConnection({
  uuid,
  internalMasked,
  externalMasked,
  canReveal,
  totp,
}: {
  uuid: string;
  internalMasked: string | null;
  externalMasked: string | null;
  canReveal: boolean;
  totp: boolean;
}) {
  const [shown, setShown] = useState<Revealed | null>(null);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useFormAction();

  async function reveal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await run(() => sendJson<Revealed>(`${api(uuid)}/credentials`, "POST", formValues(event.currentTarget)));
    if (data) {
      setShown(data);
      setAsking(false);
    }
  }

  return (
    <div className="space-y-4">
      {internalMasked && (
        <CopyRow
          label="From services on this server"
          value={shown?.internalUrl ?? internalMasked}
          hint="Use Connect a database on a service's page to add this for you."
        />
      )}
      {(shown?.externalUrl ?? externalMasked) && (
        <CopyRow label="From anywhere (public access is on)" value={shown?.externalUrl ?? externalMasked ?? ""} />
      )}
      {shown && <CopyRow label="Password" value={shown.password} />}
      {canReveal && !shown && !asking && (
        <Button tone="light" onClick={() => setAsking(true)}>
          Show password
        </Button>
      )}
      {asking && (
        <form onSubmit={reveal} className="space-y-3">
          <StepUpFields totp={totp} />
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" busy={busy}>
              Show password
            </Button>
            <Button type="button" tone="light" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function EngineDbSettings({
  uuid,
  isPublic,
  publicPort,
  memoryMb,
  suggestedPort,
}: {
  uuid: string;
  isPublic: boolean;
  publicPort: number | null;
  memoryMb: number;
  suggestedPort: number;
}) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [open, setOpen] = useState(isPublic);
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const body: Record<string, unknown> = {};
    if (open !== isPublic) body.isPublic = open;
    if (open && v.publicPort && Number(v.publicPort) !== publicPort) {
      body.publicPort = v.publicPort;
      body.isPublic = true;
    }
    if (Number(v.memoryMb || 0) !== memoryMb) body.memoryMb = v.memoryMb || "0";
    if (Object.keys(body).length === 0) return;
    const ok = await run(() => sendJson(api(uuid), "PATCH", body));
    if (ok) {
      setSaved(true);
      setTimeout(() => router.refresh(), 2500);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Memory limit (MB)" hint="Empty or 0 means no limit. Saving restarts the database.">
          <input name="memoryMb" type="number" min={0} max={65536} step={64} defaultValue={memoryMb || ""} placeholder="No limit" className={inputClass} />
        </Field>
      </div>
      <label className="flex items-start gap-2.5 text-[13.5px]">
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="mt-0.5" />
        <span>
          <span className="font-medium">Public access</span>
          <span className="block text-muted">
            Opens a port on the server&apos;s public address so you can connect from your computer or another server. Anyone
            on the internet can then try the password, so turn it off when you&apos;re done.
          </span>
        </span>
      </label>
      {open && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Public port" hint="A free port from 1024 up.">
            <input
              name="publicPort"
              type="number"
              min={1024}
              max={65535}
              required
              defaultValue={publicPort ?? suggestedPort}
              className={inputClass}
            />
          </Field>
        </div>
      )}
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button busy={busy}>Save</Button>
        {saved && <span className="text-[13px] text-muted">Saved. The database restarts to apply it.</span>}
      </div>
    </form>
  );
}

export function LogsBox({ url }: { url: string }) {
  const [logs, setLogs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json()) as { logs?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load the logs");
      setLogs(data.logs ?? "");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the logs");
    }
    setBusy(false);
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button tone="light" busy={busy} onClick={load}>
          <RotateCw size={14} /> Refresh
        </Button>
      </div>
      {error && <FormError message={error} />}
      <pre className="max-h-[380px] overflow-auto rounded-xl bg-ink p-3 font-mono text-[12px] leading-5 whitespace-pre-wrap break-all text-white/85">
        {logs === null ? "Loading…" : logs.trim() || "Nothing logged yet."}
      </pre>
    </div>
  );
}

type BackupRow = { uuid: string; status: string; size: number | null; message: string | null; createdAt: string | null };
type BackupState = { schedule: { enabled: boolean; frequency: string; keep: number } | null; backups: BackupRow[] };

const FREQUENCIES = [
  { id: "hourly", cron: "0 * * * *", label: "Every hour" },
  { id: "daily", cron: "0 3 * * *", label: "Every day at 03:00" },
  { id: "weekly", cron: "0 3 * * 0", label: "Every Sunday at 03:00" },
];

function size(bytes: number | null) {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function when(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function BackupsPanel({ uuid, name, totp, local = true }: { uuid: string; name: string; totp: boolean; local?: boolean }) {
  const [state, setState] = useState<BackupState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<{ from: "backup"; execution: string; label: string } | { from: "upload"; upload: string; label: string } | null>(
    null,
  );
  const [activity, setActivity] = useState<number | null>(null);
  const schedule = useFormAction();
  const action = useFormAction();
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${api(uuid)}/backups`, { cache: "no-store" });
      const data = (await res.json()) as BackupState & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load backups");
      setState(data);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load backups");
    }
  }, [uuid]);

  useEffect(() => {
    void load();
  }, [load]);

  // A backup in progress shows up as running; check again until it settles.
  const running = state?.backups.some((b) => b.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [running, load]);

  async function saveSchedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await schedule.run(() =>
      sendJson(`${api(uuid)}/backups`, "PUT", { frequency: v.frequency, keep: v.keep, enabled: v.enabled === "on" }),
    );
    if (ok) {
      setSavedNote("Schedule saved.");
      void load();
    }
  }

  async function backUpNow() {
    const ok = await action.run(() => sendJson(`${api(uuid)}/backups`, "POST", { action: "run" }));
    if (ok) setTimeout(load, 1500);
  }

  async function remove(execution: string) {
    const ok = await action.run(() => sendJson(`${api(uuid)}/backups/${execution}`, "DELETE", {}));
    if (ok) void load();
  }

  async function upload(file: File) {
    setUploadError(null);
    setUploading(0);
    // XHR rather than fetch: it reports upload progress, which matters for multi-GB dumps.
    const result = await new Promise<{ id: string } | string>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/engine/uploads");
      xhr.setRequestHeader("x-file-name", file.name);
      xhr.upload.onprogress = (e) => e.lengthComputable && setUploading(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText) as { id?: string; error?: string };
          resolve(xhr.status < 300 && data.id ? { id: data.id } : (data.error ?? "Upload failed"));
        } catch {
          resolve("Upload failed");
        }
      };
      xhr.onerror = () => resolve("Upload failed: the connection dropped");
      xhr.send(file);
    });
    setUploading(null);
    if (fileInput.current) fileInput.current.value = "";
    if (typeof result === "string") return setUploadError(result);
    setRestoring({ from: "upload", upload: result.id, label: file.name });
  }

  const current = FREQUENCIES.find((f) => f.cron === state?.schedule?.frequency);

  return (
    <div className="space-y-5">
      {loadError && <FormError message={loadError} />}
      <form onSubmit={saveSchedule} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Back up">
            <select key={state?.schedule?.frequency ?? "new"} name="frequency" defaultValue={current?.id ?? "daily"} className={inputClass}>
              {FREQUENCIES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Keep the last" hint="Older backups are deleted.">
            <input
              key={state?.schedule?.keep ?? "new"}
              name="keep"
              type="number"
              min={1}
              max={365}
              defaultValue={state?.schedule?.keep || 7}
              className={inputClass}
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-[13.5px]">
            <input key={String(state?.schedule?.enabled)} type="checkbox" name="enabled" defaultChecked={state?.schedule?.enabled ?? true} />
            Scheduled backups on
          </label>
        </div>
        <FormError message={schedule.error} />
        <div className="flex flex-wrap items-center gap-2">
          <Button busy={schedule.busy}>Save schedule</Button>
          <Button type="button" tone="light" busy={action.busy} onClick={backUpNow}>
            Back up now
          </Button>
          {local && (
            <Button type="button" tone="light" busy={uploading !== null} onClick={() => fileInput.current?.click()}>
              <Upload size={14} /> {uploading !== null ? `Uploading ${uploading}%` : "Restore from a file"}
            </Button>
          )}
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            accept=".sql,.dump,.dmp,.gz,.tgz,.tar,.archive,.bson,.zst,.bz2,.xz"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
          {savedNote && <span className="text-[13px] text-muted">{savedNote}</span>}
        </div>
        <FormError message={action.error ?? uploadError} />
        <p className="text-[12.5px] text-muted">
          {local
            ? "Backups are kept on this server. A copy elsewhere (S3) is coming in a later update."
            : "Backups are kept on the database's own server, so they can be restored here but not downloaded."}
        </p>
      </form>

      {restoring && !activity && (
        <RestoreConfirm
          uuid={uuid}
          name={name}
          totp={totp}
          source={restoring}
          onCancel={() => setRestoring(null)}
          onStarted={(id) => setActivity(id)}
        />
      )}
      {activity && (
        <RestoreProgress
          uuid={uuid}
          activity={activity}
          onClose={() => {
            setActivity(null);
            setRestoring(null);
          }}
        />
      )}

      {state && state.backups.length === 0 ? (
        <p className="text-[13.5px] text-muted">No backups yet.</p>
      ) : (
        <div className="divide-y divide-line rounded-xl border border-line">
          {state?.backups.map((b) => (
            <div key={b.uuid} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-[13.5px]">
              <span
                className={`rounded-full px-2 py-0.5 text-[12px] ${
                  b.status === "success" ? "bg-[#e8f5e9] text-good" : b.status === "failed" ? "bg-[#fbe9e7] text-bad" : "bg-frame text-muted"
                }`}
              >
                {b.status === "success" ? "Done" : b.status === "failed" ? "Failed" : "Running"}
              </span>
              <span>{when(b.createdAt)}</span>
              <span className="text-muted">{size(b.size)}</span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-bad">{b.message ?? ""}</span>
              {b.status === "success" && (
                <>
                  {local && <a href={`${api(uuid)}/backups/${b.uuid}`} className="inline-flex items-center gap-1 text-[13px] hover:underline">
                    <Download size={14} /> Download
                  </a>}
                  <button
                    type="button"
                    onClick={() => setRestoring({ from: "backup", execution: b.uuid, label: `the backup from ${when(b.createdAt)}` })}
                    className="text-[13px] hover:underline"
                  >
                    Restore
                  </button>
                </>
              )}
              {b.status !== "running" && (
                <button
                  type="button"
                  disabled={action.busy}
                  onClick={() => remove(b.uuid)}
                  className="text-muted transition hover:text-bad disabled:opacity-50"
                  aria-label="Delete this backup"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RestoreConfirm({
  uuid,
  name,
  totp,
  source,
  onCancel,
  onStarted,
}: {
  uuid: string;
  name: string;
  totp: boolean;
  source: { from: "backup"; execution: string; label: string } | { from: "upload"; upload: string; label: string };
  onCancel: () => void;
  onStarted: (activity: number) => void;
}) {
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const { label: _label, ...from } = source;
    const data = await run(() =>
      sendJson<{ activity: number }>(`${api(uuid)}/restore`, "POST", {
        ...from,
        replaceExisting: v.replaceExisting === "on",
        confirmName: v.confirmName,
        confirmPassword: v.confirmPassword,
        code: v.code,
      }),
    );
    if (data) onStarted(data.activity);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl border border-warn/40 bg-[#fffaf0] p-4">
      <p className="text-[13.5px]">
        Restore <b>{source.label}</b> into <b>{name}</b>. Tables in the backup replace the ones in the database now; take a
        backup first if you might want today&apos;s data back.
      </p>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" name="replaceExisting" defaultChecked /> Drop matching tables first (PostgreSQL)
      </label>
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button tone="danger" busy={busy}>
          Restore
        </Button>
        <Button tone="light" type="button" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RestoreProgress({ uuid, activity, onClose }: { uuid: string; activity: number; onClose: () => void }) {
  const [s, setS] = useState<{ status: string; done: boolean; ok: boolean; output: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const res = await fetch(`${api(uuid)}/restore/${activity}`, { cache: "no-store" });
        const data = (await res.json()) as { status: string; done: boolean; ok: boolean; output: string; error?: string };
        if (!res.ok) throw new Error(data.error ?? "Couldn't check the restore");
        if (stop) return;
        setS(data);
        if (!data.done) setTimeout(tick, 2500);
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : "Couldn't check the restore");
      }
    }
    void tick();
    return () => {
      stop = true;
    };
  }, [uuid, activity]);

  return (
    <div className="space-y-2 rounded-xl border border-line p-4">
      <p className="text-[13.5px] font-medium">
        {!s || !s.done ? "Restoring…" : s.ok ? "Restore finished." : "The restore failed. Its output is below."}
      </p>
      {error && <FormError message={error} />}
      {s?.output && (
        <pre className="max-h-64 overflow-auto rounded-lg bg-ink p-3 font-mono text-[12px] whitespace-pre-wrap break-all text-white/85">{s.output}</pre>
      )}
      {s?.done && (
        <Button tone="light" onClick={onClose}>
          Close
        </Button>
      )}
    </div>
  );
}

export function DeleteEngineDatabase({ uuid, name, totp }: { uuid: string; name: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await run(() =>
      sendJson(api(uuid), "DELETE", {
        confirmName: v.confirmName,
        keepData: v.keepData === "on",
        confirmPassword: v.confirmPassword,
        code: v.code,
      }),
    );
    if (ok) {
      router.push("/databases");
      router.refresh();
    }
  }

  if (!open)
    return (
      <Button tone="danger" onClick={() => setOpen(true)}>
        Delete database
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" name="keepData" /> Keep the data volume on the server
      </label>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" tone="danger" busy={busy}>
          Delete for good
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function ConnectDatabase({
  uuid,
  databases,
  suggestLaravel,
}: {
  uuid: string;
  databases: { uuid: string; label: string }[];
  suggestLaravel: boolean;
}) {
  const router = useRouter();
  const [style, setStyle] = useState<"url" | "laravel">(suggestLaravel ? "laravel" : "url");
  const [done, setDone] = useState<string[] | null>(null);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson<{ keys: string[] }>(`/api/engine/apps/${encodeURIComponent(uuid)}/database`, "POST", {
        database: v.database,
        style,
        key: style === "url" && v.key ? v.key : undefined,
      }),
    );
    if (data) {
      setDone(data.keys);
      router.refresh();
    }
  }

  if (databases.length === 0)
    return (
      <p className="text-[13.5px] text-muted">
        No databases yet. Create one on the <a href="/databases" className="underline">Databases</a> page, then connect it here.
      </p>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Database">
          <select name="database" className={inputClass}>
            {databases.map((d) => (
              <option key={d.uuid} value={d.uuid}>
                {d.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Variables">
          <select value={style} onChange={(e) => setStyle(e.target.value as "url" | "laravel")} className={inputClass}>
            <option value="url">One connection URL</option>
            <option value="laravel">Laravel (DB_HOST, DB_PASSWORD…)</option>
          </select>
        </Field>
        {style === "url" && (
          <Field label="Variable name" hint="Empty uses DATABASE_URL (REDIS_URL, MONGODB_URI).">
            <input name="key" placeholder="DATABASE_URL" className={inputClass} />
          </Field>
        )}
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button busy={busy}>Connect</Button>
        {done && <span className="text-[13px] text-muted">Set {done.join(", ")}. Deploy to apply.</span>}
      </div>
    </form>
  );
}
