"use client";

import { Play, RotateCcw, RotateCw, Rocket, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Field,
  FormError,
  formValues,
  inputClass,
  sendJson,
  StepUpFields,
  useFormAction,
} from "@/components/forms";

function CommandFields({ defaults }: { defaults?: Partial<Record<string, string | number | null>> }) {
  const d = (k: string) => (defaults?.[k] == null ? "" : String(defaults[k]));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Port your app listens on" hint="Leave empty to detect it.">
        <input name="port" type="number" min={1} max={65535} defaultValue={d("port")} className={inputClass} />
      </Field>
      <Field label="Install command" hint="Leave empty for the default.">
        <input name="installCommand" defaultValue={d("installCommand")} placeholder="npm ci" className={inputClass} />
      </Field>
      <Field label="Build command">
        <input name="buildCommand" defaultValue={d("buildCommand")} placeholder="npm run build" className={inputClass} />
      </Field>
      <Field label="Start command">
        <input name="startCommand" defaultValue={d("startCommand")} placeholder="npm start" className={inputClass} />
      </Field>
    </div>
  );
}

function LimitFields({ memoryMb = 512, cpus = 1 }: { memoryMb?: number; cpus?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Memory limit (MB)" hint="The app can never use more than this.">
        <input name="memoryMb" type="number" min={128} max={8192} step={64} defaultValue={memoryMb} className={inputClass} />
      </Field>
      <Field label="CPU limit (cores)">
        <input name="cpus" type="number" min={0.25} max={8} step={0.25} defaultValue={cpus} className={inputClass} />
      </Field>
    </div>
  );
}

export function CreateServiceForm({ frameworks }: { frameworks: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<"git" | "image">("git");
  const [advanced, setAdvanced] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() => sendJson<{ name: string }>("/api/apps", "POST", { ...v, source }));
    if (data) router.push(`/services/${data.name}`);
  }

  if (!open) return <Button onClick={() => setOpen(true)}>New service</Button>;
  return (
    <form onSubmit={onSubmit} className="w-full space-y-4 rounded-2xl border border-line bg-card p-5">
      <div className="flex gap-2">
        {(["git", "image"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSource(s)}
            className={`rounded-full border px-4 py-2 text-[13.5px] transition ${
              source === s ? "border-ink bg-ink text-white" : "border-line hover:bg-frame"
            }`}
          >
            {s === "git" ? "From a Git repository" : "From a Docker image"}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" hint="Becomes part of the app's address.">
          <input name="name" required pattern="[a-z][a-z0-9-]{1,30}[a-z0-9]" placeholder="my-shop" className={inputClass} />
        </Field>
        {source === "git" ? (
          <Field label="Repository URL" hint="Public https:// repositories for now.">
            <input name="repoUrl" required type="url" placeholder="https://github.com/you/app" className={inputClass} />
          </Field>
        ) : (
          <Field label="Image" hint="From Docker Hub, GHCR or any public registry.">
            <input name="image" required placeholder="nginx:alpine" className={inputClass} />
          </Field>
        )}
      </div>
      {source === "git" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Branch" hint="Leave empty for the default branch.">
            <input name="branch" placeholder="main" className={inputClass} />
          </Field>
          <Field label="Root directory" hint="For monorepos: the folder the app lives in.">
            <input name="rootDir" placeholder="apps/web" className={inputClass} />
          </Field>
        </div>
      )}
      <LimitFields />
      <button type="button" onClick={() => setAdvanced((a) => !a)} className="text-[13px] text-muted hover:text-ink">
        {advanced ? "Hide" : "Show"} build and start commands
      </button>
      {advanced && <CommandFields />}
      <p className="text-[12.5px] text-muted">
        Detected automatically: {frameworks.join(", ")}. A repository with its own Dockerfile is built with it as is.
      </p>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>
          <Rocket size={14} /> {busy ? "Starting…" : "Deploy"}
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function ServiceActions({
  name,
  running,
  hasLive,
  canDeploy,
  canOperate,
  deploying,
}: {
  name: string;
  running: boolean;
  hasLive: boolean;
  canDeploy: boolean;
  canOperate: boolean;
  deploying: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function call(label: string, url: string, body: unknown, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(label);
    setError(null);
    const r = await sendJson(url, "POST", body);
    setBusy(null);
    if (!r.ok) setError(r.error);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canOperate && hasLive && running && (
        <>
          <Button tone="light" busy={busy === "restart"} onClick={() => call("restart", `/api/apps/${name}/action`, { action: "restart" })}>
            <RotateCw size={14} /> Restart
          </Button>
          <Button
            tone="light"
            busy={busy === "stop"}
            onClick={() => call("stop", `/api/apps/${name}/action`, { action: "stop" }, `Stop ${name}? It will go offline.`)}
          >
            <Square size={14} /> Stop
          </Button>
        </>
      )}
      {canOperate && hasLive && !running && (
        <Button tone="light" busy={busy === "start"} onClick={() => call("start", `/api/apps/${name}/action`, { action: "start" })}>
          <Play size={14} /> Start
        </Button>
      )}
      {canDeploy && (
        <Button busy={busy === "deploy" || deploying} onClick={() => call("deploy", `/api/apps/${name}/deploy`, {})}>
          <Rocket size={14} /> {deploying ? "Deploying…" : "Deploy now"}
        </Button>
      )}
      {error && <span className="text-[13px] text-bad">{error}</span>}
    </div>
  );
}

type LogState = { status: string; error: string | null; log: string };

/** Follows a deployment's build log while it runs, then refreshes the page once it settles. */
export function DeploymentLog({ name, id, initial }: { name: string; id: number; initial: LogState }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const box = useRef<HTMLPreElement>(null);
  const running = ["queued", "building", "starting"].includes(state.status);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/apps/${name}/deployments/${id}`, { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as LogState;
      setState(next);
      if (!["queued", "building", "starting"].includes(next.status)) router.refresh();
    }, 1500);
    return () => clearInterval(timer);
  }, [running, name, id, router]);

  useEffect(() => {
    const el = box.current;
    if (el && running) el.scrollTop = el.scrollHeight;
  }, [state.log, running]);

  return (
    <pre
      ref={box}
      className="max-h-[28rem] overflow-auto rounded-xl bg-[#141414] p-3.5 font-mono text-[12px] whitespace-pre-wrap text-white/85"
    >
      {state.log || "Waiting for output…"}
    </pre>
  );
}

export function RollbackButton({ name, id }: { name: string; id: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (!window.confirm(`Roll ${name} back to deployment #${id}? It skips the build and reuses that version.`)) return;
        setBusy(true);
        const r = await sendJson(`/api/apps/${name}/deploy`, "POST", { from: id });
        setBusy(false);
        if (!r.ok) window.alert(r.error);
        router.refresh();
      }}
      className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[12px] hover:bg-frame disabled:opacity-50"
    >
      <RotateCcw size={12} /> {busy ? "Rolling back…" : "Roll back"}
    </button>
  );
}

export function EnvEditor({
  name,
  keys,
  totp,
  databases,
}: {
  name: string;
  keys: string[];
  totp: boolean;
  databases: { name: string; label: string }[];
}) {
  const router = useRouter();
  const [text, setText] = useState<string | null>(keys.length ? null : "");
  const [asking, setAsking] = useState(false);
  const [saved, setSaved] = useState(false);
  const reveal = useFormAction();
  const save = useFormAction();
  const link = useFormAction();

  async function onReveal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await reveal.run(() => sendJson<{ text: string }>(`/api/apps/${name}/env/reveal`, "POST", formValues(event.currentTarget)));
    if (data) {
      setText(data.text);
      setAsking(false);
    }
  }

  async function onSave() {
    setSaved(false);
    const data = await save.run(() => sendJson(`/api/apps/${name}/env`, "PUT", { text: text ?? "" }));
    if (data) {
      setSaved(true);
      router.refresh();
    }
  }

  async function onLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await link.run(() => sendJson(`/api/apps/${name}/env/link`, "POST", formValues(event.currentTarget)));
    if (data) {
      setText(null);
      router.refresh();
    }
  }

  return (
    <div className="space-y-4">
      {text === null ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            {keys.map((k) => (
              <code key={k} className="rounded-lg bg-frame px-2.5 py-1 font-mono text-[12.5px]">
                {k}=••••
              </code>
            ))}
          </div>
          {!asking ? (
            <Button tone="light" onClick={() => setAsking(true)}>
              Show and edit values
            </Button>
          ) : (
            <form onSubmit={onReveal} className="space-y-3">
              <StepUpFields totp={totp} />
              <FormError message={reveal.error} />
              <div className="flex gap-2">
                <Button type="submit" busy={reveal.busy}>
                  Show values
                </Button>
                <Button type="button" tone="light" onClick={() => setAsking(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSaved(false);
            }}
            rows={Math.min(16, Math.max(5, text.split("\n").length + 1))}
            spellCheck={false}
            placeholder={"DATABASE_URL=postgresql://…\nAPI_KEY=…"}
            className={`${inputClass} font-mono text-[12.5px]`}
          />
          <FormError message={save.error} />
          <div className="flex items-center gap-3">
            <Button busy={save.busy} onClick={onSave}>
              Save variables
            </Button>
            {saved && <span className="text-[13px] text-good">Saved. They apply on the next deploy.</span>}
          </div>
        </div>
      )}
      {databases.length > 0 && (
        <form onSubmit={onLink} className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <Field label="Connect a database">
            <select name="database" className={inputClass}>
              {databases.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="As variable">
            <input name="key" defaultValue="DATABASE_URL" className={inputClass} />
          </Field>
          <Button type="submit" tone="light" busy={link.busy}>
            Add
          </Button>
          <FormError message={link.error} />
        </form>
      )}
    </div>
  );
}

export function ServiceSettings({
  name,
  source,
  values,
}: {
  name: string;
  source: "git" | "image";
  values: Record<string, string | number | null>;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const data = await run(() => sendJson(`/api/apps/${name}`, "PATCH", formValues(event.currentTarget)));
    if (data) {
      setSaved(true);
      router.refresh();
    }
  }

  const d = (k: string) => (values[k] == null ? "" : String(values[k]));
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {source === "git" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Branch">
            <input name="branch" defaultValue={d("branch")} placeholder="default branch" className={inputClass} />
          </Field>
          <Field label="Root directory">
            <input name="rootDir" defaultValue={d("rootDir")} placeholder="repository root" className={inputClass} />
          </Field>
        </div>
      ) : (
        <Field label="Image">
          <input name="image" defaultValue={d("image")} className={inputClass} />
        </Field>
      )}
      <Field
        label="Domain"
        hint="Your own domain works too: point its DNS A record at this server, then save. HTTPS is set up automatically."
      >
        <input name="domain" defaultValue={d("domain")} placeholder="shop.example.com" className={inputClass} />
      </Field>
      <CommandFields defaults={values} />
      <LimitFields memoryMb={Number(values.memoryMb)} cpus={Number(values.cpus)} />
      <FormError message={error} />
      <div className="flex items-center gap-3">
        <Button type="submit" busy={busy}>
          Save settings
        </Button>
        {saved && <span className="text-[13px] text-good">Saved. Deploy again to apply.</span>}
      </div>
    </form>
  );
}

export function DeleteService({ name, totp }: { name: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await run(() => sendJson(`/api/apps/${name}`, "DELETE", formValues(event.currentTarget)));
    if (data) router.push("/services");
  }

  if (!open)
    return (
      <Button tone="danger" onClick={() => setOpen(true)}>
        Delete service
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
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

